# Benchmark general

Generado: 2026-11-30 21:52 UTC. Script: `benchmarks/benchmark.py`.

- Preguntas: 24 (`benchmarks/preguntas.json`).
- Pool: top-5 de cada configuración; 449 pares pregunta–chunk juzgados.
- Jueces: `anthropic/claude-haiku-5.5`, `google/gemini-3.8-flash` con el prompt UMBRELA (0–3); relevante = 2 o 3.

## Acuerdo entre jueces (kappa de Cohen)

| Conjunto | Pares | Acuerdo binario | κ binario | κ 0–3 |
|---|---|---|---|---|
| todos | 449 | 0.938 | 0.838 | 0.739 |
| 126 | 262 | 0.920 | 0.784 | 0.731 |
| 508 | 187 | 0.963 | 0.907 | 0.750 |

Desacuerdos en binario: 28. Resueltos por el tercer juez (mayoría de 3): 28; por una persona: 0. Juicios fallidos: 0. Pendientes: 0.

Tercer juez: `openai/gpt-5.6-luna`. En los 28 desacuerdos votó igual que Haiku 16 veces e igual que Gemini 12 veces; 16 quedaron como relevantes.

## Resultados

| Chunking | Modelo | Configuración | Recall@5 | R_cap@5 | Hit@5 | Preguntas |
|---|---|---|---|---|---|---|
| 126 | simcse | correcta | **0.416** | 0.416 | 0.667 | 24 |
| 126 | gte | correcta | **0.815** | 0.815 | 0.917 | 24 |
| 126 | e5 | correcta (query: / passage:) | **0.903** | 0.903 | 1.000 | 24 |
| 126 | e5 | incorrecta (sin prefijos) | **0.874** | 0.874 | 1.000 | 24 |
| 508 | gte | correcta | **0.851** | 0.851 | 0.958 | 24 |
| 508 | e5 | correcta (query: / passage:) | **0.965** | 0.965 | 1.000 | 24 |
| 508 | e5 | incorrecta (sin prefijos) | **0.936** | 0.936 | 1.000 | 24 |

### Por tipo de pregunta

| Chunking | Modelo | Configuración | Recall@5 cortas | Recall@5 largas | R_cap@5 cortas | R_cap@5 largas | Hit@5 cortas | Hit@5 largas |
|---|---|---|---|---|---|---|---|---|
| 126 | simcse | correcta | 0.356 | 0.452 | 0.356 | 0.452 | 0.556 | 0.733 |
| 126 | gte | correcta | 0.863 | 0.787 | 0.863 | 0.787 | 1.000 | 0.867 |
| 126 | e5 | correcta (query: / passage:) | 0.978 | 0.859 | 0.978 | 0.859 | 1.000 | 1.000 |
| 126 | e5 | incorrecta (sin prefijos) | 0.978 | 0.812 | 0.978 | 0.812 | 1.000 | 1.000 |
| 508 | gte | correcta | 0.963 | 0.784 | 0.963 | 0.784 | 1.000 | 0.933 |
| 508 | e5 | correcta (query: / passage:) | 0.944 | 0.978 | 0.944 | 0.978 | 1.000 | 1.000 |
| 508 | e5 | incorrecta (sin prefijos) | 0.889 | 0.964 | 0.889 | 0.964 | 1.000 | 1.000 |

Por pregunta, con rel = chunks relevantes del pool y hits = los de rel que están en el top-5: Recall@5 = hits / |rel|; R_cap@5 = hits / min(|rel|, 5); Hit@5 = 1 si hits > 0. Promedio sobre las preguntas con al menos un chunk relevante.

