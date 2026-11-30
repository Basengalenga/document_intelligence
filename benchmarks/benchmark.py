"""General benchmark (Part 5): Recall@5, R_cap@5 and Hit@5 of every model and
configuration.

Run it with the stack up, in a one-off container of the api image (it has the
database, the OpenRouter key from .env and is on the compose network). --build
rebuilds the image so it has the current app/ code (embed_e5_wrong);
benchmarks/ is mounted:

    docker compose run --rm --build -v "$PWD/benchmarks:/app/benchmarks" api \
        python -m benchmarks.benchmark

Steps:
  1. Retrieval, top-5 of each of the 24 questions (preguntas.json):
     - Correct configurations: through the running API, GET /search. The
       benchmark loads no model for them: it uses the ones the API already
       has, and measures exactly what a user gets.
     - Wrong E5 configuration (no prefixes): not in the store and not offered
       by the API, so only this one loads E5 here, embeds the chunks of
       active documents and the questions without prefix, and searches with
       exact cosine similarity (like /search). The model is freed afterwards.
  2. Pooling (TREC): per chunk set and question, the union of the top-5 of
     every row. Only those chunks are judged.
  3. Judging: two LLM judges (OpenRouter) give each pair a 0-3 grade with the
     UMBRELA prompt; grades 2-3 = relevant (1), 0-1 = not relevant (0).
     Judgments are cached in resultados/juicios.csv: a rerun only judges new
     pairs. Cohen's kappa between the judges goes to the report.
  4. Disagreements (the two judges differ in binary): decided by a third,
     independent LLM judge, majority of 3 votes. That judge runs in its own
     script, benchmarks/tercer_juez.py, so the retrieval and the first two
     judges don't run again. A person may override any pair by writing 0 or 1
     in the `humano` column of juicios.csv.
  5. Metrics, once every pair has a final label: Recall@5, R_cap@5 and Hit@5
     per row, overall and for short and long questions.

Outputs in benchmarks/resultados/: top5.csv, juicios.csv,
metricas_por_pregunta.csv, tabla.csv and reporte.md.

Chunk sets: "126" is the set the API calls chunking=128 (table chunks_128,
named after SimCSE's 128-token window; the real limit is 126 content tokens).
"508" is chunks_508. A chunk is identified by (chunk set, file_id, position).
"""

import csv
import gc
import json
import os
import re
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

import httpx
import numpy as np
import torch
from openai import OpenAI, RateLimitError
from sqlalchemy import text

from app import vectorizer
from app.db import engine
from app.vectorizer import embed_e5_wrong

AQUI = Path(__file__).resolve().parent
RESULTADOS = AQUI / "resultados"
K = 5

# The API service, reached by its compose name from the one-off container.
API_URL = os.getenv("BENCHMARK_API_URL", "http://api:8000")

# Chunk set label -> (value of the API's `chunking` parameter, table).
CONJUNTOS = {"126": ("128", "chunks_128"), "508": ("508", "chunks_508")}

# Rows of the benchmark: (chunk set, model, configuration, how to retrieve).
# "api" = GET /search; "sin_prefijos" = E5 without prefixes, computed here.
CONFIGS = [
    ("126", "simcse", "correcta", "api"),
    ("126", "gte", "correcta", "api"),
    ("126", "e5", "correcta (query: / passage:)", "api"),
    ("126", "e5", "incorrecta (sin prefijos)", "sin_prefijos"),
    ("508", "gte", "correcta", "api"),
    ("508", "e5", "correcta (query: / passage:)", "api"),
    ("508", "e5", "incorrecta (sin prefijos)", "sin_prefijos"),
]

# ---- LLM judges -----------------------------------------------------------

# Two judges from different families, latest Haiku and Gemini Flash on
# OpenRouter (checked 2026-11-30). claude-haiku-5.5 does not accept
# `temperature` on OpenRouter (not in its supported_parameters), so only
# Gemini gets temperature 0. Both use their default reasoning.
JUECES = {
    "haiku": ("anthropic/claude-haiku-5.5", {}),
    "gemini": ("google/gemini-3.8-flash", {"temperature": 0}),
}
# Requests per minute per judge (None = no limit). OpenRouter limits new
# accounts to 20 RPM on gemini-3.8-flash (error 429 "new-account-rpm").
RPM = {"haiku": None, "gemini": 18, "tercero": None}
MAX_INTENTOS = 3      # answers without a valid "##final score"
MAX_ESPERAS_429 = 10  # rate-limit errors, each followed by a pause
HILOS = 8

