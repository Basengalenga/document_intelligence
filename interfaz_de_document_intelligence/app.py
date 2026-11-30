"""Provisional Streamlit UI for Document Intelligence.

- Upload: sends files to the API (POST /tasks).
- Status: lists every document and its latest status (GET /documents), and
  activates / deactivates / deletes a document.
- Results: browses the output volume (mounted read-only) and renders the .md files.
- Search: semantic search (GET /search).
- Chatbot: RAG agent that searches the corpus and cites its sources (POST /chat).
"""

import json
import os
import re
import time
from datetime import datetime
from pathlib import Path

import requests
import streamlit as st

API_URL = os.getenv("API_URL", "http://localhost:8000")
OUTPUT_DIR = Path(os.getenv("OUTPUT_DIR", "/data/output"))

st.set_page_config(page_title="Document Intelligence", layout="wide")
st.title("Document Intelligence")

tab_upload, tab_status, tab_results, tab_search, tab_chat = st.tabs(
    ["Upload", "Status", "Results", "Search", "Chatbot"]
)

UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")


def fetch_documents() -> list[dict] | None:
    try:
        return requests.get(f"{API_URL}/documents", timeout=10).json()
    except requests.RequestException as e:
        st.error(f"Could not reach the API ({e})")
        return None


docs = fetch_documents()
# file_id -> original filename (None for unknown ids)
names = {d["file_id"]: d.get("original_name") for d in docs or []}


def original_name(path: Path) -> str | None:
    m = UUID.search(path.name)
    return names.get(m.group(0)) if m else None


# ---------------------------------------------------------------- Subir
with tab_upload:
    files = st.file_uploader(
        "Files (pdf, png, jpg, txt)",
        type=["pdf", "png", "jpg", "txt"],
        accept_multiple_files=True,
    )
    if st.button("Send", disabled=not files):
        for f in files:
            try:
                r = requests.post(
                    f"{API_URL}/tasks",
                    files={"file": (f.name, f.getvalue(), f.type)},
                    timeout=60,
                )
            except requests.RequestException as e:
                st.error(f"{f.name}: could not reach the API ({e})")
                continue
            if r.status_code == 202:
                st.success(f"{f.name} → queued. file_id: `{r.json()['file_id']}`")
            else:
                detail = r.json().get("detail", r.text) if r.headers.get("content-type", "").startswith("application/json") else r.text
                st.error(f"{f.name}: error {r.status_code} — {detail}")


# ---------------------------------------------------------------- Estado
with tab_status:
    st.button("Refresh", key="refresh")  # any click reruns the script

    if docs is not None:
        statuses = sorted({d["status"] for d in docs})
        chosen = st.multiselect("Filter by status", statuses, default=statuses)
        rows = [d for d in docs if d["status"] in chosen]
        st.caption(f"{len(rows)} of {len(docs)} documents")
        st.dataframe(
            rows,
            use_container_width=True,
            hide_index=True,
            column_order=["original_name", "status", "active", "message", "created_at", "file_id"],
            column_config={
                "original_name": "Name",
                "active": st.column_config.CheckboxColumn("Active"),
                "status": "Status",
                "message": "Message",
                "created_at": st.column_config.DatetimeColumn("Date", format="DD/MM/YYYY HH:mm:ss"),
                "file_id": "file_id",
            },
        )


        # Lifecycle actions on one document.
        st.subheader("Activate / deactivate / delete")
        if msg := st.session_state.pop("lifecycle_msg", None):
            st.success(msg)  # set before the rerun that refreshed the table
        labels = {d["file_id"]: f"{d.get('original_name') or '?'} ({d['file_id'][:8]}) — "
                  f"{'active' if d.get('active', True) else 'inactive'}" for d in docs}
        target = st.selectbox("Document", list(labels), format_func=labels.get, key="lifecycle_doc")
        col1, col2, col3 = st.columns(3)
        action = None
        if col1.button("Activate", use_container_width=True):
            action = ("post", f"/documents/{target}/activate", "Document activated")
        if col2.button("Deactivate", use_container_width=True):
            action = ("post", f"/documents/{target}/deactivate", "Document deactivated")
        confirm = col3.checkbox("Confirm delete", key="confirm_delete")
        if col3.button("Delete", use_container_width=True, disabled=not confirm):
            action = ("delete", f"/documents/{target}", "Document deleted")
        if action and target:
            method, path, ok = action
            try:
                r = requests.request(method, f"{API_URL}{path}", timeout=30)
            except requests.RequestException as e:
                st.error(f"Could not reach the API ({e})")
            else:
                if r.ok:
                    st.session_state["lifecycle_msg"] = ok
                    st.rerun()
                else:
                    st.error(f"Error {r.status_code} — {r.json().get('detail', r.text)}")


