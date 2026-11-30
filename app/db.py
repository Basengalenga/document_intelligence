import os

from sqlalchemy import create_engine, text
from sqlalchemy.pool import NullPool

# Same Postgres that Celery uses as result backend.
DATABASE_URL = os.getenv(
    "DATABASE_URL", "postgresql+psycopg2://admin:admin123@postgres:5432/celery"
)

# NullPool: one short connection per call. Safe with Celery's forked workers.
engine = create_engine(DATABASE_URL, poolclass=NullPool)


def init_db() -> None:
    with engine.begin() as conn:
        # pgvector: needed for the embedding columns of the chunk store.
        conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
        # Lifecycle: whether a document is searchable. No row = active, so
        # uploads need no extra write; deactivating keeps its chunks and embeddings.
        conn.execute(text("""
            CREATE TABLE IF NOT EXISTS document_state (
                file_id    TEXT PRIMARY KEY,
                active     BOOLEAN NOT NULL DEFAULT TRUE,
                updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
            )
        """))
        # Chunk store: one table per chunking, one column per model. Each chunking
        # gives different texts, so they can't share rows. vector(n) = float32,
        # 4*n + 8 bytes per value: 768 -> 3080 B, 1024 -> 4104 B.
        # No vector index: search is exact (seq scan); the corpus is small.
        conn.execute(text("""
            CREATE TABLE IF NOT EXISTS chunks_128 (
                id            BIGSERIAL PRIMARY KEY,
                file_id       TEXT NOT NULL,
                original_name TEXT,
                position      INT NOT NULL,
                headings      TEXT[] NOT NULL DEFAULT '{}',
                text          TEXT NOT NULL,
                emb_simcse    vector(768) NOT NULL,
                emb_gte       vector(1024) NOT NULL,
                emb_e5        vector(768) NOT NULL,
                UNIQUE (file_id, position)
            )
        """))
        conn.execute(text("""
            CREATE TABLE IF NOT EXISTS chunks_508 (
                id            BIGSERIAL PRIMARY KEY,
                file_id       TEXT NOT NULL,
                original_name TEXT,
                position      INT NOT NULL,
                headings      TEXT[] NOT NULL DEFAULT '{}',
                text          TEXT NOT NULL,
                emb_gte       vector(1024) NOT NULL,
                emb_e5        vector(768) NOT NULL,
                UNIQUE (file_id, position)
            )
        """))
        conn.execute(text("""
            CREATE TABLE IF NOT EXISTS document_log (
                id         SERIAL PRIMARY KEY,
                file_id    TEXT NOT NULL,
                status     TEXT NOT NULL,
                message    TEXT NOT NULL DEFAULT '',
                created_at TIMESTAMPTZ NOT NULL DEFAULT now()
            )
        """))
        conn.execute(text(
            "CREATE INDEX IF NOT EXISTS ix_document_log_file_id ON document_log (file_id)"
        ))
        # Original filename, stored on the "queued" row when the file is uploaded.
        conn.execute(text(
            "ALTER TABLE document_log ADD COLUMN IF NOT EXISTS original_name TEXT"
        ))
        # Backfill rows logged before the column existed (name was only in the message).
        conn.execute(text("""
            UPDATE document_log
            SET original_name = substring(message FROM 'File received: (.*)')
            WHERE original_name IS NULL AND message LIKE 'File received: %'
        """))


