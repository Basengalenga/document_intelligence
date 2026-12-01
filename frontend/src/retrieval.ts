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

export const MODELS: Record<Modelo, { name: string; ours?: boolean }> = {
  simcse: { name: "SimCSE", ours: true },
  gte: { name: "gte-large" },
  e5: { name: "multilingual-e5-base" },
};

// One line per pair, true to our benchmark (benchmarks/resultados/tabla.csv):
// e5 had the best Recall@5 with both chunk sets and always found at least one
// relevant chunk (Hit@5 = 1); gte with 508 tokens did best on short questions;
// SimCSE scored lowest.
const DESCRIPTIONS: Record<string, string> = {
  "128:simcse": "Home-made, contrastive · the underdog",
  "128:gte": "The heavyweight · a steady all-rounder",
  "128:e5": "Multilingual · never came back empty-handed",
  "508:gte": "The heavyweight · sharp on short questions",
  "508:e5": "Multilingual · our best overall",
};
export const describe = (chunking: Chunking, modelo: Modelo) => DESCRIPTIONS[`${chunking}:${modelo}`] ?? "";

export const GROUPS: { chunking: Chunking; title: string; hint: string; modelos: Modelo[] }[] = [
  { chunking: "128", title: "126-token chunks", hint: "Short passages", modelos: ["simcse", "gte", "e5"] },
  { chunking: "508", title: "508-token chunks", hint: "Longer passages, more context", modelos: ["gte", "e5"] },
];

export const DEFAULT_RETRIEVAL: Retrieval = { chunking: "128", modelo: "gte" };

export const isValid = (r: Retrieval) => GROUPS.some((g) => g.chunking === r.chunking && g.modelos.includes(r.modelo));

export const retrievalLabel = (r: Retrieval) => `${MODELS[r.modelo].name} · ${CHUNK_LABEL[r.chunking]}`;