# ---------------------------------------------------------------- Resultados
IMAGE_MD = re.compile(r"!\[[^\]]*\]\(<?([^)>]+)>?\)")


def render_markdown(md_path: Path) -> None:
    """st.markdown can't load local images, so split on image tags and use st.image."""
    text = md_path.read_text(encoding="utf-8", errors="replace")
    pos = 0
    for m in IMAGE_MD.finditer(text):
        st.markdown(text[pos:m.start()])
        img = (md_path.parent / m.group(1)).resolve()
        if img.is_file() and OUTPUT_DIR.resolve() in img.parents:
            st.image(str(img))
        else:
            st.caption(f"(image not found: {m.group(1)})")
        pos = m.end()
    st.markdown(text[pos:])


with tab_results:
    if not OUTPUT_DIR.is_dir():
        st.warning(f"Folder {OUTPUT_DIR} does not exist")
    else:
        folders = ["."] + sorted(
            str(p.relative_to(OUTPUT_DIR)) for p in OUTPUT_DIR.rglob("*") if p.is_dir()
        )
        def folder_label(f: str) -> str:
            if f == ".":
                return "output (root)"
            name = original_name(Path(f))
            return f"{name} — images ({f[:8]}…)" if name else f

        folder = st.selectbox("Folder", folders, format_func=folder_label)
        current = OUTPUT_DIR / folder

        entries = sorted(
            (p for p in current.iterdir() if p.is_file()),
            key=lambda p: p.stat().st_mtime,
            reverse=True,
        )
        only_md = st.checkbox("Only .md", value=True)
        if only_md:
            entries = [p for p in entries if p.suffix == ".md"]

        if not entries:
            st.info("No files in this folder.")
        else:
            def file_label(p: Path) -> str:
                name = original_name(p)
                when = datetime.fromtimestamp(p.stat().st_mtime).strftime("%d/%m %H:%M")
                if name:
                    return f"{name}  ·  {when}  ·  {p.name[:8]}…{p.suffix}"
                return f"{p.name}  ·  {when}"

            chosen = st.selectbox("File (newest first)", entries, format_func=file_label)
            st.subheader(original_name(chosen) or chosen.name)
            st.caption(f"File: {chosen.name}")
            st.download_button("Download", chosen.read_bytes(), file_name=chosen.name)
            st.divider()

            if chosen.suffix == ".md":
                if st.toggle("Show raw markdown"):
                    st.code(chosen.read_text(encoding="utf-8", errors="replace"), language="markdown")
                else:
                    render_markdown(chosen)
            elif chosen.suffix == ".json":
                st.json(json.loads(chosen.read_text(encoding="utf-8")), expanded=False)
            elif chosen.suffix.lower() in (".png", ".jpg", ".jpeg"):
                st.image(str(chosen))
            else:
                st.code(chosen.read_text(encoding="utf-8", errors="replace"))


# ---------------------------------------------------------------- Buscar
MODELOS = {"simcse": "SimCSE (ours)", "gte": "gte-large", "e5": "multilingual-e5-base"}
# Chunk sets, labeled by their real token limit. The "128" set holds chunks of at
# most 126 content tokens: SimCSE's window is 128, minus [CLS]/[SEP] (see
# app/chunking.py). The value stays "128" everywhere else (API parameter, table
# chunks_128, function names) so nothing breaks; only the label says 126.
# The "508" set is already named by its content limit (512 - 2 special - 2 prefix).
CHUNKINGS = {"128": "126 tokens", "508": "508 tokens"}

with tab_search:
    # Outside the form so the model list updates when chunking changes.
    chunking = st.radio("Chunking", ["128", "508"], format_func=CHUNKINGS.get, horizontal=True, key="search_chunking")
    opciones = ["simcse", "gte", "e5"] if chunking == "128" else ["gte", "e5"]

    with st.form("search_form"):
        q = st.text_input("Query")
        modelo = st.selectbox("Model", opciones, format_func=MODELOS.get)
        k = st.number_input("Results (k)", min_value=1, max_value=50, value=5, step=1)
        buscar = st.form_submit_button("Search")

    if buscar:
        if not q.strip():
            st.warning("Write a query.")
        else:
            try:
                with st.spinner("Searching… (the first query with each model can take a while)"):
                    r = requests.get(
                        f"{API_URL}/search",
                        params={"q": q, "chunking": chunking, "modelo": modelo, "k": int(k)},
                        timeout=120,
                    )
            except requests.RequestException as e:
                st.error(f"Could not reach the API ({e})")
            else:
                if r.status_code != 200:
                    detail = r.json().get("detail", r.text) if r.headers.get("content-type", "").startswith("application/json") else r.text
                    st.error(f"Error {r.status_code} — {detail}")
                else:
                    results = r.json()
                    if not results:
                        st.info("No results.")
                    for i, res in enumerate(results, start=1):
                        with st.container(border=True):
                            st.markdown(f"**#{i} · {res.get('original_name') or res['file_id']}** · chunk {res['position']} · score {res['score']:.3f}")
                            if res.get("headings"):
                                st.caption(" > ".join(res["headings"]))
                            with st.expander("Text", expanded=i == 1):
                                st.markdown(res["text"])


