"""Inference service: the only process that loads the embedding models.

The api and the worker reach it through vectorizer._encode (INFERENCE_URL), so
the three models live in memory once instead of once per process.

Texts are embedded one batch at a time: 32 per batch on the GPU (it works in
parallel), 1 on the CPU (batch size barely changes CPU speed, and smaller
batches mean shorter waits). Between batches, requests marked "prioridad" (the
api's searches) go first, so a search during indexing waits at most one batch.
"""

from threading import Condition

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

from app import vectorizer

app = FastAPI(title="Inferencia")

LOTE = 32 if vectorizer.DEVICE == "cuda" else 1

turno = Condition()
ocupado = False
prioritarias_esperando = 0


class EmbedRequest(BaseModel):
    modelo: str
    textos: list[str]
    prioridad: bool = False


def _esperar_turno(prioridad: bool) -> None:
    """Wait until the model is free; non-priority batches also let waiting searches go first."""
    global ocupado, prioritarias_esperando
    with turno:
        if prioridad:
            prioritarias_esperando += 1
        turno.wait_for(lambda: not ocupado and (prioridad or prioritarias_esperando == 0))
        if prioridad:
            prioritarias_esperando -= 1
        ocupado = True


def _soltar_turno() -> None:
    global ocupado
    with turno:
        ocupado = False
        turno.notify_all()


@app.on_event("startup")
def cargar() -> None:
    for name in vectorizer.REVISIONS:
        vectorizer._model(name)


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "device": vectorizer.DEVICE, "lote": LOTE}


@app.post("/embed")
def embed(req: EmbedRequest) -> list[list[float]]:
    if req.modelo not in vectorizer.REVISIONS:
        raise HTTPException(status_code=422, detail=f"Unknown model {req.modelo}")
    vectores = []
    for i in range(0, len(req.textos), LOTE):
        _esperar_turno(req.prioridad)
        try:
            vectores += vectorizer._encode(req.modelo, req.textos[i:i + LOTE])
        finally:
            _soltar_turno()
    return vectores
