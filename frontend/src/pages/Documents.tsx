import { AlertCircle, CheckCircle2, Eye, EyeOff, FileText, Menu as MenuIcon, MoreHorizontal, RefreshCw, Trash2, Upload, X } from "lucide-react";
import { useRef, useState } from "react";
import type { DocumentInfo } from "../api";
import { Menu } from "../components/Menu";
import type { PanelContent } from "../components/Panel";
import { fileExt, formatDate } from "../hooks";

export interface UploadNote {
  id: string;
  name: string;
  ok: boolean;
  text: string;
}

interface Props {
  docs: DocumentInfo[] | null;
  error: string | null;
  refresh: () => void;
  uploads: UploadNote[];
  dismissUpload: (id: string) => void;
  onUpload: (files: File[]) => void;
  onToggleActive: (d: DocumentInfo) => void;
  onDelete: (d: DocumentInfo) => void;
  openPanel: (c: PanelContent) => void;
  selected?: PanelContent | null;
  onMenu: () => void;
}

const ACCEPT = [".pdf", ".png", ".jpg", ".txt"];
type Filter = "all" | "active" | "inactive" | string; // or a status

export function Documents(p: Props) {
  const [filter, setFilter] = useState<Filter>("all");
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const docs = p.docs ?? [];

  const statuses = [...new Set(docs.map((d) => d.status))].sort();
  const count = (f: Filter) => docs.filter((d) => match(d, f)).length;
  const rows = docs.filter((d) => match(d, filter));
  const active = docs.filter((d) => d.active).length;

  return (
    <div className="main-col">
      <header className="chat-header mobile-only">
        <button className="icon-btn" onClick={p.onMenu} aria-label="Open sidebar">
          <MenuIcon size={18} />
        </button>
      </header>
      <div className="main-scroll">
        <div className="page">
          <div className="page-head">
            <div>
              <h1 className="page-title">Documents</h1>
              <div className="page-sub">
                {p.docs ? `${docs.length} documents · ${active} active` : "Loading…"} · PDF, PNG, JPG or TXT up to 10 MB
              </div>
            </div>
            <button className="btn ghost sm" onClick={p.refresh} title="Refresh">
              <RefreshCw size={14} /> Refresh
            </button>
          </div>

          <button
            className={`dropzone ${over ? "over" : ""}`}
            onClick={() => input.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              p.onUpload([...e.dataTransfer.files]);
            }}
          >
            <span className="dz-icon">
              <Upload size={19} />
            </span>
            <span>
              <strong>Add documents</strong>
              <small>Drop files here or click to browse. They are parsed, chunked and embedded in the background.</small>
            </span>
          </button>
          <input
            ref={input}
            type="file"
            multiple
            hidden
            accept={ACCEPT.join(",")}
            onChange={(e) => {
              p.onUpload([...(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
          {p.uploads.length > 0 && (
            <div className="uploads">
              {p.uploads.map((u) => (
                <div key={u.id} className={`upload-note ${u.ok ? "" : "err"}`}>
                  {u.ok ? <CheckCircle2 size={16} style={{ color: "var(--ok)" }} /> : <AlertCircle size={16} />}
                  <span>
                    <b style={{ fontWeight: 500 }}>{u.name}</b> — {u.text}
                  </span>
                  <button className="icon-btn sm x" onClick={() => p.dismissUpload(u.id)} aria-label="Dismiss">
                    <X size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="filters" role="group" aria-label="Filter">
            {(["all", "active", "inactive", ...statuses] as Filter[]).map((f) => (
              <button key={f} className={`chip ${filter === f ? "on" : ""}`} onClick={() => setFilter(f)}>
                {f[0].toUpperCase() + f.slice(1)} <span className="count">{count(f)}</span>
              </button>
            ))}
          </div>

          {p.error && !p.docs ? (
            <div className="error-box">
              <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{p.error}</span>
            </div>
          ) : (
            <div className="doc-list">
              {p.docs && rows.length === 0 && <div className="empty">No documents here yet.</div>}
              {rows.map((d) => {
                const sel = p.selected?.kind === "document" && p.selected.fileId === d.file_id;
                return (
                  <div
                    key={d.file_id}
                    className={`doc-row ${d.active ? "" : "inactive"} ${sel ? "selected" : ""}`}
                    onClick={() => p.openPanel({ kind: "document", fileId: d.file_id })}
                  >
                    <div className="doc-main">
                      <div className="file-ico">{fileExt(d.original_name)}</div>
                      <div style={{ minWidth: 0 }}>
                        <div className="doc-name">{d.original_name ?? d.file_id}</div>
                        <div className="doc-msg">{d.message}</div>
                      </div>
                    </div>
                    <span className="doc-date">{formatDate(d.created_at)}</span>
                    <span className={`status ${d.status}`}>{d.status}</span>
                    <span onClick={(e) => e.stopPropagation()} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <button
                        className={`switch ${d.active ? "on" : ""}`}
                        role="switch"
                        aria-checked={d.active}
                        title={d.active ? "Active: used in search and chat" : "Inactive: hidden from search and chat"}
                        onClick={() => p.onToggleActive(d)}
                      />
                      <Menu
                        align="right"
                        trigger={(open, toggle) => (
                          <button className="icon-btn sm" onClick={toggle} aria-expanded={open} aria-label="Document options">
                            <MoreHorizontal size={16} />
                          </button>
                        )}
                      >
                        {(close) => (
                          <>
                            <button
                              className="menu-item"
                              onClick={() => {
                                close();
                                p.openPanel({ kind: "document", fileId: d.file_id });
                              }}
                            >
                              <FileText size={15} /> Open extracted text
                            </button>
                            <button
                              className="menu-item"
                              onClick={() => {
                                close();
                                p.onToggleActive(d);
                              }}
                            >
                              {d.active ? <EyeOff size={15} /> : <Eye size={15} />} {d.active ? "Deactivate" : "Activate"}
                            </button>
                            <div className="menu-sep" />
                            <button
                              className="menu-item danger"
                              onClick={() => {
                                close();
                                p.onDelete(d);
                              }}
                            >
                              <Trash2 size={15} /> Delete
                            </button>
                          </>
                        )}
                      </Menu>
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function match(d: DocumentInfo, f: Filter) {
  if (f === "all") return true;
  if (f === "active") return d.active;
  if (f === "inactive") return !d.active;
  return d.status === f;
}
