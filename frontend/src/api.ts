// Thin client for the FastAPI backend. Everything goes through /api (nginx or
// the Vite dev server strip the prefix), so the backend needs no CORS.

export type Chunking = "128" | "508";
export type Modelo = "simcse" | "gte" | "e5";

export interface DocumentInfo {
  file_id: string;
  status: "queued" | "processing" | "completed" | "failed" | string;
  message: string | null;
  created_at: string;
  original_name: string | null;
  active: boolean;
}

export interface SearchResult {
  file_id: string;
  original_name: string | null;
  position: number;
  headings: string[] | null;
  text: string;
  score: number;
}

/** One result as the agent saw it (GET /search, trimmed by app/agent.py). */
export interface AgentResult {
  document: string;
  file_id?: string; // missing in chats saved before the API sent it
  chunk: number;
  score: number;
  text: string;
}

export interface AgentSearch {
  query: string;
  results: AgentResult[];
}

export interface ChatResponse {
  answer: string;
  searches: AgentSearch[];
}

/** GET /chat/status: can the chatbot reach the LLM with the configured key? */
export type ChatStatus = { ok: true } | { ok: false; reason: "missing" | "invalid" | "no_credits" | "unreachable" };

export interface ChatConfig {
  model: string;
  temperature: number;
  max_tool_calls: number;
  k: number;
  system_prompt: string;
}

const BASE = "/api";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** fetch + error message from FastAPI's {"detail": ...}, or the raw body. */
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + path, init);
  } catch {
    throw new ApiError(0, "Could not reach the API.");
  }
  const type = res.headers.get("content-type") ?? "";
  const body = type.includes("application/json") ? await res.json() : await res.text();
  if (!res.ok) {
    let detail = typeof body === "string" ? body : body?.detail ?? JSON.stringify(body);
    if (Array.isArray(detail)) detail = detail.map((d) => d.msg ?? JSON.stringify(d)).join("; ");
    throw new ApiError(res.status, `Error ${res.status} — ${detail || res.statusText}`);
  }
  return body as T;
}

export const api = {
  health: () => request<{ status: string }>("/health"),
  documents: () => request<DocumentInfo[]>("/documents"),
  upload: (file: File) => {
    const form = new FormData();
    form.append("file", file, file.name);
    return request<{ task_id: string; file_id: string; status: string }>("/tasks", { method: "POST", body: form });
  },
  activate: (id: string) => request(`/documents/${id}/activate`, { method: "POST" }),
  deactivate: (id: string) => request(`/documents/${id}/deactivate`, { method: "POST" }),
  remove: (id: string) => request(`/documents/${id}`, { method: "DELETE" }),
  result: (id: string) => request<{ message: string; result: string; status: string }>(`/results/${id}`),
  search: (q: string, chunking: Chunking, modelo: Modelo, k: number) =>
    request<SearchResult[]>(`/search?${new URLSearchParams({ q, chunking, modelo, k: String(k) })}`),
  chatConfig: () => request<ChatConfig>("/chat/config"),
  chatStatus: () => request<ChatStatus>("/chat/status"),
  chat: (
    message: string,
    history: { role: "user" | "assistant"; content: string }[],
    chunking: Chunking,
    modelo: Modelo,
    signal?: AbortSignal,
  ) =>
    request<ChatResponse>("/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, history, chunking, modelo }),
      signal,
    }),
};

/** Extracted files live in the output volume, served read-only by nginx at /output. */
export const outputUrl = (path: string) => `/output/${path}`;
