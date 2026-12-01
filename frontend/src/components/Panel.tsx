import { Download, FileText, Search, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { api, outputUrl, type DocumentInfo } from "../api";
import { download, fileExt, formatDate } from "../hooks";
import { Markdown } from "./Markdown";

// What the right-hand panel shows (like an artifact next to the chat).
export type PanelContent =
  | {
      kind: "chunk";
      document: string;
      chunk: number;
      score?: number;
      text: string;
      query?: string;
      headings?: string[] | null;
      fileId?: string;
      /** Same name and chunk number in other documents (names aren't unique). */
      others?: { fileId?: string; score?: number; text: string }[];
    }
  | { kind: "document"; fileId: string };

interface Props {
  content: PanelContent;
  docs: DocumentInfo[] | null;
  onClose: () => void;
  onOpen: (c: PanelContent) => void;
  onToggleActive: (d: DocumentInfo) => void;
  onDelete: (d: DocumentInfo) => void;
}

export function Panel(props: Props) {
  const { content, onClose } = props;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <aside className="panel" aria-label="Details">
      {content.kind === "chunk" ? <ChunkView {...props} c={content} /> : <DocumentView {...props} fileId={content.fileId} />}
    </aside>
  );
}

function ChunkView({ c, docs, onClose, onOpen }: Props & { c: Extract<PanelContent, { kind: "chunk" }> }) {
  // Older saved chats have no file_id: fall back to the document name.
  const doc = c.fileId
    ? docs?.find((d) => d.file_id === c.fileId)
    : docs?.find((d) => (d.original_name ?? d.file_id) === c.document);
  return (
    <>
      <div className="panel-head">
        <div className="file-ico">{fileExt(c.document)}</div>
        <div className="panel-title">
          <div className="t">{c.document}</div>
          <div className="s">
            Chunk {c.chunk}
            {c.score !== undefined && ` · score ${c.score.toFixed(3)}`}
          </div>
        </div>
        {doc && (
          <button className="btn sm ghost" onClick={() => onOpen({ kind: "document", fileId: doc.file_id })}>
            <FileText size={15} /> Open document
          </button>
        )}
        <button className="icon-btn" onClick={onClose} aria-label="Close panel">
          <X size={18} />
        </button>
      </div>
      <div className="panel-body">
        {c.query && (
          <div className="quote-q">
            <Search size={14} /> Found for “{c.query}”
          </div>
        )}
        {c.headings && c.headings.length > 0 && (
          <div className="page-sub" style={{ marginTop: 0, marginBottom: 14 }}>
            {c.headings.join(" › ")}
          </div>
        )}
        <Markdown text={c.text} className="md doc" />
        {c.others?.map((o, i) => {
          const other = docs?.find((d) => d.file_id === o.fileId);
          return (
            <div key={i} className="other-chunk">
              <div className="other-head">
                <span>
                  Another document is also named <b>{c.document}</b> · chunk {c.chunk}
                  {o.score !== undefined && ` · score ${o.score.toFixed(3)}`}
                </span>
                {other && (
                  <button className="btn sm ghost" onClick={() => onOpen({ kind: "document", fileId: other.file_id })}>
                    <FileText size={15} /> Open
                  </button>
                )}
              </div>
              <Markdown text={o.text} className="md doc" />
            </div>
          );
        })}
      </div>
    </>
  );
}

type Tab = "preview" | "markdown" | "json" | "details";

