import { FileStack, Moon, MoreHorizontal, PanelLeft, Pencil, Plus, RefreshCw, Search, Sun, Trash2 } from "lucide-react";
import { useState } from "react";
import type { Conversation } from "../chats";
import { go, type Route } from "../hooks";
import { Logo } from "./Logo";
import { Menu } from "./Menu";

interface Props {
  route: Route;
  collapsed: boolean;
  onToggle: () => void;
  chats: Conversation[];
  onRename: (id: string, title: string) => void;
  onDelete: (c: Conversation) => void;
  theme: "dark" | "light";
  onTheme: () => void;
  apiState: "ok" | "down" | "unknown";
  apiCheckedAt: Date | null;
  onCheckApi: () => void;
  onNavigate: () => void; // closes the drawer on mobile
}

export function Sidebar(p: Props) {
  const nav = (path: string) => {
    go(path);
    p.onNavigate();
  };
  return (
    <nav className={`sidebar ${p.collapsed ? "collapsed" : ""}`} aria-label="Main">
      <div className="sidebar-top">
        <span className="brand-row">
          <Logo size={22} title="UPY" />
          <span className="brand">Document Intelligence</span>
        </span>
        <button className="icon-btn" onClick={p.onToggle} aria-label={p.collapsed ? "Open sidebar" : "Close sidebar"}>
          <PanelLeft size={18} />
        </button>
      </div>

      <div className="sidebar-nav">
        <button className="nav-item new-chat" onClick={() => nav("/")} title="New chat">
          <span className="new-chat-icon">
            <Plus size={15} strokeWidth={2.5} />
          </span>
          {!p.collapsed && "New chat"}
        </button>
        <button className={`nav-item ${p.route.page === "search" ? "active" : ""}`} onClick={() => nav("/search")} title="Search">
          <Search size={18} />
          {!p.collapsed && "Search"}
        </button>
        <button className={`nav-item ${p.route.page === "documents" ? "active" : ""}`} onClick={() => nav("/documents")} title="Documents">
          <FileStack size={18} />
          {!p.collapsed && "Documents"}
        </button>
      </div>

      {!p.collapsed ? (
        <>
          <div className="sidebar-section">Recents</div>
          <div className="recents">
            {p.chats.length === 0 && <div className="recents-empty">Your chats will show up here.</div>}
            {p.chats.map((c) => (
              <Recent
                key={c.id}
                chat={c}
                active={p.route.page === "chat" && p.route.id === c.id}
                onOpen={() => nav(`/chat/${c.id}`)}
                onRename={(t) => p.onRename(c.id, t)}
                onDelete={() => p.onDelete(c)}
              />
            ))}
          </div>
        </>
      ) : (
        <div style={{ flex: 1 }} />
      )}

      <div className="sidebar-bottom">
        <button className="nav-item" onClick={p.onTheme} title="Toggle theme">
          {p.theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
          {!p.collapsed && (p.theme === "dark" ? "Light mode" : "Dark mode")}
        </button>
        <ApiStatus state={p.apiState} checkedAt={p.apiCheckedAt} onCheck={p.onCheckApi} collapsed={p.collapsed} />
      </div>
    </nav>
  );
}

const API_LABEL = { ok: "API online", down: "API unreachable", unknown: "Connecting…" };

/** The API indicator; clicking it explains what it means. */
function ApiStatus({ state, checkedAt, onCheck, collapsed }: {
  state: "ok" | "down" | "unknown";
  checkedAt: Date | null;
  onCheck: () => void;
  collapsed: boolean;
}) {
  const [checking, setChecking] = useState(false);
  return (
    <Menu
      placement="up"
      align="left"
      className="api-pop"
      trigger={(open, toggle) => (
        <button className="nav-item" onClick={toggle} aria-expanded={open} title={API_LABEL[state]}>
          <span className={`api-dot ${state}`} />
          {!collapsed && <span style={{ fontSize: 13, color: "var(--text-3)" }}>{API_LABEL[state]}</span>}
        </button>
      )}
    >
      {() => (
        <div className="api-info">
          <div className="api-info-title">
            <span className={`api-dot ${state}`} /> {API_LABEL[state]}
          </div>
          <p>
            The API is the backend this page talks to (FastAPI, port 8000). It stores and processes your documents,
            runs the semantic search and the chatbot. This page asks it every 15 seconds whether it's answering.
          </p>
          <div className={`api-case ${state === "ok" ? "on" : ""}`}>
            <b>Online</b> — everything works: uploading, search and chat.
          </div>
          <div className={`api-case ${state === "down" ? "on" : ""}`}>
            <b>Unreachable</b> — nothing can be uploaded, searched or asked. Start the stack with{" "}
            <code>docker compose up -d</code>, or wait a moment if it's starting: the first start downloads the models.
          </div>
          <div className="api-foot">
            <span>{checkedAt ? `Checked at ${checkedAt.toLocaleTimeString("en-GB")}` : "Checking…"}</span>
            <button
              className="btn sm ghost"
              disabled={checking}
              onClick={async () => {
                setChecking(true);
                await onCheck();
                setChecking(false);
              }}
            >
              <RefreshCw size={13} className={checking ? "spin" : ""} /> Check now
            </button>
          </div>
        </div>
      )}
    </Menu>
  );
}

function Recent({ chat, active, onOpen, onRename, onDelete }: {
  chat: Conversation;
  active: boolean;
  onOpen: () => void;
  onRename: (t: string) => void;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(chat.title);
  const commit = () => {
    const t = draft.trim();
    if (t) onRename(t);
    setEditing(false);
  };
  return (
    <div className={`recent ${active ? "active" : ""}`}>
      {editing ? (
        <input
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
            if (e.key === "Escape") setEditing(false);
          }}
          aria-label="Chat name"
        />
      ) : (
        <button className="recent-title" onClick={onOpen} title={chat.title}>
          {chat.title}
        </button>
      )}
      <Menu
        align="right"
        trigger={(open, toggle) => (
          <button className="recent-more icon-btn sm" onClick={toggle} aria-expanded={open} aria-label="Chat options">
            <MoreHorizontal size={16} />
          </button>
        )}
      >
        {(close) => (
          <>
            <button
              className="menu-item"
              onClick={() => {
                setDraft(chat.title);
                setEditing(true);
                close();
              }}
            >
              <Pencil size={15} /> Rename
            </button>
            <button
              className="menu-item danger"
              onClick={() => {
                close();
                onDelete();
              }}
            >
              <Trash2 size={15} /> Delete
            </button>
          </>
        )}
      </Menu>
    </div>
  );
}