_turno = {j: 0.0 for j in RPM}
_candados = {j: threading.Lock() for j in RPM}


def esperar_turno(juez: str) -> None:
    """Spaces the requests of a judge to stay under its RPM."""
    if not RPM[juez]:
        return
    with _candados[juez]:
        ahora = time.monotonic()
        inicio = max(ahora, _turno[juez])
        _turno[juez] = inicio + 60 / RPM[juez]
    time.sleep(inicio - ahora)

# UMBRELA zero-shot prompt (qrel_zeroshot_bing), verbatim (except that the
# original ends three of the scale lines with a trailing space) from
# https://github.com/castorini/umbrela, file
# src/umbrela/prompts/prompt_templates/qrel_zeroshot_bing.yaml at commit
# 01cc3abfb11fdce82613cf4d58254bb52095c04e (Apache-2.0). Upadhyay et al.,
# 2024, arXiv:2406.06519; it reproduces the prompt of Thomas et al., SIGIR 2024.
PROMPT_UMBRELA = """Given a query and a passage, you must provide a score on an integer scale of 0 to 3 with the following meanings:
0 = represent that the passage has nothing to do with the query,
1 = represents that the passage seems related to the query but does not answer it,
2 = represents that the passage has some answer for the query, but the answer may be a bit unclear, or hidden amongst extraneous information and
3 = represents that the passage is dedicated to the query and contains the exact answer.

Important Instruction: Assign category 1 if the passage is somewhat related to the topic but not completely, category 2 if passage presents something very important related to the entire topic but also has some extra information and category 3 if the passage only and entirely refers to the topic. If none of the above satisfies give it category 0.

Query: {query}
Passage: {passage}

Split this problem into steps:
Consider the underlying intent of the search.
Measure how well the content matches a likely intent of the query (M).
Measure how trustworthy the passage is (T).
Consider the aspects above and the relative importance of each, and decide on a final score (O). Final score must be an integer value only.
Do not provide any code in result. Provide each score in the format of: ##final score: score without providing any reasoning."""

SCORE = re.compile(r"##\s*final score:\s*([0-3])", re.IGNORECASE)


def binario(grado: str) -> str:
    """TREC DL / UMBRELA binarization: 2-3 relevant, 0-1 not."""
    return "" if grado == "" else str(int(int(grado) >= 2))


def juzgar(cliente: OpenAI, juez: str, pregunta: str, texto: str,
           modelo: str | None = None, extra: dict | None = None) -> str:
    """0-3 grade as a string, or "" if no valid answer after MAX_INTENTOS.

    `juez` names the judge (its RPM slot); modelo/extra default to JUECES[juez].
    """
    if modelo is None:
        modelo, extra = JUECES[juez]
    prompt = PROMPT_UMBRELA.format(query=pregunta, passage=texto)
    intentos = esperas = 0
    while intentos < MAX_INTENTOS and esperas <= MAX_ESPERAS_429:
        esperar_turno(juez)
        try:
            r = cliente.chat.completions.create(
                model=modelo, messages=[{"role": "user", "content": prompt}], **extra
            )
        except RateLimitError:  # 429: wait and retry, doesn't use up an attempt
            esperas += 1
            time.sleep(15)
            continue
        except Exception as e:  # other network/API error: retry
            print(f"  {juez}: {e}", file=sys.stderr)
            intentos += 1
            continue
        m = SCORE.search(r.choices[0].message.content or "")
        if m:
            return m.group(1)
        intentos += 1
    return ""


# ---- 1. retrieval ---------------------------------------------------------