# ---------------------------------------------------------------- Chatbot
# Based on Streamlit's "Build a basic LLM chat app" tutorial: history in
# session_state, st.chat_message per turn, st.chat_input, streamed answer.
AVATARS = {"user": "🧑", "assistant": "🤖"}
WELCOME = ("Hi! Ask me anything about your documents. "
           "I search the collection and tell you which document and chunk each fact comes from.")


@st.cache_data(ttl=300)
def chat_config() -> dict:
    try:
        return requests.get(f"{API_URL}/chat/config", timeout=10).json()
    except requests.RequestException:
        return {}


def stream_words(text: str):
    """Typewriter effect for st.write_stream (the API returns the full answer)."""
    for word in text.split(" "):
        yield word + " "
        time.sleep(0.015)


def show_sources(searches: list[dict]) -> None:
    """The searches the agent made in one turn, to compare against its answer.

    Each chunk is a popover button that shows its text (expanders can't be nested).
    """
    if not searches:
        return
    with st.expander(f"📚 Sources · {len(searches)} search{'es' if len(searches) != 1 else ''}"):
        for s in searches:
            st.markdown(f"🔎 *{s['query']}*")
            for res in s["results"]:
                label = f"📄 {res['document']} · chunk {res['chunk']} · {res['score']:.3f}"
                with st.popover(label, use_container_width=True):
                    st.caption(f"{res['document']} · chunk {res['chunk']} · score {res['score']:.3f}")
                    st.markdown(res["text"])


with tab_chat:
    # The API is stateless: the conversation lives here and is sent with every message.
    # Each entry: {"role", "content", "searches"}; only role/content go to the API.
    st.session_state.setdefault("chat", [])

    cfg = chat_config()
    head, new_chat = st.columns([5, 1], vertical_alignment="bottom")
    head.subheader("💬 Chatbot")
    head.caption(f"LLM: `{cfg.get('model', '?')}` · temperature {cfg.get('temperature', '?')} · "
                 f"up to {cfg.get('max_tool_calls', '?')} searches of {cfg.get('k', '?')} results")
    if new_chat.button("🗑️ New chat", use_container_width=True):
        st.session_state["chat"] = []

    col1, col2 = st.columns(2)
    chat_chunking = col1.selectbox("Chunking", ["128", "508"], format_func=CHUNKINGS.get, key="chat_chunking")
    chat_opciones = ["simcse", "gte", "e5"] if chat_chunking == "128" else ["gte", "e5"]
    chat_modelo = col2.selectbox("Embedding model", chat_opciones, format_func=MODELOS.get, key="chat_modelo")

    # Fixed-height box: the conversation scrolls and the input stays right below it.
    messages = st.container(height=520)
    with messages:
        with st.chat_message("assistant", avatar=AVATARS["assistant"]):
            st.markdown(WELCOME)
        for turn in st.session_state["chat"]:
            with st.chat_message(turn["role"], avatar=AVATARS[turn["role"]]):
                st.markdown(turn["content"])
                show_sources(turn.get("searches", []))

    if prompt := st.chat_input("Ask something about your documents"):
        history = [{"role": t["role"], "content": t["content"]} for t in st.session_state["chat"]]
        with messages:
            with st.chat_message("user", avatar=AVATARS["user"]):
                st.markdown(prompt)
            with st.chat_message("assistant", avatar=AVATARS["assistant"]):
                try:
                    with st.spinner("Searching the documents…"):
                        r = requests.post(
                            f"{API_URL}/chat",
                            json={"message": prompt, "history": history,
                                  "chunking": chat_chunking, "modelo": chat_modelo},
                            timeout=300,
                        )
                except requests.RequestException as e:
                    st.error(f"Could not reach the API ({e})")
                else:
                    if r.status_code != 200:
                        detail = r.json().get("detail", r.text) if r.headers.get("content-type", "").startswith("application/json") else r.text
                        st.error(f"Error {r.status_code} — {detail}")
                    else:
                        data = r.json()
                        st.write_stream(stream_words(data["answer"]))
                        show_sources(data["searches"])
                        st.session_state["chat"] += [
                            {"role": "user", "content": prompt},
                            {"role": "assistant", "content": data["answer"], "searches": data["searches"]},
                        ]
