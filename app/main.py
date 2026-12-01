from celery.result import AsyncResult
from fastapi import FastAPI, File, UploadFile, Form, HTTPException, Query
from pydantic import BaseModel, Field

from uuid import uuid4

from app.tasks import celery_app, process_document
from app.db import init_db, log_event, last_event, stuck_jobs, all_documents, set_active, delete_document
from app.consultas import COMBINACIONES, consultar
from app import agent

import httpx
import openai
from typing import Literal

from pathlib import Path
import shutil
from glob import glob
import os


class HealthResponse(BaseModel):
    status: str
    service: str


class UploadRequest(BaseModel):
    text: str = Field(min_length=1, description="Text to process")
    seconds: int = Field(
        default=3, ge=0, le=60, description="Simulated processing time in seconds"
    )


class TaskCreated(BaseModel):
    task_id: str
    file_id: str
    status: str


class TaskStatus(BaseModel):
    task_id: str
    status: str
    result: dict | None = None

class Result(BaseModel):
    message: str
    result: str
    status: str

########################################


app = FastAPI(title="Open Filint", version="1.0.0")

MAX_FILE_SIZE = 10 * 1024 * 1024


@app.on_event("startup")
def startup() -> None:
    init_db()
    # Recovery: re-queue jobs left queued/processing for >15 min (e.g. lost after a crash).
    for file_id in stuck_jobs(15):
        requeue_stuck(file_id)


def requeue_stuck(file_id: str) -> None:
    matches = glob(f"app/bucket/{file_id}.*")
    if not matches:
        log_event(file_id, "failed", "File missing from bucket, please upload again")
        return
    try:
        process_document.delay(url=matches[0], original_file_name=os.path.basename(matches[0]), file_id=file_id)
        log_event(file_id, "queued", "Re-queued after restart")
    except Exception:
        log_event(file_id, "failed", "Queue unavailable, please retry")


@app.get("/health", response_model=HealthResponse)
def health() -> HealthResponse:
    return HealthResponse(status="ok", service="api")


@app.post("/tasks", response_model=TaskCreated, status_code=202)
def create_task(
    file: UploadFile = File(...)
) -> TaskCreated:
    # 202 Accepted: the work is only queued here, not done yet.
    # The worker picks it up from Redis in the background.
    size = file.size
    if file.size == None:
        size = 0
    else:
        size = file.size
        
    if size > MAX_FILE_SIZE:
        raise HTTPException(status_code=413, detail="The file size is over 10 MB, this API just accept files under 10 MB")
    
    if not file.filename.lower().endswith((".pdf", ".png", ".jpg", ".txt")):
        raise HTTPException(status_code=400, detail="Format not allowed")

    file_id = str(uuid4())

    extension = file.filename[-4:]

    url = f"app/bucket/{file_id}{extension}"

    with open(url, "wb") as f:
        f.write(file.file.read())

    log_event(file_id, "queued", f"File received: {file.filename}", original_name=file.filename)

    try:
        task = process_document.delay(url=url, original_file_name=file.filename, file_id=file_id)
    except Exception:
        log_event(file_id, "failed", "Queue unavailable, please retry")
        raise HTTPException(status_code=503, detail="Queue unavailable, please retry later")

    return TaskCreated(task_id=task.id, file_id=file_id, status="queued")



@app.get("/tasks/{task_id}", response_model=TaskStatus)
def get_task(task_id: str) -> TaskStatus:
    result = AsyncResult(task_id, app=celery_app)
    response = TaskStatus(task_id=task_id, status=result.status)
    if result.successful():
        response.result = result.result
    elif result.failed():
        response.result = {"error": str(result.result)}
    return response

@app.get("/documents")
def list_documents() -> list[dict]:
    return all_documents()

def require_document(file_id: str) -> dict:
    event = last_event(file_id)
    if event is None:
        raise HTTPException(status_code=404, detail="Document not found")
    return event


# Lifecycle: only flips document_state.active. Chunks and embeddings stay, so
# reactivating needs no reprocessing; /search hides inactive documents.
@app.post("/documents/{file_id}/deactivate")
def deactivate(file_id: str) -> dict:
    require_document(file_id)
    set_active(file_id, False)
    return {"file_id": file_id, "active": False}


@app.post("/documents/{file_id}/activate")
def activate(file_id: str) -> dict:
    require_document(file_id)
    set_active(file_id, True)
    return {"file_id": file_id, "active": True}


