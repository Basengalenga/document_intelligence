import type { Chunking, Modelo } from "./api";

// The valid (chunking, model) pairs, same as COMBINACIONES in app/consultas.py.
// The "128" chunk set holds chunks of at most 126 content tokens (SimCSE's
// 128-token window minus [CLS]/[SEP]); the value stays "128" for the API and
// only the label says 126.
export interface Retrieval {
  chunking: Chunking;
  modelo: Modelo;
}

export const CHUNK_LABEL: Record<Chunking, string> = { "128": "126 tokens", "508": "508 tokens" };

export const MODELS: Record<Modelo, { name: string; desc: string; ours?: boolean }> = {
  simcse: { name: "SimCSE", desc: "Trained by us · 768 dims", ours: true },
  gte: { name: "gte-large", desc: "1024 dims" },
  e5: { name: "multilingual-e5-base", desc: "768 dims · multilingual" },
};

// Recall@5 of each pair in our benchmark (benchmarks/resultados/tabla.csv,
// 24 questions, correct configuration).
export const RECALL: Record<string, number> = {
  "128:simcse": 0.416,
  "128:gte": 0.815,
  "128:e5": 0.903,
  "508:gte": 0.851,
  "508:e5": 0.965,
};
export const recallOf = (chunking: Chunking, modelo: Modelo) => RECALL[`${chunking}:${modelo}`];

export const GROUPS: { chunking: Chunking; title: string; hint: string; modelos: Modelo[] }[] = [
  { chunking: "128", title: "126-token chunks", hint: "Short passages", modelos: ["simcse", "gte", "e5"] },
  { chunking: "508", title: "508-token chunks", hint: "Longer passages, more context", modelos: ["gte", "e5"] },
];

export const DEFAULT_RETRIEVAL: Retrieval = { chunking: "128", modelo: "gte" };

export const isValid = (r: Retrieval) => GROUPS.some((g) => g.chunking === r.chunking && g.modelos.includes(r.modelo));

export const retrievalLabel = (r: Retrieval) => `${MODELS[r.modelo].name} · ${CHUNK_LABEL[r.chunking]}`;
