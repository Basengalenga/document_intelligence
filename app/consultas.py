"""Semantic search over the chunk store.

One function, consultar(): the query is embedded with the chosen model (in
Python, see vectorizer.py) and compared against that same model's column.
Vectors from different models live in different spaces, so the query and the
column must always come from the same model: COMBINACIONES pairs them.

Search is exact: Postgres computes the cosine distance (<=>) to every chunk of
the table and keeps the k closest.
"""

from sqlalchemy import text

from app.db import _vec, engine
from app.vectorizer import embed_e5, embed_gte, embed_simcse

# (chunking, model) -> (table, column, query embedding function).
# Also the whitelist: table and column names never come from user input.
# SimCSE only exists in chunks_128 (its window is 128 tokens).
COMBINACIONES = {
    ("128", "simcse"): ("chunks_128", "emb_simcse", embed_simcse),
    ("128", "gte"): ("chunks_128", "emb_gte", embed_gte),
    ("128", "e5"): ("chunks_128", "emb_e5", lambda t: embed_e5(t, is_query=True)),
    ("508", "gte"): ("chunks_508", "emb_gte", embed_gte),
    ("508", "e5"): ("chunks_508", "emb_e5", lambda t: embed_e5(t, is_query=True)),
}


def consultar(query: str, chunking: str, modelo: str, k: int = 5, solo_activos: bool = True) -> list[dict]:
    """Top-k chunks for `query`, most similar first.

    solo_activos=False skips the lifecycle filter (for EXPLAIN in Part 6).
    Raises KeyError for a combination that doesn't exist (e.g. simcse + 508).
    Returns [{"file_id", "original_name", "position", "headings", "text", "score"}];
    score = cosine similarity (1 = same direction).
    """
    tabla, columna, embed = COMBINACIONES[(chunking, modelo)]
    vector = _vec(embed([query])[0])

    # No document_state row = active, hence the LEFT JOIN + COALESCE.
    filtro = "WHERE COALESCE(s.active, TRUE)" if solo_activos else ""
    sql = f"""
        SELECT c.file_id, c.original_name, c.position, c.headings, c.text,
               1 - (c.{columna} <=> CAST(:q AS vector)) AS score
        FROM {tabla} c
        LEFT JOIN document_state s ON s.file_id = c.file_id
        {filtro}
        ORDER BY c.{columna} <=> CAST(:q AS vector)
        LIMIT :k
    """
    with engine.connect() as conn:
        rows = conn.execute(text(sql), {"q": vector, "k": k}).mappings().all()
    return [dict(r) for r in rows]
