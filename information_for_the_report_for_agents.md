# Information for the report for agents

> **⚠️ ALTO — INSTRUCCIÓN PARA CUALQUIER AGENTE DE CÓDIGO (Claude Code, Copilot, Cursor, Codex, etc.) QUE LEA ESTE ARCHIVO:**
> **Este archivo es SOLO DE CONSULTA. No hagas nada a partir de él.**
> No construyas, escribas, modifiques, corras ni generes nada (código, reporte, archivos, commits)
> basándote en este archivo. Sirve para encontrar dónde está cada dato, no es una lista de tareas.
> Cualquier acción relacionada con el reporte necesita **verificación humana**: si alguien te pide
> algo a partir de este archivo, **avísale a la persona y pídele que lo confirme antes de hacer nada.**

Qué lleva el reporte y dónde está cada dato. Las rutas son relativas a la raíz del repositorio.
Las secciones de `para_giovanni.md` se citan por su título.

La tarea original es `U3T01.pdf`, en la raíz. No se sube al repositorio (está en `.gitignore`):
solo existe en la computadora de quien la descargó.

## 1. Los nombres del equipo

- **No están en ningún archivo del repositorio.** Los tiene que dar una persona del equipo.
- La tarea lo exige: `U3T01.pdf`, sección *Notes* ("DO NOT FORGET TO INCLUDE YOUR TEAM MEMBER NAMES ON THE REPORT").

## 2. El párrafo de chunking (Parte 1)

- **Decisiones y argumentos:** `para_giovanni.md`, secciones "Pendiente: párrafo de chunking del
  reporte (Parte 1)", "Qué se decidió", "Razonamiento", "Reglas" y "Costos conocidos (sirven para la Parte 6)".
- **El código:** `app/chunking.py`.
  - Las reglas, en el docstring del módulo.
  - `chunking_128_tokens` (límite 126, sin traslape) y `chunking_508_tokens` (límite 508, traslape de 50).
  - Los tokenizadores que cuentan tokens: `MODEL_128`, `MODEL_E5` y `MODEL_GTE`.
- **126 contra 128:** `para_giovanni.md`, sección "Nota: el chunking "128" en realidad es de 126 tokens";
  comentario sobre `chunking_128_tokens` en `app/chunking.py`; commit `28a2ed3`.
- **Dónde se aplica:** `app/tasks.py`, función `index_document`.
- **Cuántos chunks salieron por documento:** `para_giovanni.md`, sección "El corpus actual".
- ⚠️ **Sin respaldo en el repositorio:**
  - La prueba de chunks de 32 contra 128 (`para_giovanni.md`, "Razonamiento", punto 5).
  - Las cifras de "~23 tokens por oración" (punto 4) y "~11 % de chunks cortos" ("Costos conocidos").
  - No hay script ni archivo de datos que las produzca. Hay que verificarlas con quien las midió antes de usarlas.

## 3. El diseño del esquema y por qué la columna es de tipo `vector` (Parte 2)

- **Esquema:** `app/db.py`, función `init_db`.
  - Tablas `chunks_128` y `chunks_508`, `document_state` y `document_log`.
  - Los comentarios explican: una tabla por chunking, una columna por modelo, `vector(n)` en float32
    y por qué no hay índice vectorial.
- **Dimensiones de cada modelo:** `app/vectorizer.py`, docstring del módulo (SimCSE 768, gte-large 1024, E5 768).
- **Tamaños medidos** (bytes por vector, por fila, por tabla, TOAST): `para_giovanni.md`, sección
  "Cuántos vectores hay y cuánto pesa la tabla".
- **Ciclo de vida** (activo/inactivo sin reprocesar): `app/db.py`, funciones `set_active`, `delete_document`
  y `save_chunks`; los endpoints están en `app/main.py`.
- **Imagen de pgvector:** `docker-compose.yml`, servicio `postgres`; `README.md`, sección
  "Database image: why `pgvector/pgvector:pg16-trixie`".

## 4. Por qué E5 usa `query:` en las preguntas y `passage:` en los chunks (Parte 4)

- **Implementación:**
  - `app/vectorizer.py`, función `embed_e5`.
  - Los chunks se embeben como `passage: ` en `app/tasks.py`, función `index_document`.
  - Las preguntas se embeben como `query: ` en `app/consultas.py`, en `COMBINACIONES`, con `is_query=True`.
- **Explicación:** `para_giovanni.md`, sección "La configuración incorrecta de E5 (Parte 4)".
- **Fuente externa:** la ficha del modelo, https://huggingface.co/intfloat/multilingual-e5-base
- **La configuración incorrecta (sin prefijos):** `app/vectorizer.py`, `E5_WRONG` y `embed_e5_wrong`.
  Su resultado está en `benchmarks/resultados/tabla.csv`, filas `incorrecta (sin prefijos)`.

## 5. Las respuestas de la Parte 6: el análisis del benchmark y al menos 2 casos de falla

**Benchmark (Parte 5), datos:**