def log_event(file_id: str, status: str, message: str = "", original_name: str | None = None) -> None:
    with engine.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO document_log (file_id, status, message, original_name)
                VALUES (:f, :s, :m, :n)
            """),
            {"f": file_id, "s": status, "m": message, "n": original_name},
        )


def original_name(file_id: str) -> str | None:
    """Filename given at upload (stored on the document's first "queued" row)."""
    with engine.connect() as conn:
        return conn.execute(
            text("""
                SELECT original_name FROM document_log
                WHERE file_id = :f AND original_name IS NOT NULL ORDER BY id LIMIT 1
            """),
            {"f": file_id},
        ).scalar()


def last_event(file_id: str) -> dict | None:
    with engine.connect() as conn:
        row = conn.execute(
            text("""
                SELECT status, message, created_at FROM document_log
                WHERE file_id = :f ORDER BY id DESC LIMIT 1
            """),
            {"f": file_id},
        ).mappings().first()
    return dict(row) if row else None


# file_ids whose latest log row is still queued/processing and older than `minutes`.
def stuck_jobs(minutes: int) -> list[str]:
    with engine.connect() as conn:
        rows = conn.execute(
            text("""
                SELECT file_id FROM (
                    SELECT DISTINCT ON (file_id) file_id, status, created_at
                    FROM document_log ORDER BY file_id, id DESC
                ) latest
                WHERE status IN ('queued', 'processing')
                  AND created_at < now() - make_interval(mins => :m)
            """),
            {"m": minutes},
        ).scalars().all()
    return list(rows)


# Latest log row of every document, newest first, with its lifecycle state.
def all_documents() -> list[dict]:
    with engine.connect() as conn:
        rows = conn.execute(text("""
            SELECT latest.*,
                   (SELECT original_name FROM document_log n
                    WHERE n.file_id = latest.file_id AND n.original_name IS NOT NULL
                    ORDER BY n.id LIMIT 1) AS original_name,
                   COALESCE(s.active, TRUE) AS active
            FROM (
                SELECT DISTINCT ON (file_id) file_id, status, message, created_at
                FROM document_log ORDER BY file_id, id DESC
            ) latest
            LEFT JOIN document_state s ON s.file_id = latest.file_id
            ORDER BY created_at DESC
        """)).mappings().all()
    return [dict(r) for r in rows]


def set_active(file_id: str, active: bool) -> None:
    """Deactivate/reactivate a document. Only flips the flag: nothing is reprocessed."""
    with engine.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO document_state (file_id, active) VALUES (:f, :a)
                ON CONFLICT (file_id) DO UPDATE SET active = EXCLUDED.active, updated_at = now()
            """),
            {"f": file_id, "a": active},
        )


# pgvector's text format: '[0.1,0.2,...]', cast to vector in SQL.
def _vec(embedding: list[float]) -> str:
    return "[" + ",".join(map(str, embedding)) + "]"


def save_chunks(file_id: str, original_name: str, chunks_128: list[dict], chunks_508: list[dict]) -> None:
    """Replace a document's chunks in both tables, in one transaction.

    Each chunk dict carries the chunking fields plus its embeddings
    (emb_simcse/emb_gte/emb_e5). Old rows are deleted first, so a Celery
    retry doesn't duplicate chunks.
    """
    with engine.begin() as conn:
        conn.execute(text("DELETE FROM chunks_128 WHERE file_id = :f"), {"f": file_id})
        conn.execute(text("DELETE FROM chunks_508 WHERE file_id = :f"), {"f": file_id})
        if chunks_128:
            conn.execute(
                text("""
                    INSERT INTO chunks_128 (file_id, original_name, position, headings, text,
                                            emb_simcse, emb_gte, emb_e5)
                    VALUES (:f, :n, :p, :h, :t,
                            CAST(:s AS vector), CAST(:g AS vector), CAST(:e AS vector))
                """),
                [{"f": file_id, "n": original_name, "p": c["position"], "h": c["headings"],
                  "t": c["text"], "s": _vec(c["emb_simcse"]), "g": _vec(c["emb_gte"]),
                  "e": _vec(c["emb_e5"])} for c in chunks_128],
            )
        if chunks_508:
            conn.execute(
                text("""
                    INSERT INTO chunks_508 (file_id, original_name, position, headings, text,
                                            emb_gte, emb_e5)
                    VALUES (:f, :n, :p, :h, :t, CAST(:g AS vector), CAST(:e AS vector))
                """),
                [{"f": file_id, "n": original_name, "p": c["position"], "h": c["headings"],
                  "t": c["text"], "g": _vec(c["emb_gte"]), "e": _vec(c["emb_e5"])}
                 for c in chunks_508],
            )


def delete_document(file_id: str) -> None:
    """Remove a document's chunks (and their embeddings), state and log, in one transaction."""
    with engine.begin() as conn:
        for table in ("chunks_128", "chunks_508", "document_state", "document_log"):
            conn.execute(text(f"DELETE FROM {table} WHERE file_id = :f"), {"f": file_id})


def is_active(file_id: str) -> bool:
    with engine.connect() as conn:
        value = conn.execute(
            text("SELECT active FROM document_state WHERE file_id = :f"), {"f": file_id}
        ).scalar()
    return True if value is None else value
