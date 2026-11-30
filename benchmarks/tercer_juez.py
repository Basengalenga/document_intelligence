"""Third judge: breaks the ties between Haiku and Gemini (majority of 3).

Reads what benchmark.py already produced (resultados/top5.csv and
resultados/juicios.csv), so it does not search or call the first two judges
again. Only the pairs where Haiku and Gemini disagree in binary are sent to
the third judge: on the others two votes already agree and a third vote
cannot change the majority, so the result is the same as a 3-judge majority
vote on every pair.

The third judge works on its own: it gets the same UMBRELA prompt with the
question and the chunk text, and never sees the other judges' grades. Its
0-3 grade is binarized like the others (2-3 relevant) and that vote decides
the pair. Then metrics and report are recomputed.

    docker compose run --rm -v "$PWD/benchmarks:/app/benchmarks" api \
        python -m benchmarks.tercer_juez

The votes are saved in the `tercero` column of juicios.csv: a rerun only asks
for the pairs still without a vote.
"""

import csv
import json
import os
import sys
import threading
from concurrent.futures import ThreadPoolExecutor

from openai import OpenAI

from benchmarks import benchmark as b

# Model of the third judge on OpenRouter. Must be of another family than the
# first two (Anthropic, Google) and than the agent's (Qwen): OpenAI, chosen by
# the team. gpt-5.6-luna does not accept `temperature` on OpenRouter (not in
# its supported_parameters, checked 2026-11-30), so no extra parameters.
MODELO = "openai/gpt-5.6-luna"
EXTRA: dict = {}


def leer_csv(nombre: str) -> list[dict]:
    with open(b.RESULTADOS / nombre, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def main() -> None:
    if MODELO == "PENDIENTE":
        sys.exit("Set MODELO in benchmarks/tercer_juez.py before running it.")
    b.TERCER_JUEZ_REPORTE["modelo"] = MODELO

    preguntas = json.loads((b.AQUI / "preguntas.json").read_text(encoding="utf-8"))
    top5 = leer_csv("top5.csv")
    juicios = leer_csv("juicios.csv")
    b.guardar_juicios(juicios)  # recompute binary labels and finals with the current rules

    pendientes = [r for r in juicios if b.es_desacuerdo(r) and r["tercero"] == ""]
    print(f"Disagreements: {sum(b.es_desacuerdo(r) for r in juicios)}; "
          f"{len(pendientes)} to send to {MODELO}")
    if pendientes:
        cliente = OpenAI(base_url="https://openrouter.ai/api/v1", api_key=os.environ["OPENROUTER_API_KEY"])
        hechos = 0
        candado = threading.Lock()

        def tarea(r):
            nonlocal hechos
            r["tercero"] = b.juzgar(cliente, "tercero", r["pregunta"], r["texto"], MODELO, EXTRA)
            with candado:
                hechos += 1
                if hechos % 10 == 0:
                    print(f"  {hechos}/{len(pendientes)}")

        try:
            with ThreadPoolExecutor(b.HILOS) as ex:
                list(ex.map(tarea, pendientes))
        finally:  # keep the votes already made if the run stops halfway
            b.guardar_juicios(juicios)
    b.guardar_juicios(juicios)

    if b.finalizar(top5, juicios, preguntas):
        print("Done: benchmarks/resultados/reporte.md")
    else:
        print("Pending labels: rerun this script, or write 0/1 in `humano` for a failed judge.")


if __name__ == "__main__":
    main()