def buscar_api(cliente: httpx.Client, pregunta: str, conjunto: str, modelo: str) -> list[dict]:
    """Top-K from GET /search: [{file_id, documento, posicion, texto, score}]."""
    r = cliente.get(f"{API_URL}/search", params={
        "q": pregunta, "chunking": CONJUNTOS[conjunto][0], "modelo": modelo, "k": K,
    })
    r.raise_for_status()
    return [{"file_id": x["file_id"], "documento": x["original_name"], "posicion": x["position"],
             "texto": x["text"], "score": x["score"]} for x in r.json()]


def chunks_activos(tabla: str) -> list[dict]:
    """Chunks of active documents (same filter as /search)."""
    sql = f"""
        SELECT c.file_id, c.original_name, c.position, c.text
        FROM {tabla} c
        LEFT JOIN document_state s ON s.file_id = c.file_id
        WHERE COALESCE(s.active, TRUE)
        ORDER BY c.id
    """
    with engine.connect() as conn:
        return [{"file_id": r.file_id, "documento": r.original_name, "posicion": r.position, "texto": r.text}
                for r in conn.execute(text(sql))]


def buscar_sin_prefijos(preguntas: list[dict], conjunto: str) -> list[list[dict]]:
    """Top-K per question with E5 without prefixes, exact cosine search."""
    chunks = chunks_activos(CONJUNTOS[conjunto][1])
    matriz = np.array(embed_e5_wrong([c["texto"] for c in chunks], "no_prefix"), dtype=np.float32)
    q = np.array(embed_e5_wrong([p["pregunta"] for p in preguntas], "no_prefix", is_query=True),
                 dtype=np.float32)
    # Normalized vectors: dot product = cosine similarity (same order as <=>).
    scores = q @ matriz.T
    return [[{**chunks[i], "score": float(fila[i])} for i in np.argsort(-fila, kind="stable")[:K]]
            for fila in scores]


def recuperar(preguntas: list[dict]) -> list[dict]:
    filas = []
    with httpx.Client(timeout=300) as cliente:  # first query per model loads it in the API
        for conjunto, modelo, config, via in CONFIGS:
            print(f"Retrieval: {conjunto} · {modelo} · {config}")
            if via == "api":
                tops = [buscar_api(cliente, p["pregunta"], conjunto, modelo) for p in preguntas]
            else:
                tops = buscar_sin_prefijos(preguntas, conjunto)
            for p, top in zip(preguntas, tops):
                for rank, c in enumerate(top, start=1):
                    filas.append({"chunking": conjunto, "modelo": modelo, "configuracion": config,
                                  "pregunta_id": p["id"], "rank": rank, **c,
                                  "score": round(c["score"], 6)})
    # Free E5: the only model this process loaded.
    vectorizer._model.cache_clear()
    gc.collect()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()
    return filas


# ---- 2-4. pooling, judging, disagreements ---------------------------------

CAMPOS_JUICIOS = ["chunking", "pregunta_id", "file_id", "documento", "posicion", "pregunta",
                  "texto", "haiku", "gemini", "tercero", "haiku_bin", "gemini_bin", "tercero_bin",
                  "humano", "resuelto_por", "final"]


def clave(r: dict) -> tuple:
    return (str(r["chunking"]), str(r["pregunta_id"]), str(r["file_id"]), str(r["posicion"]))


def juzgar_pool(top5: list[dict], preguntas: list[dict]) -> list[dict]:
    ruta = RESULTADOS / "juicios.csv"
    previos = {}
    if ruta.exists():
        with open(ruta, newline="", encoding="utf-8") as f:
            previos = {clave(r): r for r in csv.DictReader(f)}

    por_id = {p["id"]: p["pregunta"] for p in preguntas}
    pool = {}
    for r in top5:
        k = clave(r)
        if k not in pool:
            pool[k] = previos.get(k) or {
                "chunking": r["chunking"], "pregunta_id": r["pregunta_id"], "file_id": r["file_id"],
                "documento": r["documento"], "posicion": r["posicion"],
                "pregunta": por_id[r["pregunta_id"]], "texto": r["texto"],
                "haiku": "", "gemini": "", "tercero": "", "humano": "",
            }
    juicios = sorted(pool.values(), key=lambda r: (r["chunking"], int(r["pregunta_id"]),
                                                  r["documento"] or "", int(r["posicion"])))

    pendientes = [(r, j) for r in juicios for j in JUECES if r[j] == ""]
    print(f"Pool: {len(juicios)} pairs; {len(pendientes)} judgments to make")
    if pendientes:
        cliente = OpenAI(base_url="https://openrouter.ai/api/v1", api_key=os.environ["OPENROUTER_API_KEY"])
        hechos = 0
        candado = threading.Lock()

        def tarea(par):
            nonlocal hechos
            r, j = par
            r[j] = juzgar(cliente, j, r["pregunta"], r["texto"])
            with candado:
                hechos += 1
                if hechos % 50 == 0:
                    print(f"  {hechos}/{len(pendientes)}")

        try:
            with ThreadPoolExecutor(HILOS) as ex:
                list(ex.map(tarea, pendientes))
        finally:  # keep what was judged even if the run stops halfway
            guardar_juicios(juicios)
    guardar_juicios(juicios)
    return juicios


