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
