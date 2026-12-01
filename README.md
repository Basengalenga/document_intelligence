# Document Intelligence — RAG over your documents

Upload documents, and an asynchronous pipeline parses, chunks and embeds them
into PostgreSQL + pgvector. A web interface lets you manage the
collection, search it by meaning with three embedding models, and chat with an
agent that searches the documents and cites its sources.

```
 React UI  (:8501) ──▶ FastAPI (:8000) ──▶ Redis ──▶ Celery worker ──▶ Postgres + pgvector
                        │   │  ▲                    (parse → chunk)
                        │   ▼  │ GET /search               │
                        │  agent (/chat) ──▶ OpenRouter    │
                        │                                  │
                        │ POST /embed          POST /embed │
                        └──────────▶ inferencia ◀──────────┘
                              (embedding models, loaded once)
```

| Service      | What it does                                                    |
| ------------ | --------------------------------------------------------------- |
| `api`        | FastAPI: uploads, document lifecycle, search, chatbot           |
| `worker`     | Celery: parses and chunks documents, embeds them via `inferencia` |
| `inferencia` | Embedding models, loaded once; embeds for the api and the worker |
| `hybrid-ocr` | OCR server used by the worker for scans and images              |
| `postgres`   | pgvector store (chunks + embeddings) and document registry      |
| `redis`      | Task queue                                                      |
| `interfaz`   | React UI (nginx); proxies `/api` to the api                     |
| `flower`     | Celery monitoring                                               |

## How to run

1. Copy `.env_example` to `.env` and put your OpenRouter key in it (only
   needed for the chatbot; never commit `.env`):

   ```bash
   cp .env_example .env
   ```

2. Start everything:

   ```bash
   docker compose up -d --build
   ```

   The first start downloads the OCR and embedding models (a few GB); later
   starts reuse the `models_cache` volume.

3. Open:
   - Interface: http://localhost:8501
   - API docs: http://localhost:8000/docs
   - Flower: http://localhost:5555

In the interface (React, in `frontend/`; UPY purple palette, dark by default,
light in the sidebar):

- **Chat:** ask questions; the agent searches and cites `[document, chunk N]`.
  Citations are clickable and open the chunk's text on the right; "Searched N
  times" lists every search the agent made. The picker in the input box chooses
  the chunk set and embedding model in one step (only valid pairs are offered).
  Chats are saved in this browser (sidebar, "Recents"); the API stays stateless.
  A citation opens the document by its `file_id` (`/chat` returns it with each
  result; the model never sees it), so two documents with the same name are
  told apart. If the OpenRouter key is missing, rejected or out of credits, the
  chat says how to fix it above the input and doesn't send.
- **Search:** semantic search with the same picker and the number of results.
- **Documents:** upload (PDF, PNG, JPG, TXT), see each status (refreshes on its
  own while something is processing), activate/deactivate, delete, and open a
  document's extracted Markdown, raw Markdown or JSON.
- **API indicator** (sidebar): online or unreachable; click it for what that
  means, when it was last checked, and to check again.

The 126-token set is called `128` in the code and API (SimCSE's 128-token
window minus `[CLS]`/`[SEP]`); only the label says 126.

nginx serves the build, proxies `/api` to the api service (so no CORS) and
serves the output volume at `/output`. To work on the UI with hot reload
(stack up):

```bash
cd frontend && npm install && npm run dev   # http://localhost:5173
```

The previous Streamlit UI is still in `interfaz_de_document_intelligence/`, but
compose no longer runs it.

The chatbot also runs in a terminal (with the stack up):

```bash
docker compose exec api python -m app.agent 128 gte
```

## Benchmark corpus and docs

The benchmark was measured on two documents, kept in `benchmarks/corpus/`
(`attention_is_all_you_need.pdf` and `content.pdf`, the chayote paper). Its
results are in `benchmarks/resultados/`. Project notes and report material are
in `docs/`.

## Endpoints