def es_desacuerdo(r: dict) -> bool:
    """Both judges answered and they differ in binary."""
    return r["haiku_bin"] != "" and r["gemini_bin"] != "" and r["haiku_bin"] != r["gemini_bin"]


def guardar_juicios(juicios: list[dict]) -> None:
    """Final label of each pair, in this order:
      humano   - a person wrote 0/1 in `humano`: it wins.
      acuerdo  - Haiku and Gemini agree in binary.
      tercero  - they disagree: the third judge breaks the tie (majority of 3;
                 with one vote each way, the third vote is the majority).
      ""       - pending: no third vote yet, or a judge failed.
    """
    for r in juicios:
        r.setdefault("tercero", "")
        for j in ("haiku", "gemini", "tercero"):
            r[f"{j}_bin"] = binario(r[j])
        humano = str(r.get("humano", "")).strip()
        if humano in ("0", "1"):
            r["final"], r["resuelto_por"] = humano, "humano"
        elif r["haiku_bin"] != "" and r["haiku_bin"] == r["gemini_bin"]:
            r["final"], r["resuelto_por"] = r["haiku_bin"], "acuerdo"
        elif es_desacuerdo(r) and r["tercero_bin"] != "":
            r["final"], r["resuelto_por"] = r["tercero_bin"], "tercero"
        else:
            r["final"], r["resuelto_por"] = "", ""
    escribir_csv(RESULTADOS / "juicios.csv", juicios, CAMPOS_JUICIOS)


def kappa(a: list[str], b: list[str]) -> float | None:
    """Cohen's kappa: (po - pe) / (1 - pe)."""
    n = len(a)
    if n == 0:
        return None
    po = sum(x == y for x, y in zip(a, b)) / n
    pe = sum((a.count(c) / n) * (b.count(c) / n) for c in set(a) | set(b))
    return None if pe == 1 else (po - pe) / (1 - pe)


# ---- 5. metrics -----------------------------------------------------------

METRICAS = ["recall@5", "r_cap@5", "hit@5"]