function DocumentView({ fileId, docs, onClose, onToggleActive, onDelete }: Props & { fileId: string }) {
  const doc = docs?.find((d) => d.file_id === fileId);
  const [tab, setTab] = useState<Tab>("preview");
  const [md, setMd] = useState<{ text: string; note?: string } | null>(null);
  const [json, setJson] = useState<string | null | undefined>(undefined); // undefined = not loaded, null = none

  useEffect(() => {
    setTab("preview");
    setMd(null);
    setJson(undefined);
  }, [fileId]);

  const status = doc?.status;
  useEffect(() => {
    let live = true;
    api
      .result(fileId)
      .then((r) => live && setMd({ text: r.result, note: r.result ? undefined : r.message }))
      .catch((e) => live && setMd({ text: "", note: (e as Error).message }));
    return () => {
      live = false;
    };
  }, [fileId, status]);

  useEffect(() => {
    if (tab !== "json" || json !== undefined) return;
    fetch(outputUrl(`${fileId}.json`))
      .then(async (r) => {
        const type = r.headers.get("content-type") ?? "";
        if (!r.ok || type.includes("text/html")) return setJson(null);
        setJson(JSON.stringify(await r.json(), null, 2));
      })
      .catch(() => setJson(null));
  }, [tab, json, fileId]);

  const name = doc?.original_name ?? fileId;
  const base = name.replace(/\.[^.]+$/, "");

  return (
    <>
      <div className="panel-head">
        <div className="file-ico">{fileExt(doc?.original_name ?? null)}</div>
        <div className="panel-title">
          <div className="t">{name}</div>
          <div className="s">{doc ? `${doc.status}${doc.active ? "" : " · inactive"} · ${formatDate(doc.created_at)}` : "Not in the collection"}</div>
        </div>
        <button
          className="icon-btn"
          disabled={!md?.text}
          onClick={() => md && download(`${base}.md`, md.text, "text/markdown")}
          title="Download Markdown"
          aria-label="Download Markdown"
        >
          <Download size={17} />
        </button>
        <button className="icon-btn" onClick={onClose} aria-label="Close panel">
          <X size={18} />
        </button>
      </div>
      <div className="panel-tabs" role="tablist">
        {(["preview", "markdown", "json", "details"] as Tab[]).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={`panel-tab ${tab === t ? "on" : ""}`} onClick={() => setTab(t)}>
            {t === "json" ? "JSON" : t[0].toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>
      <div className="panel-body">
        {tab === "preview" &&
          (md === null ? (
            <div className="empty">Loading…</div>
          ) : md.text ? (
            <Markdown text={md.text} className="md doc" />
          ) : (
            <div className="empty">{md.note || "No extracted text yet."}</div>
          ))}
        {tab === "markdown" &&
          (md?.text ? <pre className="raw">{md.text}</pre> : <div className="empty">{md?.note || "No extracted text yet."}</div>)}
        {tab === "json" &&
          (json === undefined ? (
            <div className="empty">Loading…</div>
          ) : json === null ? (
            <div className="empty">No JSON output for this document.</div>
          ) : (
            <>
              <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 10 }}>
                <button className="btn sm" onClick={() => download(`${base}.json`, json, "application/json")}>
                  <Download size={14} /> Download JSON
                </button>
              </div>
              <pre className="raw">{json}</pre>
            </>
          ))}
        {tab === "details" && doc && (
          <>
            <dl className="kv">
              <dt>Name</dt>
              <dd>{name}</dd>
              <dt>Status</dt>
              <dd>
                <span className={`status ${doc.status}`}>{doc.status}</span>
              </dd>
              <dt>Message</dt>
              <dd>{doc.message || "—"}</dd>
              <dt>Uploaded</dt>
              <dd>{formatDate(doc.created_at)}</dd>
              <dt>file_id</dt>
              <dd>
                <code className="inline">{doc.file_id}</code>
              </dd>
            </dl>
            <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 0", borderTop: "1px solid var(--border)" }}>
              <div style={{ flex: 1 }}>
                <div>Use in search and chat</div>
                <div className="page-sub" style={{ marginTop: 0 }}>
                  Inactive documents keep their chunks but are hidden from results.
                </div>
              </div>
              <button className={`switch ${doc.active ? "on" : ""}`} role="switch" aria-checked={doc.active} onClick={() => onToggleActive(doc)} />
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 0", borderTop: "1px solid var(--border)" }}>
              <div style={{ flex: 1 }}>
                <div>Delete document</div>
                <div className="page-sub" style={{ marginTop: 0 }}>
                  Removes the file, its chunks and its embeddings.
                </div>
              </div>
              <button className="btn sm" style={{ color: "var(--danger)" }} onClick={() => onDelete(doc)}>
                <Trash2 size={14} /> Delete
              </button>
            </div>
          </>
        )}
      </div>
    </>
  );
}