| Method | Path                            | Description                                  |
| ------ | ------------------------------- | -------------------------------------------- |
| GET    | `/health`                       | Liveness check                               |
| POST   | `/tasks`                        | Upload a document (returns 202 + `file_id`)  |
| GET    | `/tasks/{task_id}`              | Celery task status                           |
| GET    | `/documents`                    | Every document with its status and `active`  |
| POST   | `/documents/{file_id}/deactivate` | Hide from search (no reprocessing)         |
| POST   | `/documents/{file_id}/activate` | Show in search again                         |
| DELETE | `/documents/{file_id}`          | Delete document, chunks and embeddings       |
| GET    | `/search`                       | `q`, `chunking` (128/508), `modelo` (simcse/gte/e5), `k` |
| POST   | `/chat`                         | One chatbot turn: `message`, `history`, `chunking`, `modelo` |
| GET    | `/chat/config`                  | Agent settings: model, temperature, limits, system prompt |
| GET    | `/chat/status`                  | Is the OpenRouter key set and accepted? (`ok`, `reason`) |
| GET    | `/results/{file_id}`            | Extracted Markdown                           |

If the chatbot says the key is missing or rejected, check it with
`curl localhost:8000/chat/status` (it asks OpenRouter for the key's info and
uses no credits). After editing `.env`, run `docker compose up -d api`:
`restart` keeps the old environment.

## Agent settings

Model `qwen/qwen3.7-flash` (OpenRouter), temperature 0, at most 5 searches per
question, 5 results per search. The system prompt is in `app/agent.py` and in
`GET /chat/config`. The search tool calls `GET /search`.

## Inference service

The three embedding models (~3 GB) live only in the `inferencia` service
(`app/inferencia.py`). The api (search queries) and the worker (chunks) call
its `POST /embed` through `app/vectorizer.py` (`INFERENCE_URL`), so the models
are in memory once instead of once per process, and the worker can run more
than one process (`--concurrency=2`).

- The models load when the service starts; the api and the worker start once
  it is healthy. The first start downloads them, so its healthcheck allows up
  to 30 minutes.
- Texts are embedded one batch at a time: 1 text per batch on the CPU (batch
  size barely changes CPU speed) and 32 on a CUDA GPU.
- Between batches, the api's searches (`INFERENCE_PRIORITY`) go ahead of the
  worker's indexing, so a search during indexing waits at most one batch.
  Measured on a 4-core CPU while indexing a 61 + 17 chunk document: searches
  took a median of 0.36 s (at most 2.5 s), instead of 3 to 42 s without
  priority.
- Without `INFERENCE_URL` (e.g. the benchmark run outside compose),
  `vectorizer.py` loads the models in its own process, as before.

## Database image: why `pgvector/pgvector:pg16-trixie`

Postgres runs from `pgvector/pgvector:pg16-trixie` instead of the plain
`postgres:16` image (and instead of `pgvector/pgvector:pg16`, the tag the
assignment suggests):

- **pgvector instead of `postgres:16`:** the chunk store needs vector columns.
  The pgvector image is Postgres 16 with the extension already built in; the
  API enables it on startup with `CREATE EXTENSION IF NOT EXISTS vector`.
- **The `-trixie` variant instead of `pg16`:** the stack previously ran on
  `postgres:16`, which is built on Debian *trixie* (glibc 2.41), while
  `pgvector/pgvector:pg16` is built on Debian *bookworm* (glibc 2.36). Opening
  the existing `postgres_data` volume with the bookworm image makes Postgres
  warn about a *collation version mismatch*: text sort order comes from glibc,
  so indexes on text columns built under 2.41 may be out of order under 2.36.
  The `-trixie` variant uses the same glibc as before, so the existing volume
  opens with no warning and no rebuild.

Tested by creating a database with `postgres:16` and reopening its volume with
each image: `pg16` printed the collation warning, `pg16-trixie` did not, and
the data and pgvector (0.8.7) worked in both.
