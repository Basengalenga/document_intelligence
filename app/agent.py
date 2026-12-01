"""RAG chatbot: an LLM that can call our semantic search as a tool (Part 7).

The model gets the user's question plus the conversation so far, and decides
whether to search, with what query, and when it has enough to answer. Every
claim taken from the corpus must cite its document and chunk.

Runs on OpenRouter through its OpenAI-compatible API. The key is read from
OPENROUTER_API_KEY (.env, never committed).

Fixed settings (declare them in the report):
  MODEL           OPENROUTER_MODEL env var, default qwen/qwen3.7-flash
  TEMPERATURE     0
  MAX_TOOL_CALLS  5 searches per question
  K               5 results per search
  SYSTEM_PROMPT   below

The search tool calls our GET /search endpoint over HTTP (SEARCH_API_URL,
default http://localhost:8000: the API calling itself inside its container).

Usage:
  - API:     POST /chat (see main.py); the interface keeps the history.
  - Console: python -m app.agent [chunking] [modelo]  (with the API running)
"""

import json
import os

import httpx
from openai import OpenAI

from app.consultas import COMBINACIONES

MODEL = os.getenv("OPENROUTER_MODEL", "qwen/qwen3.7-flash")
TEMPERATURE = 0
MAX_TOOL_CALLS = 5
K = 5
SEARCH_API_URL = os.getenv("SEARCH_API_URL", "http://localhost:8000")

SYSTEM_PROMPT = """Eres un asistente que responde preguntas sobre una colección de documentos.

Reglas:
- Usa la herramienta `search` para buscar información en los documentos antes de responder
  preguntas sobre su contenido. Puedes buscar varias veces con consultas distintas si la
  primera búsqueda no basta.
- Escribe SIEMPRE las consultas de `search` en inglés, aunque el usuario hable en español u
  otro idioma: los documentos están en inglés y algunos modelos de embeddings solo
  entienden inglés. Traduce la pregunta a una consulta en inglés antes de buscar.
- Responde solo con información que aparezca en los resultados de búsqueda. Si no
  encuentras la respuesta, dilo claramente; no inventes.
- Cada afirmación que venga de los documentos debe citar su fuente con el formato
  [nombre_del_documento, chunk N], usando los campos `document` y `chunk` del resultado.
- Si la pregunta es un saludo o no trata de los documentos, responde sin buscar.
- Responde en el idioma del usuario."""

TOOLS = [{
    "type": "function",
    "function": {
        "name": "search",
        "description": (
            "Búsqueda semántica en la colección de documentos. Devuelve los chunks más "
            "parecidos a la consulta, cada uno con su documento, número de chunk, texto y score."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "Search query in English, in natural language"},
            },
            "required": ["query"],
        },
    },
}]

_client: OpenAI | None = None


def client() -> OpenAI:
    """Created on first use, so the API still starts without a key."""
    global _client
    if _client is None:
        key = os.getenv("OPENROUTER_API_KEY")
        if not key:
            raise RuntimeError("OPENROUTER_API_KEY is not set (.env)")
        # 60 s per LLM call, 1 retry: a stuck provider fails with an error instead of hanging the chat.
        _client = OpenAI(base_url="https://openrouter.ai/api/v1", api_key=key, timeout=60, max_retries=1)
    return _client


def search_tool(query: str, chunking: str, modelo: str) -> list[dict]:
    """Runs one search through GET /search and keeps what the model needs to read and cite."""
    resp = httpx.get(f"{SEARCH_API_URL}/search", params={"q": query, "chunking": chunking, "modelo": modelo, "k": K},
                     timeout=120)
    resp.raise_for_status()
    return [
        {
            "document": r["original_name"] or r["file_id"],
            "file_id": r["file_id"],  # for the interface only, not sent to the model
            "chunk": r["position"],
            "score": round(r["score"], 3),
            "text": r["text"],
        }
        for r in resp.json()
    ]


def chat(message: str, history: list[dict], chunking: str = "128", modelo: str = "gte") -> dict:
    """One chatbot turn.

    history: previous turns, [{"role": "user"|"assistant", "content": str}, ...].
    Only questions and final answers are kept between turns; the search results
    of a turn are not, so the context doesn't grow with every chunk read.

    Returns {"answer", "history" (with this turn appended), "searches"}, where
    searches lists every tool call of this turn: [{"query", "results"}, ...].
    """
    if (chunking, modelo) not in COMBINACIONES:
        raise ValueError(f"Invalid combination {chunking}+{modelo}")

    messages = [{"role": "system", "content": SYSTEM_PROMPT}, *history, {"role": "user", "content": message}]
    searches: list[dict] = []

    while True:
        # Once the search budget is spent, the model has to answer with what it has.
        out_of_budget = len(searches) >= MAX_TOOL_CALLS
        if out_of_budget:
            messages.append({"role": "user", "content": "Ya no puedes buscar más. Responde con lo que encontraste."})
        resp = client().chat.completions.create(
            model=MODEL,
            messages=messages,
            temperature=TEMPERATURE,
            **({} if out_of_budget else {"tools": TOOLS}),
        )
        msg = resp.choices[0].message

        if not msg.tool_calls:
            answer = msg.content or ""
            break

        messages.append(msg.model_dump(exclude_none=True))
        for call in msg.tool_calls:
            if len(searches) >= MAX_TOOL_CALLS:
                content = {"error": "Search limit reached"}
            else:
                try:
                    query = json.loads(call.function.arguments)["query"]
                    results = search_tool(query, chunking, modelo)
                    searches.append({"query": query, "results": results})
                    content = [{k: v for k, v in r.items() if k != "file_id"} for r in results]
                except (json.JSONDecodeError, KeyError, TypeError) as e:
                    content = {"error": f"Invalid arguments: {e}"}
                except httpx.HTTPError as e:
                    content = {"error": f"Search failed: {e}"}
            messages.append({"role": "tool", "tool_call_id": call.id,
                             "content": json.dumps(content, ensure_ascii=False)})

    new_history = [*history, {"role": "user", "content": message}, {"role": "assistant", "content": answer}]
    return {"answer": answer, "history": new_history, "searches": searches}


if __name__ == "__main__":
    import sys

    chunking = sys.argv[1] if len(sys.argv) > 1 else "128"
    modelo = sys.argv[2] if len(sys.argv) > 2 else "gte"
    print(f"Chatbot ({MODEL}, {chunking}+{modelo}). Ctrl+C o 'salir' para terminar.")
    history: list[dict] = []
    try:
        while (q := input("\nTú: ").strip()).lower() != "salir":
            if not q:
                continue
            turn = chat(q, history, chunking, modelo)
            history = turn["history"]
            for s in turn["searches"]:
                print(f"  [search] {s['query']}")
            print(f"\nBot: {turn['answer']}")
    except (KeyboardInterrupt, EOFError):
        pass
