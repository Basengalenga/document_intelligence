# Para Giovanni

## Pendiente: párrafo de chunking del reporte (Parte 1)

Falta redactar en el reporte el párrafo que **declara y defiende la estrategia de chunking**
(la tarea lo pide: "Declare your strategy and defend it in a short paragraph").
El código ya está en `app/chunking.py`. Abajo van las decisiones para escribirlo.

## Qué se decidió

**Modelos:** nuestro `karimepachecog/simcse-sup-snli100k` (ganador de U2T02),
`thenlper/gte-large` (simétrico) e `intfloat/multilingual-e5-base` (E5, asimétrico). Todo en inglés.

**Dos chunkings, dos benchmarks:**

| Función | Límite | Modelos | Traslape |
|---|---|---|---|
| `chunking_128_tokens` | 126 tokens de contenido (128 − `[CLS]`/`[SEP]`), contados con el tokenizador de nuestro modelo | Los 3 | No |
| `chunking_508_tokens` | 508 tokens (512 − 2 especiales − 2 del prefijo `passage: ` de E5), verificados con los tokenizadores de E5 y gte | E5 y gte | Hasta 50 tokens de oraciones completas |

## Razonamiento

1. No sabemos qué documentos van a llegar, pero el parser siempre entrega Markdown:
   usamos su estructura (títulos, párrafos, listas, tablas) cuando existe y las oraciones cuando no.
2. El tamaño lo define la ventana del modelo: si un chunk la pasa, el modelo trunca en silencio.
   El límite de 128 es el de nuestro modelo; todos los modelos de ese benchmark ven los mismos chunks,
   así se comparan modelos y no tamaños de chunk.
3. Sin traslape en 128: nunca se corta una oración, y en 126 tokens el traslape se comería mucho del chunk.
4. Traslape de 50 en 508: en nuestro corpus una oración mide ~23 tokens en promedio y 9 de cada 10
   miden ≤ 44, así que 50 tokens ≈ 2 oraciones y es ~10 % del chunk.
5. Probamos chunks de 32 contra 128 con nuestro modelo (20 preguntas): con 128, Recall@5 0.75 contra 0.50
   y MRR@10 0.459 contra 0.316. Con la misma cantidad de texto leído, empataron (0.85).

## Reglas

1. El documento se divide en secciones por títulos; el título es el primer texto de su sección.
2. Cada sección se divide en párrafos, elementos de lista y filas de tabla. Las líneas de imagen
   y los separadores de tabla (`|---|`) se descartan.
3. Párrafos y listas se dividen en oraciones con `pysbd` (maneja abreviaturas, decimales, etc.).
4. Una oración que sola no cabe se parte en `;` `:` `,`, y si aún no cabe, entre palabras.
5. Las oraciones se empaquetan en orden dentro de la sección mientras quepan; la que no cabe completa
   pasa entera al siguiente chunk.
6. (Solo 508) El siguiente chunk de la misma sección repite las últimas oraciones completas del anterior,
   hasta 50 tokens; si la última oración pasa de 50, no hay traslape en ese corte.
7. Un chunk de menos de la mitad del límite se une con el siguiente si el siguiente también es corto
   y juntos caben. Puede encadenarse. Es el único paso que junta secciones distintas.

## Costos conocidos (sirven para la Parte 6)

- Quedan chunks cortos al final de algunas secciones (~11 % en un paper de 15 páginas con 128).
- Las tablas largas se reparten en varios chunks y del segundo en adelante no llevan el encabezado.
- Nuestro modelo se entrenó con frases de 32 tokens: con chunks de hasta 126 trabaja fuera de lo que vio.
- En 128, E5 y gte quedan limitados a 126 tokens aunque aceptan 512 (por eso existe el benchmark de 508).
- En 508, "corto" es < 254 tokens, así que se juntan más secciones distintas en un chunk.

---

## Nota: el chunking "128" en realidad es de 126 tokens

En el código, la API y la tabla `chunks_128` se llama "128" por la ventana de
SimCSE (128 tokens), pero el límite real de cada chunk es **126 tokens de
contenido** (128 − `[CLS]`/`[SEP]`). No se renombró nada para no romper la API
ni la base. La interfaz lo muestra como "126 tokens" y hay comentarios en
`app/chunking.py` y en la interfaz. En el reporte y en el benchmark se llama
**126**.

---

# Benchmark general (Partes 4 y 5)

Todo está en `benchmarks/`:

| Archivo | Qué es |
|---|---|
| `benchmarks/benchmark.py` | Script que corre todo el benchmark |
| `benchmarks/preguntas.json` | Las 24 preguntas |
| `benchmarks/resultados/` | Salidas: reportes `.md` y resultados `.csv` |

## Qué se compara (filas de la tabla)

| Chunking | Modelo | Configuración |
|---|---|---|
| 126 | SimCSE (nuestro, U2T02) | correcta |
| 126 | gte-large | correcta |
| 126 | multilingual-e5-base | correcta (`query: ` / `passage: `) |
| 126 | multilingual-e5-base | **incorrecta: sin prefijos** |
| 508 | gte-large | correcta |
| 508 | multilingual-e5-base | correcta (`query: ` / `passage: `) |
| 508 | multilingual-e5-base | **incorrecta: sin prefijos** |

SimCSE solo va en 126 porque su ventana es de 128 tokens.

## La configuración incorrecta de E5 (Parte 4)