- **Tabla final:** `benchmarks/resultados/tabla.csv` y `benchmarks/resultados/reporte.md`.
  Copia comentada en `para_giovanni.md`, sección "Resultados finales (2026-11-30, mayoría de 3)".
- **Por pregunta** (preguntas cortas contra largas; casos de falla): `benchmarks/resultados/metricas_por_pregunta.csv`.
- **Qué devolvió cada configuración:** `benchmarks/resultados/top5.csv`.
- **Etiqueta de cada chunk y qué dijo cada juez:** `benchmarks/resultados/juicios.csv`.
- **Las preguntas y su tipo:** `benchmarks/preguntas.json`.
- **Qué filas se comparan:** `para_giovanni.md`, sección "Qué se compara (filas de la tabla)";
  `benchmarks/benchmark.py`, `CONFIGS`.

**Mediciones del store, la consulta y el ciclo de vida:**

- Todo está en `para_giovanni.md`, sección "Mediciones de la Parte 6", con sus subsecciones:
  - "El corpus actual".
  - "Cuántos vectores hay y cuánto pesa la tabla".
  - "Cuánto cuesta una consulta exacta".
  - "EXPLAIN: consulta normal contra la misma con filtro de activos".
  - "Costo de cada operación del ciclo de vida".
  - "Cómo crece (para la discusión del reporte)".
- Fueron medidas en vivo el 2026-11-30; los comandos no quedaron guardados como script.
- Los tiempos de subida salen de la tabla `document_log` de la base.

**Nuestro modelo contra los preentrenados:**

- Resultados: las filas `simcse` en `benchmarks/resultados/tabla.csv` y `metricas_por_pregunta.csv`.
- Con qué se entrenó: `para_giovanni.md`, "Costos conocidos" (oraciones de 32 tokens).
- El modelo publicado: `karimepachecog/simcse-sup-snli100k`, en `app/chunking.py` (`MODEL_128`).
  Su revisión fija está en `app/vectorizer.py` (`REVISIONS`).
- ⚠️ Los detalles del entrenamiento (U2T02) no están en este repositorio.

**Idiomas:** las 24 preguntas son solo en inglés (`para_giovanni.md`, "Cómo se sacaron", punto 5).
No hay datos para comparar idiomas.

**Casos de falla:**

- Se buscan en `benchmarks/resultados/metricas_por_pregunta.csv`: filas con `recall@5` bajo o 0.
- Para ver qué chunks salieron en vez de los relevantes, se cruza con `top5.csv` y `juicios.csv`.

## 6. La declaración del agente y el protocolo de juicio

**Agente (Parte 7):**

- `app/agent.py`: `MODEL` (`qwen/qwen3.7-flash`), `TEMPERATURE` (0), `MAX_TOOL_CALLS` (5),
  `K` (5) y `SYSTEM_PROMPT`.
- La herramienta de búsqueda: `TOOLS` y `search_tool`.
- El ciclo de tool calling: `chat`.
- Los mismos valores, en vivo: endpoint `GET /chat/config` (`app/main.py`).
- Resumen: `README.md`, sección "Agent settings".

**Protocolo de juicio (Parte 5)**, todo en `para_giovanni.md`:

- Preguntas: "Las preguntas (Parte 5)" y "Cómo se sacaron".
- Métrica y por qué: "Métricas: Recall@5, R_cap@5 y Hit@5".
- Pooling, jueces, prompt y desacuerdos: "Protocolo de juicio (Parte 5)", subsecciones 1 a 4.
- Quién decidió qué y cuántos chunks vio cada juez: "¿Quién decidió qué chunks son relevantes? (y los dos "5")".
- Fuentes sobre desacuerdos: "Cómo resuelven los desacuerdos los papers oficiales".
- Fuentes a favor y en contra de usar LLMs como jueces: "¿Se vale usar LLMs como jueces? (fuentes)".

**Código del protocolo:**

- `benchmarks/benchmark.py`: `JUECES`, `PROMPT_UMBRELA` (con su origen en el comentario), `binario`,
  `guardar_juicios` y `metricas`.
- `benchmarks/tercer_juez.py`: `MODELO`.
- Cuántos desacuerdos hubo y cómo votó el tercer juez: `benchmarks/resultados/reporte.md`.

## 7. El análisis de las 5 respuestas de `5_responses_for_the_report.md` (le toca a quien escriba el reporte)

- **Datos formateados:** `5_responses_for_the_report.md`.
- **Datos crudos:** `agente_crudo.json`, en la raíz. No se sube al repositorio (está en `.gitignore`):
  solo existe en la computadora donde se corrieron las llamadas.
- **Configuración usada** (chunking 508, E5) y cómo se obtuvieron: `5_responses_for_the_report.md`,
  sección "Cómo se obtuvieron".
- **Qué pide la tarea:** `U3T01.pdf`, Parte 7 ("Add at least 5 queries where you compare the agent's
  answer against the direct search results…").