@app.delete("/documents/{file_id}")
def delete(file_id: str) -> dict:
    event = require_document(file_id)
    # A running job would insert its chunks after the delete.
    if event["status"] in ("queued", "processing"):
        raise HTTPException(status_code=409, detail="Document is still being processed, try again when it finishes")
    delete_document(file_id)
    for path in glob(f"app/bucket/{file_id}.*") + glob(f"app/output/{file_id}*"):
        shutil.rmtree(path) if os.path.isdir(path) else os.remove(path)
    return {"file_id": file_id, "deleted": True}


@app.get("/search")
def search(
    q: str = Query(min_length=1, description="Question in natural language"),
    chunking: str = Query("128", description="Chunk set: 128 or 508"),
    modelo: str = Query("gte", description="simcse, gte or e5 (simcse only with 128)"),
    k: int = Query(5, ge=1, le=50, description="How many results to return"),
    solo_activos: bool = Query(True, description="Hide deactivated documents"),
) -> list[dict]:
    if (chunking, modelo) not in COMBINACIONES:
        valid = ", ".join(f"{c}+{m}" for c, m in COMBINACIONES)
        raise HTTPException(status_code=422, detail=f"Invalid combination {chunking}+{modelo}. Valid: {valid}")
    return consultar(q, chunking, modelo, k, solo_activos)

class ChatTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, description="User's new message")
    history: list[ChatTurn] = Field(default_factory=list, description="Previous turns, oldest first")
    chunking: str = Field("128", description="Chunk set: 128 or 508")
    modelo: str = Field("gte", description="simcse, gte or e5 (simcse only with 128)")


@app.get("/chat/status")
def chat_status() -> dict:
    """Can the chatbot run? Checks OPENROUTER_API_KEY without generating text.

    Asks OpenRouter for the key's own info (GET /api/v1/key: no credits used).
    Returns {"ok": true} or {"ok": false, "reason": "missing" | "invalid" |
    "no_credits" | "unreachable"}.
    """
    key = os.getenv("OPENROUTER_API_KEY")
    if not key:
        return {"ok": False, "reason": "missing"}
    try:
        r = httpx.get("https://openrouter.ai/api/v1/key", headers={"Authorization": f"Bearer {key}"}, timeout=10)
    except httpx.HTTPError:
        return {"ok": False, "reason": "unreachable"}
    if r.status_code in (401, 403):
        return {"ok": False, "reason": "invalid"}
    if r.status_code != 200:
        return {"ok": False, "reason": "unreachable"}
    remaining = (r.json().get("data") or {}).get("limit_remaining")
    if remaining is not None and remaining <= 0:
        return {"ok": False, "reason": "no_credits"}
    return {"ok": True}


@app.get("/chat/config")
def chat_config() -> dict:
    """The agent's fixed settings (model, temperature, limits, system prompt)."""
    return {"model": agent.MODEL, "temperature": agent.TEMPERATURE, "max_tool_calls": agent.MAX_TOOL_CALLS,
            "k": agent.K, "system_prompt": agent.SYSTEM_PROMPT}


@app.post("/chat")
def chat(req: ChatRequest) -> dict:
    """One chatbot turn. Stateless: the client keeps the history and sends it back each time.

    Returns {"answer", "history" (with this turn appended), "searches": [{"query", "results"}]}.
    """
    if (req.chunking, req.modelo) not in COMBINACIONES:
        valid = ", ".join(f"{c}+{m}" for c, m in COMBINACIONES)
        raise HTTPException(status_code=422, detail=f"Invalid combination {req.chunking}+{req.modelo}. Valid: {valid}")
    try:
        return agent.chat(req.message, [t.model_dump() for t in req.history], req.chunking, req.modelo)
    except RuntimeError as e:  # missing API key
        raise HTTPException(status_code=503, detail=str(e))
    except openai.OpenAIError as e:
        raise HTTPException(status_code=502, detail=f"LLM error: {e}")


@app.get("/results/{file_id}", response_model=Result)
def get_result(file_id: str):
    if Path(f"app/output/{file_id}.md").is_file():
        with open(f"app/output/{file_id}.md", "r", encoding="utf-8") as file:
            text = file.read()
        return Result(message="Your text is available", result=text, status="Available" )
    else:
        event = last_event(file_id)
        if event is None:
            return Result(message="check if you used a correct file_id, if you did, it should be processing", result="", status="Not available" )
        return Result(message=event["message"], result="", status=event["status"])