E5 es **asimétrico**: se entrenó para que cada texto empiece con una etiqueta.
Las preguntas llevan `"query: "` y los textos donde se busca llevan
`"passage: "`. La ficha del modelo dice que, si no se ponen, el rendimiento
baja, porque así fue entrenado
([ficha de intfloat/multilingual-e5-base](https://huggingface.co/intfloat/multilingual-e5-base)).

- **Configuración correcta (la del sistema):** los chunks guardados son
  `passage: ` (son el texto donde se busca) y la pregunta del usuario es
  `query: ` (es lo que se busca).
- **Configuración incorrecta elegida: sin prefijos.** Los chunks y las
  preguntas entran al modelo tal cual. La tarea pide al menos una (sin prefijos
  o con los prefijos invertidos); el equipo escogió **sin prefijos**.

Detalles de implementación:

- Está en `app/vectorizer.py` (`E5_WRONG` y `embed_e5_wrong`).
- Son los mismos pesos de E5; solo cambia el texto que se le pasa.
- La interfaz, la API y el worker nunca la usan, y en la base no se guarda.
  Solo el benchmark la llama: carga E5 en su propio proceso, vuelve a embeber
  los chunks y las preguntas sin prefijo, y lo libera al terminar.

## Las preguntas (Parte 5)

24 preguntas en inglés, 12 por documento:

- `attention_is_all_you_need.pdf`: Vaswani et al., 2017.
- `content.pdf`: *Chayote (Sechium edule): a review of nutritional composition,
  bioactivities and potential applications*.

### Cómo se sacaron

No existe un set de preguntas etiquetado para estos dos papers, así que se
escribieron a mano. **Las propuso un asistente de IA (Claude, en Claude Code):
le pedimos cuáles eran las mejores preguntas para este benchmark.** El equipo
las revisó y las aceptó sin cambios.

El asistente siguió estas reglas, las que se usan para escribir los *topics*
de TREC:

1. **Se escribieron antes de ver resultados.** El asistente leyó un esquema de
   los papers (los títulos de sección y el inicio de cada chunk), pero no corrió
   ninguna búsqueda con ningún modelo. Así ninguna pregunta está hecha a la
   medida de un modelo.
2. **No copian frases del texto.** Usan palabras propias: "avoid looking at
   future words" en vez de "masking". Si se copia el texto, la búsqueda es fácil
   para cualquier modelo y el benchmark ya no distingue entre ellos.
3. **Mezclan tipos.** Hay preguntas cortas, tipo palabra clave, y largas, en
   lenguaje natural, porque la Parte 6 pide comparar por tipo de pregunta.
4. **Todas tienen respuesta en el corpus.**
5. **Solo inglés.** El corpus está en inglés y la interfaz busca en inglés.

| # | Documento | Tipo | Pregunta |
|---|---|---|---|
| 1 | Attention | corta | positional encoding |
| 2 | Attention | larga | Why did the authors replace recurrent layers with self-attention? |
| 3 | Attention | larga | How many layers do the encoder and the decoder have? |
| 4 | Attention | corta | number of attention heads |
| 5 | Attention | larga | Why are the dot products divided by the square root of the key dimension? |
| 6 | Attention | corta | BLEU score English to German |
| 7 | Attention | larga | How long did training the big model take and on what hardware? |
| 8 | Attention | corta | label smoothing |
| 9 | Attention | larga | What optimizer and learning rate schedule were used? |
| 10 | Attention | larga | How does the decoder avoid looking at future words? |
| 11 | Attention | larga | Computational cost of self-attention compared to recurrent and convolutional layers |
| 12 | Attention | larga | Does the model work on tasks other than translation? |
| 13 | Chayote | larga | Where does chayote come from originally? |
| 14 | Chayote | corta | chayote vitamin C |
| 15 | Chayote | larga | Is chayote good for people with diabetes? |
| 16 | Chayote | larga | How does cooking change the phenolic compounds and carotenoids? |
| 17 | Chayote | corta | ideal growing temperature |
| 18 | Chayote | larga | How does the starch in chayote tubers compare to potato? |
| 19 | Chayote | larga | Can chayote help lower blood pressure or protect the heart? |
| 20 | Chayote | corta | antibacterial extracts |
| 21 | Chayote | corta | fatty acids in chayote |
| 22 | Chayote | larga | Which flavonoids are found in the leaves and roots? |
| 23 | Chayote | corta | chayote in skincare and cosmetics |
| 24 | Chayote | larga | Does chayote protect the liver? |

## Métricas: Recall@5, R_cap@5 y Hit@5

Las tres métricas que se consideraron primero, con un ejemplo. Una pregunta tiene 2
chunks relevantes (A y B) y el sistema regresa `[x, A, y, z, B]`:

- **Recall@5**: es el recall de estadística, TP / (TP + FN). De todos los
  chunks relevantes, ¿cuántos salieron en el top-5? Ejemplo: 2/2 = **1.0**. No
  le importa la posición.
- **MRR@5**: 1 / posición del primer chunk relevante. Ejemplo: **0.5**.
- **nDCG@5**: cada relevante suma 1/log₂(posición+1), dividido entre el puntaje
  del orden ideal. Ejemplo: **0.62**. Es la métrica estándar de BEIR
  ([Thakur et al., 2021](https://arxiv.org/abs/2104.08663)).

**Se eligió la familia de Recall@5**, sin MRR ni nDCG. Por qué:

- El agente de la Parte 7 lee completos los 5 resultados de cada búsqueda
  (`K = 5` en `app/agent.py`). Lo que importa es si la evidencia llega al
  agente, no en qué lugar del top-5 queda.
- k = 5 porque es lo que de verdad lee el agente.

**Las tres variantes que se reportan.** Por pregunta, con *rel* = chunks
relevantes del pool y *hits* = cuántos de esos salieron en el top-5. Ejemplo:
una pregunta con 8 chunks relevantes, de los cuales 4 salen en el top-5.

| Métrica | Fórmula | Ejemplo | Para qué sirve |
|---|---|---|---|
| **Recall@5** (estándar) | hits / \|rel\| | 4/8 = 0.5 | El recall de estadística. Si hay más de 5 relevantes, ni un sistema perfecto llega a 1 (aquí el máximo es 5/8) |
| **R_cap@5** (acotado) | hits / min(\|rel\|, 5) | 4/5 = 0.8 | Quita ese techo: 1.0 = el top-5 tiene todo lo relevante que cabía |
| **Hit@5** | 1 si hits > 0, si no 0 | 1 | ¿Le llegó al agente al menos un chunk útil? ("acertó o no") |

- R_cap@5 y Hit@5 son las funciones `recall_cap` y `top_k_accuracy`
  (`Accuracy@k`) de BEIR
  ([código de BEIR, `custom_metrics.py`](https://github.com/beir-cellar/beir/blob/6d811867c38b01f1afc9b5a81b1dd609eb4f897c/beir/retrieval/custom_metrics.py)).
- Si la pregunta tiene un solo chunk relevante, las tres valen lo mismo.

**Cómo se promedian:**

- Se promedian sobre las preguntas. Las que no tienen ningún chunk relevante en
  el pool quedan fuera del promedio (las fórmulas no están definidas) y el
  reporte las lista.
- Además del total, cada métrica se da para las preguntas **cortas** y las
  **largas**, para la Parte 6.

## Protocolo de juicio (Parte 5)

### 1. Pooling (método de TREC)

No se juzgan todos los chunks. Por cada pregunta se juntan los top-5 de todas
las configuraciones de ese chunking, se quitan los repetidos, y solo esos pares
pregunta–chunk se juzgan. Los chunks que nadie juzgó cuentan como no
relevantes. Es el método estándar para armar colecciones de prueba; Zobel
(1998) encontró que su sesgo no afecta de forma importante la comparación entre
sistemas ([Zobel, SIGIR 1998](https://www.cs.cornell.edu/courses/cs574/2002fa/assignments.org/zobel-sigir98.pdf)).

- Los conjuntos 126 y 508 tienen chunks distintos, así que tienen **pools
  separados**: 4 configuraciones en 126 y 3 en 508.
- La profundidad del pool es 5, igual que la de la métrica: Recall@5 solo
  necesita saber de los chunks que entran en algún top-5.

### 2. Jueces: dos LLMs

| Juez | Modelo (OpenRouter) | Ajustes |
|---|---|---|
| 1 | `anthropic/claude-haiku-5.5` | razonamiento por defecto; **sin temperatura** (este modelo no acepta el parámetro `temperature` en OpenRouter: no aparece en sus `supported_parameters`) |
| 2 | `google/gemini-3.8-flash` | temperatura 0; razonamiento por defecto |

- Son los Haiku y Gemini Flash más recientes de la lista de modelos de
  OpenRouter (revisada el 2026-11-30).
- Son de **familias distintas** (Anthropic y Google), para que funcionen como
  dos jueces independientes. Tampoco son el modelo del agente
  (`qwen/qwen3.7-flash`).
- Cada juez ve la pregunta y el texto del chunk. No sabe qué modelo de
  embeddings lo encontró ni en qué posición quedó.
- Una prueba con un par de ejemplo ("label smoothing") costó unos $0.0001 con
  Haiku y $0.0008 con Gemini.
- **El prompt no es 100 % idéntico al original:** el YAML de UMBRELA termina
  tres de las líneas de la escala (0, 1 y 2) con un espacio, y en nuestra copia
  se perdió ese espacio final. El texto es el mismo. Todos los jueces,
  incluido el tercero, usan la misma copia.
- **Límite de ritmo:** OpenRouter limita a las cuentas nuevas a **20
  solicitudes por minuto** en `gemini-3.8-flash` (error 429
  `new-account-rpm`). En la primera corrida fallaron 309 juicios de Gemini por
  eso. El script ahora manda a Gemini como máximo 18 por minuto y, si recibe
  un 429, espera 15 s y reintenta. Haiku no tiene ese límite.

### 3. El prompt: UMBRELA

Se usa **el texto original** del prompt de UMBRELA, el juez LLM de código abierto que
se usó en TREC 2024 RAG. Reproduce el prompt de Bing de Thomas et al.

- Fuente: archivo `qrel_zeroshot_bing.yaml` del repositorio
  [castorini/umbrela](https://github.com/castorini/umbrela/blob/01cc3abfb11fdce82613cf4d58254bb52095c04e/src/umbrela/prompts/prompt_templates/qrel_zeroshot_bing.yaml),
  commit `01cc3ab`, licencia Apache-2.0. Está copiado en `PROMPT_UMBRELA`,
  dentro de `benchmarks/benchmark.py`.
- Pide una calificación de 0 a 3 con la escala de TREC Deep Learning:

| Grado | Significado (escala TREC DL) |
|---|---|
| 0 | Irrelevante: no tiene nada que ver con la pregunta |
| 1 | Relacionado: parece relacionado pero no la responde |
| 2 | Muy relevante: tiene parte de la respuesta, quizá poco clara o mezclada con otra información |
| 3 | Perfectamente relevante: está dedicado a la pregunta y contiene la respuesta exacta |

- **Paso a binario: 2 y 3 son relevante (1); 0 y 1 son no relevante (0).**
  - Es la regla de TREC DL 2019 para pasajes: *"only Highly and Perfectly
    Relevant were considered to be relevant for binary measures"*
    ([Craswell et al., 2020](https://arxiv.org/abs/2003.07820)).
  - UMBRELA usa la misma, siguiendo a Faggioli et al. (2023).
  - Coincide con el criterio del equipo: el chunk contiene la respuesta o parte
    de ella.
- Se lee la línea `##final score: N`. Si un juez no responde con ese formato,
  se reintenta hasta 3 veces.

### 4. Acuerdo y desacuerdos

- **Tamaño del pool (corrida de prueba de la búsqueda):** 262 pares en 126 y
  187 en 508, en total 449 pares, o sea 898 llamadas a los jueces.
- Se calcula el **kappa de Cohen** entre los dos jueces, en binario y en la
  escala 0–3. Mide qué tanto coinciden, descontando lo que coincidirían al azar.
- Interpretación usual en recuperación de información: > 0.8 bueno, 0.67–0.8
  aceptable, < 0.67 dudoso
  ([curso TTDS, Univ. de Edimburgo](https://opencourse.inf.ed.ac.uk/sites/default/files/2024-10/ttds24_10evaluation2.pdf);
  [Manning, Raghavan y Schütze, *Introduction to Information Retrieval*, §8.5.1](https://nlp.stanford.edu/IR-book/html/htmledition/assessing-relevance-1.html)).
  - Como referencia: UMBRELA (con GPT-4o) tuvo contra los jueces humanos de
    TREC un κ binario de 0.42 a 0.50 según el año
    ([Upadhyay et al., 2024, tabla 2](https://arxiv.org/abs/2406.06519)).
    Incluso en TREC el acuerdo entre juez LLM y humanos es moderado.
  - Aun así, el orden de los sistemas casi no cambió (τ de Kendall de 0.87 a
    0.94).
- **Desacuerdos: los decide un tercer juez LLM, por mayoría de 3.** El equipo
  decidió no tener juez humano para que el benchmark salga completo sin
  intervención manual. Es la regla de TripJudge y JudgeBlender (ver "Cómo
  resuelven los desacuerdos los papers oficiales").
  - **Qué hace el tercer juez:** recibe lo mismo que los otros dos (el prompt
    de UMBRELA con la pregunta y el texto del chunk) y da su propia calificación
    de 0 a 3. **No ve lo que dijeron Haiku y Gemini**: si lo viera, tendería a
    irse con uno de ellos y dejaría de ser un voto independiente. Su
    calificación se pasa a binario igual que las otras (2 o 3 = relevante).
  - **Qué influencia tiene:** con 3 votos binarios nunca hay empate. En un
    desacuerdo hay un "sí" y un "no", así que el voto del tercero es la
    mayoría (2 contra 1). Donde Haiku y Gemini ya coinciden, el tercero no
    puede cambiar nada, por eso **solo se le mandan los desacuerdos** (28 pares
    en vez de 449). El resultado es idéntico al voto de 3 jueces sobre todos
    los pares.
  - **Ejemplo** (pregunta #20, 126): el chunk 67 tiene Haiku 2 (sí) y Gemini 1
    (no). Si el tercero da 2 o 3, queda relevante 2–1; si da 0 o 1, queda no
    relevante 1–2.
  - **Modelo:** pendiente de elegir. Tiene que ser de otra familia (ni
    Anthropic ni Google) y distinto del agente (Qwen). Se configura en
    `MODELO`, dentro de `benchmarks/tercer_juez.py`.
  - Corre en su propio script, `benchmarks/tercer_juez.py`, que lee
    `top5.csv` y `juicios.csv`. No vuelve a buscar ni a llamar a Haiku y
    Gemini, así que no se gastan tokens de más. Sus votos quedan en la columna
    `tercero` de `juicios.csv`.
- **Historia:** la primera versión resolvía los desacuerdos con el promedio de
  las dos calificaciones (relevante si era 2 o más). Esa regla no venía de
  ningún paper, y como los 28 desacuerdos fueron "Haiku 2 / Gemini 1", en la
  práctica dejaba que Gemini decidiera solo. Por eso se reemplazó.
- La columna `humano` de `juicios.csv` sigue disponible: si alguien escribe 0 o
  1, esa etiqueta gana sobre todo lo demás. La columna `resuelto_por` dice si
  cada etiqueta salió de acuerdo, del tercer juez o de una persona.
- Solo queda un par pendiente si un juez falló 3 veces seguidas.
- **En el reporte hay que declarar:** que los jueces fueron LLMs, cuántos
  pares vio cada uno (Haiku y Gemini todos los del pool; el tercero solo los
  desacuerdos), cuántos desacuerdos hubo y que se resolvieron por mayoría de
  3. Todo sale en `resultados/reporte.md`.

## ¿Quién decidió qué chunks son relevantes? (y los dos "5")

### Hay dos "5" distintos

1. **El 5 de Recall@5 / Hit@5 (k = 5) sí fue una decisión.** Es cuántos
   resultados regresa cada búsqueda y cuántos se evalúan.
   - Se eligió porque el agente de la Parte 7 lee 5 resultados por búsqueda
     (`K = 5` en `app/agent.py`).
   - Lo propuso el asistente y el equipo lo aprobó.
2. **"Como máximo 5 chunks relevantes por pregunta" NO es una regla. Salió
   así.** Nadie fijó cuántos chunks relevantes tiene cada pregunta. Fue lo que
   resultó de los juicios: en 126 el máximo fue 5 (pregunta #15) y en 508 fue
   4. Podría haber salido más, porque el pool de una pregunta llega a tener
   hasta 20 chunks candidatos (4 configuraciones × 5). Por eso Recall@5 y
   R_cap@5 salieron iguales: R_cap@5 solo cambia cuando hay más de 5
   relevantes.

### Cómo se decidió, paso a paso, qué chunk es relevante

1. **Candidatos (pooling).** Por cada pregunta y cada chunking se juntaron los
   top-5 de todas las configuraciones, sin repetidos. Solo esos chunks se
   juzgaron: entre 5 y 15 por pregunta en 126 (262 en total) y entre 6 y 11
   en 508 (187 en total). **Un chunk que ninguna configuración puso en su
   top-5 nunca se juzgó y cuenta como no relevante** (supuesto estándar de
   TREC).
2. **Calificación.** Para cada par pregunta–chunk, **los dos modelos jueces**
   (`claude-haiku-5.5` y `gemini-3.8-flash`) dieron por separado una
   calificación de 0 a 3 con el prompt de UMBRELA. Cada uno vio solo la
   pregunta y el texto del chunk.
3. **Binario.** Cada calificación se convirtió con la regla de TREC DL: 2 o 3
   → relevante, 0 o 1 → no relevante.
4. **Etiqueta final.**
   - **421 pares:** los dos jueces coincidieron y esa es la etiqueta.
   - **28 pares:** no coincidieron. Los decide el tercer juez por mayoría de 3.
     En la primera corrida se usó el promedio de las dos calificaciones; los 28
     fueron "Haiku 2 / Gemini 1" y todos quedaron como no relevantes. Las
     tablas de esta sección son de esa corrida.
   - **0 pares** los decidió una persona.

### Quién decidió qué

| Qué | Quién |
|---|---|
| Qué chunk es relevante para cada pregunta | **Los dos modelos jueces.** Ni el asistente ni el equipo etiquetaron ningún chunk a mano |
| Qué chunks se juzgaron (el pool) | Las 7 configuraciones del benchmark, con sus top-5 |
| El protocolo: pooling, prompt UMBRELA, regla 2–3 = relevante, k = 5 (y la primera regla de desacuerdos, el promedio, ya reemplazada) | Lo propuso el asistente (Claude), con base en TREC, UMBRELA y BEIR (fuentes en este documento). El equipo lo aprobó |
| Qué modelos son los jueces | El equipo |
| Tercer juez por mayoría de 3 para los desacuerdos | Lo propuso el asistente con base en TripJudge y JudgeBlender; lo eligió el equipo |
| Que los desacuerdos no los resuelva una persona | El equipo |

### Resultado: cuántos chunks relevantes tiene cada pregunta

Corrida del 2026-11-30, `benchmarks/resultados/juicios.csv`.

| # | Pool 126 | Relevantes 126 | Pool 508 | Relevantes 508 |
|---|---|---|---|---|
| 1 | 11 | 2 | 8 | 1 |
| 2 | 11 | 3 | 8 | 4 |
| 3 | 5 | 2 | 7 | 1 |
| 4 | 11 | 2 | 8 | 1 |
| 5 | 11 | 1 | 8 | 2 |
| 6 | 7 | 2 | 7 | 3 |
| 7 | 7 | 2 | 7 | 3 |
| 8 | 13 | 1 | 8 | 1 |
| 9 | 10 | 1 | 6 | 1 |
| 10 | 13 | 4 | 10 | 2 |
| 11 | 9 | 3 | 7 | 2 |
| 12 | 15 | 1 | 7 | 3 |
| 13 | 13 | 1 | 9 | 1 |
| 14 | 13 | 3 | 8 | 3 |
| 15 | 11 | 5 | 8 | 3 |
| 16 | 11 | 2 | 7 | 2 |
| 17 | 11 | 0 | 10 | 0 |
| 18 | 7 | 3 | 7 | 3 |
| 19 | 11 | 3 | 7 | 3 |
| 20 | 12 | 3 | 8 | 2 |
| 21 | 13 | 2 | 11 | 1 |
| 22 | 10 | 2 | 7 | 2 |
| 23 | 14 | 1 | 6 | 2 |
| 24 | 13 | 4 | 8 | 3 |
| **Total** | **262** | **53** | **187** | **49** |

### Cada juez marcó una cantidad distinta de relevantes

Los jueces **no escogen "N chunks relevantes"**. Califican cada chunk por
separado, sin cuota. Por eso, para la misma pregunta, cada uno puede terminar
con una cantidad distinta de relevantes, y pasó en **21 de los 48 casos**
(24 preguntas × 2 chunkings). Ejemplos:

| Chunking | Pregunta | Pool | Relevantes según Haiku | Según Gemini | Final |
|---|---|---|---|---|---|
| 126 | #20 antibacterial extracts | 12 | 6 | 3 | 3 |
| 126 | #15 diabetes | 11 | 6 | 5 | 5 |
| 126 | #23 skincare | 14 | 4 | 1 | 1 |
| 508 | #11 computational cost | 7 | 4 | 2 | 2 |
| 126 / 508 | #17 growing temperature | 11 / 10 | 1 | 0 | 0 |

- **Haiku es más generoso:** en los 21 casos marcó más relevantes que Gemini,
  nunca menos.
- **En la práctica, la etiqueta final es la de Gemini.** Todos los desacuerdos
  fueron "Haiku 2 / Gemini 1", y la regla del promedio (1.5) siempre los manda
  a no relevante. La regla del promedio equivale aquí a "relevante solo si los
  dos jueces dicen que sí".
- Si los desacuerdos hubieran contado como relevantes, las preguntas #15 y #20
  en 126 tendrían 6 relevantes, y R_cap@5 ya no saldría igual a Recall@5.

**Limitaciones de este método (hay que declararlas):**

- **La pregunta #17 quedó sin relevantes por un error de juicio.** El chunk
  dice *"The most suitable average temperature is 13–21 °C"*, que es la
  respuesta exacta. Haiku le dio 2 y Gemini 1, y el promedio (1.5) lo dejó
  como no relevante.
- **Los relevantes solo pueden salir del pool.** Si existe un chunk relevante
  que ninguna configuración encontró, no cuenta. Así, Recall@5 mide qué
  fracción de lo encontrado por *alguna* configuración encontró *esta*.
- **Ninguna etiqueta la revisó una persona.**

## Cómo resuelven los desacuerdos los papers oficiales

Se revisó cómo combinan juicios de varios jueces TREC y otros trabajos
publicados. Todo se verificó leyendo el paper (PDF o HTML).

| Fuente | Jueces por par | Cómo resuelven los desacuerdos |
|---|---|---|
| **TREC-8 QA** — Voorhees y Tice, *The TREC-8 Question Answering Track*, LREC 2000 ([PDF](https://aclanthology.org/L00-1018.pdf)) | 3 humanos | Juicios oficiales **por adjudicación**: los 3 juicios se combinan en uno solo. También construyen juicios por **mayoría**, **unión** (correcto si alguno dice que sí) e **intersección** (correcto si los 3 dicen que sí), y comparan los rankings |
| **TREC 2012 Crowdsourcing** — Smucker, Kazai y Lease, *Overview of the TREC 2012 Crowdsourcing Track* ([PDF](https://trec.nist.gov/pubs/trec21/papers/CROWD12.overview.pdf)) | Voto de muchas corridas + juez de NIST | Cuando la **mayoría** difería del juicio de NIST, **una persona adjudicaba** (459 documentos, revisados por el grupo de Smucker en Waterloo) |
| **TripJudge** — Althammer, Hofstätter, Verberne y Hanbury, CIKM 2022 ([arXiv:2208.06936](https://arxiv.org/abs/2208.06936)) | ~3 humanos (promedio 2.92) | **Acuerdo total → mayoría → si no hay mayoría, el grado más bajo.** Reportan kappa de Cohen: 0.63 en binario |
| **JudgeBlender** — Rahmani, Yilmaz, Craswell y Mitra, 2024 ([arXiv:2412.13268](https://arxiv.org/abs/2412.13268)) | **3 LLMs** (Mistral-7B, Gemma-7B, Llama-3-8B) | **Voto por mayoría** (con reglas de desempate) o **promedio** de calificaciones. Concluyen que no hay un único método mejor en todos los casos |

**Lo que dicen sobre la estabilidad de los resultados:**

- **Voorhees y Tice, TREC-8:** los rankings de sistemas con juicios de un solo
  juez son *"equivalent to the expensive adjudicated qrels"*, o sea,
  equivalentes a los adjudicados, que son los caros.
- **Voorhees (2000)**, *Variations in relevance judgments and the measurement
  of retrieval effectiveness*, Information Processing & Management 36(5): la
  comparación entre sistemas es estable aunque los jueces difieran bastante
  ([NIST](https://www.nist.gov/node/710491)).
- **Smucker et al., TREC 2012:** el voto por mayoría resultó *"quite
  conservative"*. La mayoría de los desacuerdos fueron documentos relevantes
  que la mayoría marcó como no relevantes. Es el mismo sesgo que tuvo nuestra
  regla del promedio.

**Conclusión: hay dos formas respaldadas de resolver desacuerdos.**

1. **Adjudicación humana** (TREC-8 QA, TREC 2012): una persona revisa solo los
   pares en desacuerdo y decide. Para nosotros serían los 28 pares.
2. **Número impar de jueces y voto por mayoría** (TREC-8 en su versión por
   mayoría, TripJudge, JudgeBlender con 3 LLMs). Con 3 jueces y etiquetas
   binarias no puede haber empate.
   - Si los dos primeros coinciden, el tercero no cambia el resultado. Por eso
     basta con que el tercer juez califique solo los pares en desacuerdo: da
     exactamente lo mismo que el voto de 3 sobre todos los pares.

**Análisis de sensibilidad (como en TREC-8 con unión e intersección):** se
recalculó la tabla con la regla estricta (la actual, que equivale a la
intersección) y con la laxa (la unión: relevante si cualquiera de los dos
jueces dice 2 o 3). **El orden de las filas fue el mismo con las dos reglas.**

**La regla del promedio que se usó primero no viene de ninguna de estas
fuentes.** Fue una decisión nuestra. **El equipo la reemplazó por la opción 2:
tercer juez y mayoría de 3** (`benchmarks/tercer_juez.py`).

## ¿Se vale usar LLMs como jueces? (fuentes)

La tarea pide declarar el protocolo ("who judged, how many chunks each judge
saw, and how disagreements were resolved"). No prohíbe usar LLMs, pero tampoco
lo menciona; **conviene confirmarlo con el profesor.** En investigación es un
tema activo, con evidencia a favor y críticas:

**A favor**

- **Thomas, Spielman, Craswell y Mitra.** *Large language models can accurately
  predict searcher preferences.* SIGIR 2024.
  [arXiv:2309.10621](https://arxiv.org/abs/2309.10621)
  - Con un buen prompt, un LLM etiqueta relevancia con una precisión comparable
    a la de jueces humanos, a una fracción del costo.
  - Es el origen del prompt que usa UMBRELA.
- **Upadhyay, Pradeep, Thakur, Craswell y Lin.** *UMBRELA: UMbrela is the
  (Open-Source Reproduction of the) Bing RELevance Assessor.* 2024.
  [arXiv:2406.06519](https://arxiv.org/abs/2406.06519)
  - Reproducción abierta del juez de Bing. Usó GPT-4o con temperatura 0.
  - Con el TREC DL de 2019 a 2023: κ binario de 0.42–0.50 contra humanos, pero
    el orden de los sistemas casi igual (τ 0.87–0.94).
- **Upadhyay, Pradeep, Thakur, Campos, Craswell, Soboroff, Dang y Lin.** *A
  Large-Scale Study of Relevance Assessments with Large Language Models: An
  Initial Look.* 2024. [arXiv:2411.08275](https://arxiv.org/abs/2411.08275)
  - En TREC 2024 RAG (77 corridas de 19 equipos), el orden de los sistemas con
    juicios de UMBRELA se correlaciona mucho con el de los juicios manuales de
    NIST.
  - Los humanos fueron más estrictos que UMBRELA.

**Críticas**

- **Faggioli, Dietz, Clarke, Demartini, Hagen, Hauff, Kando, Kanoulas,
  Potthast, Stein y Wachsmuth.** *Perspectives on Large Language Models for
  Relevance Judgment.* 2023. [arXiv:2304.09161](https://arxiv.org/abs/2304.09161)
  - Discute ventajas y riesgos. Advierte de la circularidad: LLMs evaluando
    sistemas hechos con LLMs.
- **Soboroff.** *Don't Use LLMs to Make Relevance Judgments.* Information
  Retrieval Research, 2025. [arXiv:2409.15133](https://arxiv.org/abs/2409.15133)
  - Si el LLM escribe la verdad de referencia, ese LLM se vuelve el techo de la
    evaluación.
- **Clarke y Dietz.** *LLM-based relevance assessment still can't replace human
  relevance assessment.* 2024. [arXiv:2412.17156](https://arxiv.org/abs/2412.17156)
  - Critica que los juicios de UMBRELA puedan reemplazar del todo a los
    humanos: hay sistemas hechos a propósito que inflan las métricas
    automáticas, y circularidad cuando los sistemas usan el mismo LLM para
    reordenar resultados.

**Por qué en nuestro caso es razonable**

- Lo que se evalúa son **modelos de embeddings, no LLMs**, y ningún sistema
  evaluado usa a los jueces para reordenar. Así que la circularidad que señalan
  Faggioli et al. y Clarke y Dietz casi no aplica.
- Se usan dos jueces de familias distintas y se mide su acuerdo, en vez de
  confiar en un solo LLM.
- **Limitación a declarar:** no hubo validación humana. Thomas et al.
  recomiendan validar el juez LLM contra un conjunto de etiquetas humanas de
  referencia.

## Cómo correrlo

Con el stack levantado y la key de OpenRouter en `.env`:

```bash
docker compose run --rm --build -v "$PWD/benchmarks:/app/benchmarks" api \
    python -m benchmarks.benchmark
```

- Corre en un contenedor temporal de la imagen de la API, que tiene la base, la
  key y acceso a la API por la red del compose. `--build` hace que la imagen
  tenga el código actual de `app/`.
- **Las 5 configuraciones correctas usan la API tal como está** (`GET /search`
  con `k=5`):
  - El benchmark no carga esos modelos: usa los que la API ya tiene en RAM.
  - Mide exactamente lo que recibe un usuario: la misma búsqueda exacta de
    pgvector y solo documentos activos.
- **E5 sin prefijos va aparte**, porque no está en la base ni en la API:
  - El benchmark carga solo E5 en su propio proceso, embebe los chunks de los
    documentos activos y las preguntas sin prefijo, y busca con similitud
    coseno exacta, igual que `/search`.
  - Al terminar libera el modelo.
- **RAM:** se probó con la API, el worker y el OCR encendidos. La memoria
  disponible del equipo nunca bajó de ~2.5 GB, así que no hace falta detener
  nada. La búsqueda de las 7 filas tardó ~2.5 minutos en CPU.
- Los juicios se guardan en `juicios.csv`: si se vuelve a correr, solo se
  juzgan los pares nuevos y no se paga dos veces.

### Después: el tercer juez

```bash
docker compose run --rm -v "$PWD/benchmarks:/app/benchmarks" api \
    python -m benchmarks.tercer_juez
```

- Manda solo los desacuerdos al tercer juez y recalcula la tabla y el reporte.
- Si se vuelve a correr, solo pregunta por los pares que todavía no tienen
  voto.
- Primero hay que poner el modelo en `MODELO`. Mientras diga `PENDIENTE`, el
  script no hace nada.
- **Ya se corrió el 2026-11-30** con `openai/gpt-5.6-luna` (resultados abajo).

## Resultados finales (2026-11-30, mayoría de 3)

Jueces: Haiku y Gemini sobre los 449 pares; `openai/gpt-5.6-luna` como tercer
juez sobre los 28 desacuerdos. Fuente: `benchmarks/resultados/reporte.md`.

| Chunking | Modelo | Configuración | **Recall@5** | R_cap@5 | Hit@5 |
|---|---|---|---|---|---|
| 126 | SimCSE (nuestro) | correcta | **0.416** | 0.416 | 0.667 |
| 126 | gte-large | correcta | **0.815** | 0.815 | 0.917 |
| 126 | E5 | correcta | **0.903** | 0.903 | 1.000 |
| 126 | E5 | sin prefijos | **0.874** | 0.874 | 1.000 |
| 508 | gte-large | correcta | **0.851** | 0.851 | 0.958 |
| 508 | E5 | correcta | **0.965** | 0.965 | 1.000 |
| 508 | E5 | sin prefijos | **0.936** | 0.936 | 1.000 |

- **Tercer juez:** en los 28 desacuerdos votó igual que Haiku 16 veces e igual
  que Gemini 12. Quedaron 16 relevantes y 12 no relevantes.
- **Ahora entran las 24 preguntas.** La #17 ya tiene un chunk relevante (el de
  "13–21 °C", al que el tercero le dio 3). Antes quedaba fuera.
- **El orden de las filas es el mismo que con la regla del promedio.** Solo se
  movieron los valores.
- **E5 sin prefijos ahora cuesta más en 508:** −0.029 (antes −0.011), sobre
  todo en preguntas cortas (0.944 → 0.889). En 126 cuesta −0.029.
- **Votos discutibles del tercer juez (para revisar o declarar):**
  - Marcó como relevantes entradas de la **bibliografía**: en la #20 los chunks
    184 y 185 (títulos de papers sobre extractos antibacterianos) y en la #23
    el chunk 199 (referencia a una patente de cosmética con chayote).
  - En cambio, marcó como no relevante el chunk 67 de la #20 ("Chayote has
    been reported to present antibacterial…"), que es texto del paper.
  - Una persona podría corregir esos casos en la columna `humano`.

## Salidas (`benchmarks/resultados/`)

| Archivo | Contenido |
|---|---|
| `top5.csv` | Top-5 de cada configuración y pregunta, con su score |
| `juicios.csv` | Cada par del pool: calificaciones 0–3 de cada juez, binario, columna `humano` y etiqueta `final` |
| `metricas_por_pregunta.csv` | Recall@5, R_cap@5 y Hit@5 por configuración y pregunta (para la Parte 6) |
| `tabla.csv` | La tabla del benchmark: una fila por configuración, con las 3 métricas en total, cortas y largas |
| `reporte.md` | Acuerdo entre jueces (κ), desacuerdos pendientes y la tabla |

---

# Mediciones de la Parte 6

Medido el 2026-11-30 sobre el sistema tal como estaba, sin cambiar nada:
PostgreSQL 16.16 y pgvector 0.8.7. Embeddings en CPU (el contenedor no ve GPU).

## El corpus actual

**En el registro hay 18 documentos, pero solo 2 tienen chunks y embeddings.**

| Documentos | Estado | Chunks |
|---|---|---|
| `attention_is_all_you_need.pdf`, `content.pdf` (chayote) | Indexados | 100 + 205 (126) y 32 + 50 (508) |
| 14 subidas de prueba del 29–30 de noviembre: `prueba.pdf` ×3, `prueba.txt` ×3, `U1T02.pdf`, `imagen_es.png` ×2, `mixto.pdf`, `escaneo_con_capa.pdf` ×2, `tabla_imagen.png`, `escaneo_malo_rotado.jpg` | "completed / Text extracted" | 0 |
| `danado.pdf`, `prueba.txt` | "failed" | 0 |

- Los 16 sin chunks se subieron **antes de que existiera el indexado**:
  probaban la subida, el OCR y docling. Solo se les extrajo el texto, así que
  **no aparecen en las búsquedas**, aunque la interfaz los marca como
  "completed".
- 8 de ellos están desactivados (`prueba.*` y `danado.pdf`).
- El benchmark y todas las mediciones de abajo son sobre los 2 documentos
  indexados.

## Cuántos vectores hay y cuánto pesa la tabla

| Tabla | Filas (chunks) | Vectores | Heap | TOAST | Índices | Total |
|---|---|---|---|---|---|---|
| `chunks_128` (126) | 305 | 915 (SimCSE 768 + gte 1024 + E5 768 por fila) | 184 kB | 3,712 kB | 56 kB | **4,072 kB** |
| `chunks_508` | 82 | 164 (gte 1024 + E5 768 por fila) | 128 kB | 696 kB | 32 kB | **936 kB** |
| **Store completo** | **387** | **1,079** | | | | **~5.0 MB** |
| `document_state` | 9 | — | | | | 32 kB |
| `document_log` | — | — | | | | 80 kB |

- **Tamaño medido de cada vector** (`pg_column_size`): 3,076 bytes para 768
  dimensiones y 4,100 bytes para 1024. Es `vector` = float32, 4 bytes por
  dimensión más un encabezado.
  - El comentario de `app/db.py` dice 4·n + 8 (3,080 y 4,104). La medición da
    4 bytes menos.
- **Por fila:** `chunks_128` guarda 10,252 bytes de vectores y en promedio 357
  bytes de texto. `chunks_508` guarda 7,176 bytes de vectores y 1,336 de texto.
  **Los vectores pesan mucho más que el texto.**
- **Casi todo el peso está en TOAST** (91 % de `chunks_128`). El tipo `vector`
  tiene almacenamiento `EXTERNAL` (`typstorage = 'e'`): como una fila con 3
  vectores no cabe en una página normal, los vectores se guardan aparte, sin
  comprimir.
- No hay índice vectorial. Los índices que hay son la llave primaria y
  `UNIQUE (file_id, position)`.

## Cuánto cuesta una consulta exacta

**Tiempo de la consulta SQL** (`EXPLAIN ANALYZE`, mediana de 30 corridas, k=5):

| Chunking + modelo | Filas recorridas | Con filtro de activos | Sin filtro | Buffers leídos |
|---|---|---|---|---|
| 126 + SimCSE | 305 | 1.94 ms | 1.87 ms | 1,854 |
| 126 + gte | 305 | 2.13 ms | 2.02 ms | 1,854 |
| 126 + E5 | 305 | 1.96 ms | 1.90 ms | 1,854 |
| 508 + gte | 82 | 0.62 ms | 0.56 ms | 555 |
| 508 + E5 | 82 | 0.56 ms | 0.52 ms | 513 |

**Tiempo completo de `GET /search`** (embeber la pregunta + consulta SQL +
HTTP), mediana de 10, ya con los modelos cargados:

| Chunking + modelo | Tiempo |
|---|---|
| 126 + SimCSE | 73 ms |
| 126 + E5 | 75 ms |
| 508 + E5 | 79 ms |
| 508 + gte | 192 ms |
| 126 + gte | 207 ms |

- **Embeber la pregunta cuesta mucho más que buscar.** La consulta SQL tarda
  0.5–2 ms; el resto (70–200 ms) es el modelo en CPU. gte-large es el más
  lento.
- Como vector de consulta se usó uno ya guardado en la base. En una búsqueda
  exacta el valor no cambia el costo: siempre se calcula la distancia contra
  todos los chunks.

## EXPLAIN: consulta normal contra la misma con filtro de activos

Plan de `chunks_128` + gte. Se usó una consulta preparada para que el plan
muestre `$1` en vez del vector de 1,024 números.

**Con el filtro (lo que hace `GET /search` normalmente):**

```text
 Limit  (actual time=3.318..3.320 rows=5 loops=1)
   Buffers: shared hit=1854
   ->  Sort  (actual time=3.317..3.319 rows=5 loops=1)
         Sort Key: ((c.emb_gte <=> $1))
         Sort Method: top-N heapsort  Memory: 29kB
         ->  Hash Left Join  (actual time=0.076..3.128 rows=305 loops=1)
               Hash Cond: (c.file_id = s.file_id)
               Filter: COALESCE(s.active, true)
               ->  Seq Scan on chunks_128 c  (actual time=0.008..0.073 rows=305 loops=1)
               ->  Hash  (actual time=0.014..0.015 rows=9 loops=1)
                     ->  Seq Scan on document_state s  (actual time=0.005..0.007 rows=9 loops=1)
 Planning Time: 0.303 ms
 Execution Time: 3.355 ms
```

**Sin el filtro (`solo_activos=False`):**

```text
 Limit  (actual time=3.607..3.609 rows=5 loops=1)
   Buffers: shared hit=1853
   ->  Sort  (actual time=3.606..3.607 rows=5 loops=1)
         Sort Key: ((c.emb_gte <=> $1))
         Sort Method: top-N heapsort  Memory: 29kB
         ->  Seq Scan on chunks_128 c  (actual time=0.038..3.392 rows=305 loops=1)
 Planning Time: 0.298 ms
 Execution Time: 3.632 ms
```

(Estos dos son corridas sueltas. Los tiempos de la tabla de arriba son
medianas.)

- **Los dos recorren todas las filas** (`Seq Scan`, 305) y ordenan por
  distancia con un top-N heapsort. Es una búsqueda exacta.
- **Con el filtro**, Postgres agrega un `Hash Left Join` con `document_state`
  (9 filas) y descarta los chunks de documentos desactivados.
- **Sin el filtro, Postgres quita el join por completo.** `document_state.file_id`
  es llave primaria y la consulta no usa ninguna de sus columnas, así que el
  join no puede cambiar el resultado.
- **El filtro cuesta casi nada:** +0.04 a +0.11 ms en las medianas, porque
  `document_state` es diminuta. Casi todo el tiempo se va en leer los vectores
  de TOAST y calcular la distancia.

## Costo de cada operación del ciclo de vida

Las operaciones de la base se midieron con `EXPLAIN ANALYZE` dentro de una
transacción con `ROLLBACK`: es el costo real y no cambió nada. Se comprobó
después que el documento seguía igual. Documento de prueba:
`attention_is_all_you_need.pdf` (100 + 32 chunks).

| Operación | Qué hace (`app/db.py`, `app/tasks.py`) | Costo medido |
|---|---|---|
| **Subir** | Encolar → el worker extrae el texto (docling/OCR) → chunking → embeber con los 3 modelos → guardar | Attention: **309 s** (extracción 97 s, chunking 1.4 s, embeddings 210 s, guardar 0.4 s). Chayote: **586 s** (187 s, 6.7 s, 391 s, 0.8 s). Sale de los tiempos de `document_log` |
| **Desactivar** | Un `INSERT … ON CONFLICT DO UPDATE` en `document_state` (`active = false`). No toca chunks ni embeddings | **0.04–0.11 ms** |
| **Reactivar** | La misma consulta con `active = true`. **No reprocesa nada** | **0.04–0.11 ms** |
| **Borrar** | 4 `DELETE` en una transacción (`chunks_128`, `chunks_508`, `document_state`, `document_log`) y borrar sus archivos del disco | **~3.9 ms** en la base: `chunks_128` 3.3 ms (seq scan, 100 filas), `chunks_508` 0.5 ms (índice `file_id, position`, 32 filas), `document_state` 0.02 ms y `document_log` 0.07 ms. Borrar los archivos no se midió |

- **Subir es, por mucho, lo más caro.** Embeber en CPU es la etapa más larga
  y crece con el número de chunks. El de Attention puede incluir la carga de
  los modelos, porque fue el primero que indexó el worker.
- **Desactivar y reactivar cuestan lo mismo y son instantáneos**: solo cambian
  una bandera.
- **Borrar** crece con el número de chunks del documento. `chunks_128` se
  recorre completa porque Postgres prefirió un seq scan para borrar 100 de 305
  filas.

## Cómo crece (para la discusión del reporte)

- La búsqueda es exacta: cada consulta recorre **todos** los chunks
  (`Seq Scan`), así que su costo crece en proporción al número de chunks del
  store. Con 2 documentos son ~2 ms; con muchos más documentos crecería en esa
  proporción.
- El tamaño también crece en proporción: ~10 kB de vectores por chunk de 126
  y ~7 kB por chunk de 508.
- Para corpus grandes, pgvector ofrece índices aproximados (HNSW e IVFFlat),
  que cambian búsqueda exacta por velocidad. Hoy no se usan porque el corpus es
  pequeño (decisión documentada en `app/db.py`).
