"""Embeddings for the chunk store and for search queries.

One function per model. Each takes a list of texts (batched: much faster than
one text at a time) and returns one normalized vector per text, as lists of
floats ready for pgvector. Normalized vectors make cosine distance (<=>) the
same ranking as the dot product.

What each model needs, from its sentence-transformers config on the Hub:
  - SimCSE (ours): [CLS] pooling + the Dense/tanh layer from training. 768 dims,
    128-token window. Symmetric: queries and chunks are embedded the same way.
  - gte-large: mean pooling. 1024 dims, 512 tokens. Symmetric.
  - multilingual-e5-base: mean pooling. 768 dims, 512 tokens. Asymmetric:
    chunks need "passage: " and queries need "query: ".

The worker and the API both import this module: chunks and queries must go
through the same model. With INFERENCE_URL set (api and worker in compose),
_encode sends the texts to the inference service (app/inferencia.py), the only
process that loads the models; without it, each model is loaded once per
process, on first use. Runs on the GPU when the container can see one,
otherwise on the CPU.
"""

import os
from functools import lru_cache

import httpx
import torch
from sentence_transformers import SentenceTransformer

from app.chunking import MODEL_128, MODEL_E5, MODEL_GTE

# Pinned Hub revisions: the benchmark stays reproducible if a model is updated.
REVISIONS = {
    MODEL_128: "7beb2959a61682b6ad1a27371462884bb4d0a8b2",
    MODEL_GTE: "4bef63f39fcc5e2d6b0aae83089f307af4970164",
    MODEL_E5: "d128750597153bb5987e10b1c3493a34e5a4502a",
}
# Window of each model. Chunks already fit; long queries get truncated here.
MAX_TOKENS = {MODEL_128: 128, MODEL_GTE: 512, MODEL_E5: 512}

DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
BATCH_SIZE = 32
INFERENCE_URL = os.getenv("INFERENCE_URL")
# Set on the api: its searches go ahead of the worker's indexing batches.
INFERENCE_PRIORITY = os.getenv("INFERENCE_PRIORITY") == "1"


@lru_cache(maxsize=None)
def _model(name: str) -> SentenceTransformer:
    # float32 always: gte-large's config says float16, which is slow on CPU and
    # isn't what the store keeps (vector = float32).
    model = SentenceTransformer(
        name, revision=REVISIONS[name], device=DEVICE, model_kwargs={"dtype": torch.float32}
    )
    model.max_seq_length = MAX_TOKENS[name]
    return model


def _encode(name: str, texts: list[str]) -> list[list[float]]:
    if not texts:
        return []
    if INFERENCE_URL:  # api and worker: the service splits the texts into batches
        r = httpx.post(f"{INFERENCE_URL}/embed", json={"modelo": name, "textos": texts, "prioridad": INFERENCE_PRIORITY},
                       timeout=httpx.Timeout(None, connect=10))  # no read limit: the Celery time limit bounds a document
        r.raise_for_status()
        return r.json()
    vectors = _model(name).encode(
        texts, batch_size=BATCH_SIZE, normalize_embeddings=True, convert_to_numpy=True
    )
    return vectors.tolist()


def embed_simcse(texts: list[str]) -> list[list[float]]:
    """Our U2T02 model. Same call for chunks and queries."""
    return _encode(MODEL_128, texts)


def embed_gte(texts: list[str]) -> list[list[float]]:
    """gte-large. Same call for chunks and queries."""
    return _encode(MODEL_GTE, texts)


def embed_e5(texts: list[str], is_query: bool = False) -> list[list[float]]:
    """multilingual-e5-base with its prefixes: "query: " or "passage: "."""
    prefix = "query: " if is_query else "passage: "
    return _encode(MODEL_E5, [prefix + t for t in texts])


# Wrong E5 configuration, only for the benchmark (Part 4 asks for at least one
# as a benchmark row): no prefixes, texts go to the model as they are. It uses
# the same E5 model as embed_e5, already cached by _model, so nothing extra is
# loaded; only the prefixes change. The interface,
# the API and the worker never call this, and the store keeps only the correct
# embeddings: the benchmark embeds chunks and queries this way on the fly.
# Each entry: (prefix for queries, prefix for passages/chunks).
E5_WRONG = {
    "no_prefix": ("", ""),
}


def embed_e5_wrong(texts: list[str], config: str, is_query: bool = False) -> list[list[float]]:
    """multilingual-e5-base in a wrong configuration ("no_prefix")."""
    query_prefix, passage_prefix = E5_WRONG[config]
    prefix = query_prefix if is_query else passage_prefix
    return _encode(MODEL_E5, [prefix + t for t in texts])
