import { useCallback, useEffect, useRef, useState } from "react";
import { api, type DocumentInfo } from "./api";

// ------------------------------------------------------------ routing
// Hash routes, so nginx needs no SPA fallback and links survive reloads:
//   #/            new chat          #/chat/<id>   a saved chat
//   #/search      semantic search   #/documents   the collection
export type Route = { page: "chat"; id?: string } | { page: "search" } | { page: "documents" };

function parse(hash: string): Route {
  const parts = hash.replace(/^#\/?/, "").split("/");
  if (parts[0] === "search") return { page: "search" };
  if (parts[0] === "documents") return { page: "documents" };
  if (parts[0] === "chat" && parts[1]) return { page: "chat", id: parts[1] };
  return { page: "chat" };
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parse(location.hash));
  useEffect(() => {
    const on = () => setRoute(parse(location.hash));
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return route;
}

export const go = (path: string) => {
  location.hash = path;
};

// ------------------------------------------------------------ documents
/** The document list, refreshed every 3 s while something is being processed. */
export function useDocuments() {
  const [docs, setDocs] = useState<DocumentInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setDocs(await api.documents());
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  const busy = docs?.some((d) => d.status === "queued" || d.status === "processing") ?? false;
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, busy ? 3000 : 30000);
    return () => clearInterval(t);
  }, [refresh, busy]);

  return { docs, error, refresh };
}

// ------------------------------------------------------------ misc
/** Closes a popover on outside click or Escape. */
export function useDismiss<T extends HTMLElement>(open: boolean, close: () => void) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close]);
  return ref;
}

export function useIsMobile() {
  const q = "(max-width: 860px)";
  const [mobile, setMobile] = useState(() => matchMedia(q).matches);
  useEffect(() => {
    const m = matchMedia(q);
    const on = () => setMobile(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return mobile;
}

export const fileExt = (name: string | null) => (name?.split(".").pop() ?? "").toUpperCase().slice(0, 4) || "FILE";

export function formatDate(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function download(name: string, text: string, type = "text/plain") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
