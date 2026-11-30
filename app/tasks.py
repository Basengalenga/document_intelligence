import os
import time
from pathlib import Path

from celery import Celery
from celery.signals import task_prerun, task_success, task_failure
from celery.exceptions import SoftTimeLimitExceeded

import opendataloader_pdf
from PIL import Image

from app.chunking import chunking_128_tokens, chunking_508_tokens
from app.db import log_event, original_name, save_chunks
from app.vectorizer import embed_e5, embed_gte, embed_simcse


# Redis plays two roles here:
#   - broker: the queue where pending tasks wait for a worker
#   - result backend: where workers store each task's result
celery_app = Celery(
    "tasks",
    broker=os.getenv("CELERY_BROKER_URL", "redis://localhost:6379/0"),
    backend=os.getenv("CELERY_RESULT_BACKEND", "db+postgresql+psycopg2://admin:admin123@postgres:5432/celery"),
)

celery_app.conf.update(
    # If the worker process is killed mid-task, the task goes back to the queue instead of being lost.
    task_reject_on_worker_lost=True,
    # 10 minutes max per document: raises SoftTimeLimitExceeded inside the task.
    task_soft_time_limit=600,
    # Hard backstop: the worker process is killed if the task ignores the soft limit.
    task_time_limit=660,
    # Redis redelivers unacked tasks after 15 min instead of 1 h. Must be > task_time_limit.
    broker_transport_options={"visibility_timeout": 900},
)


@celery_app.task(
    acks_late=True,
    autoretry_for=(Exception,),
    dont_autoretry_for=(SoftTimeLimitExceeded,),
    retry_backoff=True,
    retry_kwargs={"max_retries": 3},
)
def process_document(url: str, original_file_name: str, file_id: str) -> dict:

    #############################################################333333

    extension = url[-3:].lower()

    # TXT is already plain text: no OCR needed, just store it as the output.
    if extension == "txt":
        with open(url, "rb") as f:
            text = f.read().decode("utf-8", errors="replace")
        with open(f"app/output/{file_id}.md", "w", encoding="utf-8") as f:
            f.write(text)
        return {
            "recibido": url,
            "nombre_original":original_file_name,
            "file_id":file_id,
            "recordatorio": "Go to /resutls to get your txt. Use the file_id. NOT THE TASK ID",
            **index_document(file_id, original_file_name),
        }

    if extension == "png" or extension == "jpg":
        img_path = url
        pdf_path = f"/tmp/{url.split('/')[-1][:-4]}.pdf"

        image = Image.open(img_path)
        image.convert("RGB").save(pdf_path)
    else:
        pdf_path=url


    opendataloader_pdf.convert(
        input_path=[pdf_path],
        output_dir="app/output/",
        format="markdown,json",
        hybrid="docling-fast",
        # Per-page triage: simple digital pages are parsed locally (no OCR),
        # scanned/complex pages go to the hybrid backend.
        hybrid_mode="auto",
        hybrid_url="http://hybrid-ocr:5002",
    )


    ###############################################################3

    bucket_status = Path(url).is_file()

    return {
        "recibido": url,
        "nombre_original":original_file_name,
        "file_id":file_id,
        "recordatorio": "Go to /resutls to get your txt. Use the file_id. NOT THE TASK ID",
        **index_document(file_id, original_file_name),
    }


def index_document(file_id: str, original_file_name: str) -> dict:
    """Markdown -> chunks (both chunkings) -> embeddings -> chunk tables.

    Each stage is logged as "processing" with its own message, so the UI shows
    where the document is and crash recovery (stuck_jobs) still sees it as in progress.
    """
    with open(f"app/output/{file_id}.md", "r", encoding="utf-8") as f:
        markdown = f.read()
    # Re-queued jobs only know the bucket filename; the upload name is in the log.
    name = original_name(file_id) or original_file_name

    log_event(file_id, "processing", "Text extracted, chunking")
    chunks_128 = chunking_128_tokens(markdown)
    chunks_508 = chunking_508_tokens(markdown)

    log_event(file_id, "processing", f"Embedding {len(chunks_128)} + {len(chunks_508)} chunks")
    texts_128 = [c["text"] for c in chunks_128]
    texts_508 = [c["text"] for c in chunks_508]
    for chunk, s, g, e in zip(chunks_128, embed_simcse(texts_128), embed_gte(texts_128), embed_e5(texts_128)):
        chunk.update(emb_simcse=s, emb_gte=g, emb_e5=e)
    for chunk, g, e in zip(chunks_508, embed_gte(texts_508), embed_e5(texts_508)):
        chunk.update(emb_gte=g, emb_e5=e)

    log_event(file_id, "processing", "Saving chunks")
    save_chunks(file_id, name, chunks_128, chunks_508)
    return {"chunks_128": len(chunks_128), "chunks_508": len(chunks_508)}


# Document log. Celery signals call these automatically, so process_document stays untouched.
@task_prerun.connect(sender=process_document)
def log_processing(kwargs=None, **_):
    log_event(kwargs["file_id"], "processing", "Worker started processing")


@task_success.connect(sender=process_document)
def log_completed(sender=None, result=None, **_):
    log_event(
        sender.request.kwargs["file_id"], "completed",
        f"Indexed: {result['chunks_128']} chunks (128) + {result['chunks_508']} chunks (508)",
    )


# Fires only when the task fails for good (no retries left).
@task_failure.connect(sender=process_document)
def log_failed(kwargs=None, exception=None, **_):
    log_event(kwargs["file_id"], "failed", f"{type(exception).__name__}: {exception}")
