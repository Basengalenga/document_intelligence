import { FileStack, Moon, MoreHorizontal, PanelLeft, Pencil, Plus, Search, Sun, Trash2 } from "lucide-react";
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
        <div className="nav-item" style={{ cursor: "default" }} title={`API ${p.apiState === "ok" ? "online" : p.apiState === "down" ? "unreachable" : "…"}`}>
          <span className={`api-dot ${p.apiState}`} />
          {!p.collapsed && (
            <span style={{ fontSize: 13, color: "var(--text-3)" }}>
              {p.apiState === "ok" ? "API online" : p.apiState === "down" ? "API unreachable" : "Connecting…"}
            </span>
          )}
        </div>
      </div>
    </nav>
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
