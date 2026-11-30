"""Provisional Streamlit UI for Document Intelligence.

- Subir: sends files to the API (POST /tasks).
- Estado: lists every document and its latest status (GET /documents).
- Resultados: browses the output volume (mounted read-only) and renders the .md files.
"""

import json
import os
import re
from datetime import datetime
from pathlib import Path

import requests
import streamlit as st

API_URL = os.getenv("API_URL", "http://localhost:8000")
OUTPUT_DIR = Path(os.getenv("OUTPUT_DIR", "/data/output"))

st.set_page_config(page_title="Document Intelligence", layout="wide")
st.title("Document Intelligence")

tab_upload, tab_status, tab_results = st.tabs(["Subir", "Estado", "Resultados"])

UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")


def fetch_documents() -> list[dict] | None:
    try:
        return requests.get(f"{API_URL}/documents", timeout=10).json()
    except requests.RequestException as e:
        st.error(f"No se pudo contactar la API ({e})")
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
        "Archivos (pdf, png, jpg, txt)",
        type=["pdf", "png", "jpg", "txt"],
        accept_multiple_files=True,
    )
    if st.button("Enviar", disabled=not files):
        for f in files:
            try:
                r = requests.post(
                    f"{API_URL}/tasks",
                    files={"file": (f.name, f.getvalue(), f.type)},
                    timeout=60,
                )
            except requests.RequestException as e:
                st.error(f"{f.name}: no se pudo contactar la API ({e})")
                continue
            if r.status_code == 202:
                st.success(f"{f.name} → en cola. file_id: `{r.json()['file_id']}`")
            else:
                detail = r.json().get("detail", r.text) if r.headers.get("content-type", "").startswith("application/json") else r.text
                st.error(f"{f.name}: error {r.status_code} — {detail}")


# ---------------------------------------------------------------- Estado
with tab_status:
    st.button("Refrescar", key="refresh")  # any click reruns the script

    if docs is not None:
        statuses = sorted({d["status"] for d in docs})
        chosen = st.multiselect("Filtrar por estado", statuses, default=statuses)
        rows = [d for d in docs if d["status"] in chosen]
        st.caption(f"{len(rows)} de {len(docs)} documentos")
        st.dataframe(
            rows,
            use_container_width=True,
            hide_index=True,
            column_order=["original_name", "status", "message", "created_at", "file_id"],
            column_config={
                "original_name": "Nombre",
                "status": "Estado",
                "message": "Mensaje",
                "created_at": st.column_config.DatetimeColumn("Fecha", format="DD/MM/YYYY HH:mm:ss"),
                "file_id": "file_id",
            },
        )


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
            st.caption(f"(imagen no encontrada: {m.group(1)})")
        pos = m.end()
    st.markdown(text[pos:])


with tab_results:
    if not OUTPUT_DIR.is_dir():
        st.warning(f"No existe la carpeta {OUTPUT_DIR}")
    else:
        folders = ["."] + sorted(
            str(p.relative_to(OUTPUT_DIR)) for p in OUTPUT_DIR.rglob("*") if p.is_dir()
        )
        def folder_label(f: str) -> str:
            if f == ".":
                return "output (raíz)"
            name = original_name(Path(f))
            return f"{name} — imágenes ({f[:8]}…)" if name else f

        folder = st.selectbox("Carpeta", folders, format_func=folder_label)
        current = OUTPUT_DIR / folder

        entries = sorted(
            (p for p in current.iterdir() if p.is_file()),
            key=lambda p: p.stat().st_mtime,
            reverse=True,
        )
        only_md = st.checkbox("Solo .md", value=True)
        if only_md:
            entries = [p for p in entries if p.suffix == ".md"]

        if not entries:
            st.info("No hay archivos en esta carpeta.")
        else:
            def file_label(p: Path) -> str:
                name = original_name(p)
                when = datetime.fromtimestamp(p.stat().st_mtime).strftime("%d/%m %H:%M")
                if name:
                    return f"{name}  ·  {when}  ·  {p.name[:8]}…{p.suffix}"
                return f"{p.name}  ·  {when}"

            chosen = st.selectbox("Archivo (más reciente primero)", entries, format_func=file_label)
            st.subheader(original_name(chosen) or chosen.name)
            st.caption(f"Archivo: {chosen.name}")
            st.download_button("Descargar", chosen.read_bytes(), file_name=chosen.name)
            st.divider()

            if chosen.suffix == ".md":
                if st.toggle("Ver markdown crudo"):
                    st.code(chosen.read_text(encoding="utf-8", errors="replace"), language="markdown")
                else:
                    render_markdown(chosen)
            elif chosen.suffix == ".json":
                st.json(json.loads(chosen.read_text(encoding="utf-8")), expanded=False)
            elif chosen.suffix.lower() in (".png", ".jpg", ".jpeg"):
                st.image(str(chosen))
            else:
                st.code(chosen.read_text(encoding="utf-8", errors="replace"))