def metricas(top5: list[dict], juicios: list[dict], preguntas: list[dict]) -> tuple[list, list]:
    """Per question, with rel = relevant chunks in the pool and hits = rel in the top-5:
      recall@5 = hits / |rel|            (standard recall)
      r_cap@5  = hits / min(|rel|, 5)    (BEIR's recall_cap: 1.0 is always reachable)
      hit@5    = 1 if hits > 0 else 0    (BEIR's top_k_accuracy)
    Questions with no relevant chunk in the pool are left out of every mean.
    """
    relevantes = {}
    for r in juicios:
        if r["final"] == "1":
            relevantes.setdefault((r["chunking"], str(r["pregunta_id"])), set()).add(clave(r)[2:])
    tops = {}
    for r in top5:
        tops.setdefault((r["chunking"], r["modelo"], r["configuracion"], str(r["pregunta_id"])), set()).add(clave(r)[2:])

    por_pregunta = []
    for conjunto, modelo, config, _ in CONFIGS:
        for p in preguntas:
            rel = relevantes.get((conjunto, str(p["id"])), set())
            hits = len(rel & tops.get((conjunto, modelo, config, str(p["id"])), set()))
            por_pregunta.append({
                "chunking": conjunto, "modelo": modelo, "configuracion": config,
                "pregunta_id": p["id"], "documento": p["documento"], "tipo": p["tipo"],
                "n_relevantes": len(rel), "relevantes_en_top5": hits,
                "recall@5": round(hits / len(rel), 4) if rel else "",
                "r_cap@5": round(hits / min(len(rel), K), 4) if rel else "",
                "hit@5": int(hits > 0) if rel else "",
            })

    def media(filas, m):
        v = [f[m] for f in filas if f[m] != ""]
        return round(sum(v) / len(v), 4) if v else ""

    tabla = []
    for conjunto, modelo, config, _ in CONFIGS:
        filas = [f for f in por_pregunta if (f["chunking"], f["modelo"], f["configuracion"]) == (conjunto, modelo, config)]
        fila = {"chunking": conjunto, "modelo": modelo, "configuracion": config}
        for m in METRICAS:
            fila[m] = media(filas, m)
        for tipo in ("corta", "larga"):
            for m in METRICAS:
                fila[f"{m}_{tipo}s"] = media([f for f in filas if f["tipo"] == tipo], m)
        fila["preguntas_evaluadas"] = sum(f["recall@5"] != "" for f in filas)
        tabla.append(fila)
    return por_pregunta, tabla


# ---- output ---------------------------------------------------------------

def escribir_csv(ruta: Path, filas: list[dict], campos: list[str]) -> None:
    with open(ruta, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=campos, extrasaction="ignore")
        w.writeheader()
        w.writerows(filas)


def fmt(x) -> str:
    return "—" if x in ("", None) else (f"{x:.3f}" if isinstance(x, float) else str(x))


def reporte(juicios: list[dict], tabla: list | None, preguntas: list[dict]) -> str:
    ahora = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    validos = [r for r in juicios if r["haiku"] != "" and r["gemini"] != ""]
    lineas = [
        "# Benchmark general", "",
        f"Generado: {ahora}. Script: `benchmarks/benchmark.py`.", "",
        f"- Preguntas: {len(preguntas)} (`benchmarks/preguntas.json`).",
        f"- Pool: top-{K} de cada configuración; {len(juicios)} pares pregunta–chunk juzgados.",
        "- Jueces: " + ", ".join(f"`{m}`" for m, _ in JUECES.values())
        + " con el prompt UMBRELA (0–3); relevante = 2 o 3.",
        "", "## Acuerdo entre jueces (kappa de Cohen)", "",
        "| Conjunto | Pares | Acuerdo binario | κ binario | κ 0–3 |", "|---|---|---|---|---|",
    ]
    for conjunto in ["todos", *CONJUNTOS]:
        sub = [r for r in validos if conjunto == "todos" or r["chunking"] == conjunto]
        a, b = [r["haiku_bin"] for r in sub], [r["gemini_bin"] for r in sub]
        acuerdo = sum(x == y for x, y in zip(a, b)) / len(sub) if sub else None
        lineas.append(f"| {conjunto} | {len(sub)} | {fmt(acuerdo)} | {fmt(kappa(a, b))} | "
                      f"{fmt(kappa([r['haiku'] for r in sub], [r['gemini'] for r in sub]))} |")

    fallidos = len(juicios) - len(validos)
    desacuerdos = [r for r in juicios if es_desacuerdo(r)]
    pendientes = [r for r in juicios if r["final"] == ""]
    por = {m: sum(r["resuelto_por"] == m for r in juicios) for m in ("acuerdo", "tercero", "humano")}
    lineas += ["", f"Desacuerdos en binario: {len(desacuerdos)}. Resueltos por el tercer juez "
               f"(mayoría de 3): {por['tercero']}; por una persona: {por['humano']}. "
               f"Juicios fallidos: {fallidos}. Pendientes: {len(pendientes)}.", ""]
    votos = [r for r in desacuerdos if r["tercero_bin"] != ""]
    if votos:
        lineas += [f"Tercer juez: `{TERCER_JUEZ_REPORTE.get('modelo', '?')}`. En los {len(votos)} desacuerdos "
                   f"votó igual que Haiku {sum(r['tercero_bin'] == r['haiku_bin'] for r in votos)} veces "
                   f"e igual que Gemini {sum(r['tercero_bin'] == r['gemini_bin'] for r in votos)} veces; "
                   f"{sum(r['final'] == '1' for r in votos)} quedaron como relevantes.", ""]

    if tabla is None:
        lineas += ["## Resultados", "",
                   f"**Faltan {len(pendientes)} etiquetas.** Corre `benchmarks/tercer_juez.py` para los "
                   "desacuerdos; si un juez falló, escribe 0 o 1 en la columna `humano` de `juicios.csv`.", ""]
        return "\n".join(lineas)

    lineas += ["## Resultados", "",
               "| Chunking | Modelo | Configuración | Recall@5 | R_cap@5 | Hit@5 | Preguntas |",
               "|---|---|---|---|---|---|---|"]
    for t in tabla:
        lineas.append(f"| {t['chunking']} | {t['modelo']} | {t['configuracion']} | **{fmt(t['recall@5'])}** | "
                      f"{fmt(t['r_cap@5'])} | {fmt(t['hit@5'])} | {t['preguntas_evaluadas']} |")
    lineas += ["", "### Por tipo de pregunta", "",
               "| Chunking | Modelo | Configuración | Recall@5 cortas | Recall@5 largas | "
               "R_cap@5 cortas | R_cap@5 largas | Hit@5 cortas | Hit@5 largas |",
               "|---|---|---|---|---|---|---|---|---|"]
    for t in tabla:
        celdas = " | ".join(fmt(t[f"{m}_{tipo}s"]) for m in METRICAS for tipo in ("corta", "larga"))
        lineas.append(f"| {t['chunking']} | {t['modelo']} | {t['configuracion']} | {celdas} |")
    sin_rel = sorted({(r["chunking"], int(r["pregunta_id"])) for r in juicios}
                     - {(r["chunking"], int(r["pregunta_id"])) for r in juicios if r["final"] == "1"})
    lineas += ["",
               "Por pregunta, con rel = chunks relevantes del pool y hits = los de rel que están en el top-5: "
               "Recall@5 = hits / |rel|; R_cap@5 = hits / min(|rel|, 5); Hit@5 = 1 si hits > 0. "
               "Promedio sobre las preguntas con al menos un chunk relevante.", ""]
    if sin_rel:
        lineas.append("Preguntas sin ningún chunk relevante en el pool (fuera del promedio): "
                      + ", ".join(f"{c} #{q}" for c, q in sin_rel) + ".")
    return "\n".join(lineas) + "\n"


# Set by tercer_juez.py so the report names the third judge's model.
TERCER_JUEZ_REPORTE: dict = {}


def finalizar(top5: list[dict], juicios: list[dict], preguntas: list[dict]) -> bool:
    """Metrics and report once every pair has a final label. False if some are pending."""
    if any(r["final"] == "" for r in juicios):
        (RESULTADOS / "reporte.md").write_text(reporte(juicios, None, preguntas), encoding="utf-8")
        return False
    por_pregunta, tabla = metricas(top5, juicios, preguntas)
    escribir_csv(RESULTADOS / "metricas_por_pregunta.csv", por_pregunta, list(por_pregunta[0]))
    escribir_csv(RESULTADOS / "tabla.csv", tabla, list(tabla[0]))
    (RESULTADOS / "reporte.md").write_text(reporte(juicios, tabla, preguntas), encoding="utf-8")
    return True


def main() -> None:
    RESULTADOS.mkdir(exist_ok=True)
    preguntas = json.loads((AQUI / "preguntas.json").read_text(encoding="utf-8"))

    top5 = recuperar(preguntas)
    escribir_csv(RESULTADOS / "top5.csv", top5,
                 ["chunking", "modelo", "configuracion", "pregunta_id", "rank",
                  "file_id", "documento", "posicion", "score"])

    juicios = juzgar_pool(top5, preguntas)
    if finalizar(top5, juicios, preguntas):
        print("Done: benchmarks/resultados/reporte.md")
    else:
        print("Pending labels: run benchmarks/tercer_juez.py for the disagreements.")


if __name__ == "__main__":
    main()
