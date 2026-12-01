import { AlertCircle, ArrowUp, Check, ChevronDown, Copy, Info, KeyRound, Menu as MenuIcon, Paperclip, RefreshCw, Search } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, ApiError, type AgentResult, type AgentSearch, type ChatConfig, type ChatStatus, type DocumentInfo } from "../api";
import { newId, titleFrom, type Conversation, type Message } from "../chats";
import { Logo } from "../components/Logo";
import { Markdown, type Citation } from "../components/Markdown";
import { Modal } from "../components/Modal";
import type { PanelContent } from "../components/Panel";
import { RetrievalPicker } from "../components/RetrievalPicker";
import { go } from "../hooks";
import { retrievalLabel, type Retrieval } from "../retrieval";

interface Props {
  chat: Conversation | undefined;
  routeId?: string;
  retrieval: Retrieval; // default for new chats (last used)
  setRetrieval: (r: Retrieval) => void;
  upsert: (id: string, fn: (c: Conversation | undefined) => Conversation | undefined) => void;
  pending: Set<string>;
  setPending: (id: string, on: boolean) => void;
  docs: DocumentInfo[] | null;
  openPanel: (c: PanelContent) => void;
  onUpload: (files: File[]) => void;
  onMenu: () => void;
}

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? "Working late" : h < 12 ? "Good morning" : h < 19 ? "Good afternoon" : "Good evening";
}

export function Chat(p: Props) {
  const { chat } = p;
  const retrieval = chat?.retrieval ?? p.retrieval;
  const busy = chat ? p.pending.has(chat.id) : false;
  const [config, setConfig] = useState<ChatConfig | null>(null);
  // null = not checked yet, or the API itself is down (the sidebar shows that).
  const [keyStatus, setKeyStatus] = useState<ChatStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const checkKey = () => {
    setChecking(true);
    api
      .chatStatus()
      .then(setKeyStatus)
      .catch(() => setKeyStatus(null))
      .finally(() => setChecking(false));
  };
  // Without a usable key the chat can't answer: block sending (but not when
  // OpenRouter just couldn't be reached to check, which may be temporary).
  const blocked = keyStatus?.ok === false && keyStatus.reason !== "unreachable";
  const [showConfig, setShowConfig] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  // The answer that just arrived ("<chat id>:<index>") is typed out once.
  const [fresh, setFresh] = useState<string | null>(null);
  useEffect(() => setFresh(null), [chat?.id]);

  /** While an answer types out, follow it only if the reader is at the bottom. */
  const follow = () => {
    const el = scroller.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 160) el.scrollTop = el.scrollHeight;
  };

  useEffect(() => {
    api.chatConfig().then(setConfig).catch(() => setConfig(null));
    checkKey();
  }, []);

  // A link to a chat that no longer exists goes back to a new chat.
  useEffect(() => {
    if (p.routeId && !chat) go("/");
  }, [p.routeId, chat]);

  // Keep the newest message in view.
  const count = chat?.messages.length ?? 0;
  useLayoutEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: count > 0 ? "smooth" : "auto" });
  }, [count, busy, chat?.id]);

  const changeRetrieval = (r: Retrieval) => {
    p.setRetrieval(r);
    if (chat) p.upsert(chat.id, (c) => c && { ...c, retrieval: r });
  };

  const send = async (text: string) => {
    const id = chat?.id ?? newId();
    const history = (chat?.messages ?? [])
      .filter((m) => !m.error)
      .map((m) => ({ role: m.role, content: m.content }));
    const now = Date.now();
    p.upsert(id, (c) => ({
      id,
      title: c?.title ?? titleFrom(text),
      createdAt: c?.createdAt ?? now,
      updatedAt: now,
      retrieval,
      messages: [...(c?.messages ?? []), { role: "user", content: text }],
    }));
    if (!chat) go(`/chat/${id}`);

    p.setPending(id, true);
    let reply: Message;
    try {
      const r = await api.chat(text, history, retrieval.chunking, retrieval.modelo);
      reply = { role: "assistant", content: r.answer, searches: r.searches, retrieval };
    } catch (e) {
      reply = { role: "assistant", content: friendlyError(e as Error), error: true, retrieval };
      checkKey(); // a key problem then shows its notice above the input
    }
    p.setPending(id, false);
    // The reply lands right after the question added above.
    if (!reply.error) setFresh(`${id}:${(chat?.messages.length ?? 0) + 1}`);
    p.upsert(id, (c) => c && { ...c, updatedAt: Date.now(), messages: [...c.messages, reply] });
  };

  const composer = (
    <Composer
      busy={busy}
      blocked={blocked}
      retrieval={retrieval}
      onRetrieval={changeRetrieval}
      onSend={send}
      onUpload={p.onUpload}
      autoFocus
      key={chat?.id ?? "new"}
    />
  );

  const header = (
    <header className="chat-header">
      <button className="icon-btn mobile-only" onClick={p.onMenu} aria-label="Open sidebar">
        <MenuIcon size={18} />
      </button>
      <div className="title">{chat?.title ?? ""}</div>
      <button className="icon-btn" onClick={() => setShowConfig(true)} title="Agent settings" aria-label="Agent settings">
        <Info size={18} />
      </button>
    </header>
  );

  const configModal = showConfig && (
    <Modal wide onClose={() => setShowConfig(false)}>
      <h2>Agent settings</h2>
      {config ? (
        <>
          <dl className="kv" style={{ fontSize: 14 }}>
            <dt>LLM</dt>
            <dd>
              <code className="inline">{config.model}</code>
            </dd>
            <dt>Temperature</dt>
            <dd>{config.temperature}</dd>
            <dt>Searches</dt>
            <dd>
              up to {config.max_tool_calls} per question, {config.k} results each
            </dd>
            <dt>Retrieval</dt>
            <dd>{retrievalLabel(retrieval)}</dd>
          </dl>
          <div className="menu-label" style={{ padding: "0 0 6px" }}>
            System prompt
          </div>
          <pre className="raw" style={{ background: "var(--bg-code)", border: "1px solid var(--border)", borderRadius: 8, padding: 12, overflow: "auto" }}>
            {config.system_prompt}
          </pre>
        </>
      ) : (
        <p>Could not load the agent settings from the API.</p>
      )}
      <div className="modal-actions" style={{ marginTop: 16 }}>
        <button className="btn" onClick={() => setShowConfig(false)}>
          Close
        </button>
      </div>
    </Modal>
  );

  if (!chat) {
    const ready = (p.docs ?? []).filter((d) => d.active && d.status === "completed");
    return (
      <div className="main-col">
        {header}
        <div className="welcome">
          <h1>
            <Logo size={60} motion="reveal" />
            {greeting()}
          </h1>
          {keyStatus && <KeyNotice status={keyStatus} checking={checking} onRecheck={checkKey} />}
        {composer}
          {ready.length > 0 && !blocked && (
            <div className="suggestions">
              {ready.slice(0, 3).map((d) => (
                <button key={d.file_id} className="chip" onClick={() => send(`What is ${d.original_name} about?`)}>
                  What is <b style={{ fontWeight: 500 }}>{d.original_name}</b> about?
                </button>
              ))}
            </div>
          )}
          <div className="composer-note" style={{ marginTop: 18 }}>
            {p.docs ? `${ready.length} active document${ready.length === 1 ? "" : "s"} ready to search` : " "}
          </div>
        </div>
        {configModal}
      </div>
    );
  }

  return (
    <div className="main-col">
      {header}
      <div className="main-scroll" ref={scroller}>
        <div className="thread">
          {chat.messages.map((m, i) =>
            m.role === "user" ? (
              <div className="turn-user" key={i}>
                <div className="bubble">{m.content}</div>
              </div>
            ) : (
              <AssistantTurn
                key={i}
                m={m}
                openPanel={p.openPanel}
                animate={fresh === `${chat.id}:${i}`}
                onGrow={follow}
                onDone={() => setFresh(null)}
              />
            ),
          )}
          {busy && (
            <div className="thinking">
              <Logo size={22} motion="think" />
              <span className="shimmer">Searching the documents…</span>
            </div>
          )}
        </div>
      </div>
      <div className="composer-wrap">
        {keyStatus && <KeyNotice status={keyStatus} checking={checking} onRecheck={checkKey} />}
        {composer}
        <div className="composer-note">Answers come only from your documents. Check the cited chunks.</div>
      </div>
      {configModal}
    </div>
  );
}

// ------------------------------------------------------------ one answer
/** Reveals text gradually, like a streamed answer (the API returns it whole).
 *  ~400 characters per second, but never longer than 5 s. */
function useTypewriter(text: string, on: boolean, onGrow: () => void, onDone: () => void) {
  const [shown, setShown] = useState(on ? 0 : text.length);
  const grow = useRef(onGrow);
  const done = useRef(onDone);
  grow.current = onGrow;
  done.current = onDone;
  useEffect(() => {
    if (!on) {
      setShown(text.length);
      return;
    }
    const perMs = Math.max(0.4, text.length / 5000);
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const n = Math.min(text.length, Math.round((now - start) * perMs));
      setShown(n);
      grow.current();
      if (n < text.length) frame = requestAnimationFrame(tick);
      else done.current();
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [text, on]);

  if (shown >= text.length) return { text, typing: false };
  // Cut at a word boundary, and before a citation or formula that isn't complete yet.
  let cut = text.slice(0, shown);
  const space = cut.lastIndexOf(" ");
  if (space > 0) cut = cut.slice(0, space);
  const open = cut.lastIndexOf("[");
  if (open > cut.lastIndexOf("]")) cut = cut.slice(0, open);
  if ((cut.match(/\$/g)?.length ?? 0) % 2 === 1) cut = cut.slice(0, cut.lastIndexOf("$"));
  return { text: cut, typing: true };
}

/** Lenient match between a citation and a search result: the model sometimes
 *  changes case, spaces or drops the extension of a document name. */
const norm = (s: string) => s.toLowerCase().replace(/\.[a-z0-9]{2,4}$/, "").replace(/[\s_\-]+/g, "");

function AssistantTurn({ m, openPanel, animate = false, onGrow = () => {}, onDone = () => {} }: {
  m: Message;
  openPanel: (c: PanelContent) => void;
  animate?: boolean;
  onGrow?: () => void;
  onDone?: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const typed = useTypewriter(m.error ? "" : m.content, animate && !m.error, onGrow, onDone);
  if (m.error) {
    return (
      <div className="turn-assistant">
        <div className="error-box">
          <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{m.content}</span>
        </div>
      </div>
    );
  }

  const searches = m.searches ?? [];
  type Hit = { r: AgentResult; s: AgentSearch };
  /** Results of this turn that a citation points to: exact name first, then a
   *  lenient match. Two documents can share a name, so there may be more than
   *  one (one per file_id). */
  const find = (c: Citation): Hit[] => {
    for (const same of [(a: string, b: string) => a === b, (a: string, b: string) => norm(a) === norm(b)]) {
      const hits: Hit[] = [];
      for (const s of searches)
        for (const r of s.results)
          if (same(r.document, c.document) && r.chunk === c.chunk && !hits.some((h) => h.r.file_id === r.file_id))
            hits.push({ r, s });
      if (hits.length) return hits;
    }
    return [];
  };
  const open = (hits: Hit[]) => {
    const [{ r, s }, ...rest] = hits;
    openPanel({
      kind: "chunk", document: r.document, chunk: r.chunk, score: r.score, text: r.text, query: s.query, fileId: r.file_id,
      others: rest.map(({ r }) => ({ fileId: r.file_id, score: r.score, text: r.text })),
    });
  };

  return (
    <div className="turn-assistant">
      {searches.length > 0 && <Steps searches={searches} open={(r, s) => open([{ r, s }])} />}
      <Markdown
        className="md answer"
        text={typed.text}
        citations={{
          render: (c, key) => {
            const hits = find(c);
            const hit = hits.length > 0;
            return (
              <button
                key={key}
                className={`cite ${hit ? "" : "missing"} ${c.compact ? "compact" : ""}`}
                title={hit ? `${c.document} · chunk ${c.chunk}` : `${c.document} · chunk ${c.chunk} (not in this turn's results)`}
                onClick={() => hit && open(hits)}
              >
                {!c.compact && <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{c.document}</span>}
                <span className="n">{c.chunk}</span>
              </button>
            );
          },
        }}
      />
      <div className="answer-actions" style={typed.typing ? { visibility: "hidden" } : undefined}>
        <button
          className="icon-btn sm"
          title="Copy"
          aria-label="Copy answer"
          onClick={() => {
            navigator.clipboard?.writeText(m.content);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? <Check size={15} /> : <Copy size={15} />}
        </button>
        {m.retrieval && <span style={{ fontSize: 12, alignSelf: "center", marginLeft: 6 }}>{retrievalLabel(m.retrieval)}</span>}
      </div>
    </div>
  );
}

/** The agent's searches, collapsed by default (like a tool-use block). */
function Steps({ searches, open }: { searches: AgentSearch[]; open: (r: AgentResult, s: AgentSearch) => void }) {
  const [expanded, setExpanded] = useState(false);
  const total = searches.reduce((n, s) => n + s.results.length, 0);
  return (
    <div className="steps">
      <button className="steps-head" aria-expanded={expanded} onClick={() => setExpanded((e) => !e)}>
        <Search size={15} />
        Searched {searches.length} time{searches.length === 1 ? "" : "s"} · {total} chunk{total === 1 ? "" : "s"}
        <ChevronDown size={16} className="chev" />
      </button>
      {expanded && (
        <div className="steps-body">
          {searches.map((s, i) => (
            <div className="step" key={i}>
              <div className="step-query">
                <Search size={13} /> {s.query}
              </div>
              <div className="step-results">
                {s.results.length === 0 && <span className="result-row">No results</span>}
                {s.results.map((r, j) => (
                  <button className="result-row" key={j} onClick={() => open(r, s)}>
                    <span className="doc">{r.document}</span>
                    <span className="meta">
                      chunk {r.chunk} · {r.score.toFixed(3)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------ input box
function Composer({ busy, blocked = false, retrieval, onRetrieval, onSend, onUpload, autoFocus }: {
  busy: boolean;
  blocked?: boolean;
  retrieval: Retrieval;
  onRetrieval: (r: Retrieval) => void;
  onSend: (text: string) => void;
  onUpload: (files: File[]) => void;
  autoFocus?: boolean;
}) {
  const [text, setText] = useState("");
  const ta = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [text]);

  const submit = () => {
    const t = text.trim();
    if (!t || busy || blocked) return;
    onSend(t);
    setText("");
  };

  return (
    <div className="composer">
      <textarea
        ref={ta}
        rows={1}
        value={text}
        autoFocus={autoFocus}
        placeholder={blocked ? "The chatbot needs a working OpenRouter API key" : "Ask anything about your documents"}
        disabled={blocked}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
        }}
        aria-label="Message"
      />
      <div className="composer-row">
        <button className="icon-btn" onClick={() => file.current?.click()} title="Add documents to the collection" aria-label="Add documents">
          <Paperclip size={17} />
        </button>
        <input
          ref={file}
          type="file"
          multiple
          accept=".pdf,.png,.jpg,.txt"
          hidden
          onChange={(e) => {
            onUpload([...(e.target.files ?? [])]);
            e.target.value = "";
          }}
        />
        <div className="spacer" />
        <RetrievalPicker value={retrieval} onChange={onRetrieval} />
        <button className="send" onClick={submit} disabled={!text.trim() || busy || blocked} aria-label="Send">
          <ArrowUp size={18} strokeWidth={2.4} />
        </button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------ API key problems
const KEY_HELP: Record<string, { title: string; body: string }> = {
  missing: {
    title: "The chatbot needs an OpenRouter API key",
    body: "Copy .env_example to .env, put your key in OPENROUTER_API_KEY, then restart the API.",
  },
  invalid: {
    title: "OpenRouter rejected the API key",
    body: "Check OPENROUTER_API_KEY in .env (a typo, or a revoked key), then restart the API.",
  },
  no_credits: {
    title: "The OpenRouter key has no credits left",
    body: "Add credits or raise the key's limit on openrouter.ai, then check again.",
  },
  unreachable: {
    title: "Couldn't reach OpenRouter to check the API key",
    body: "The chat may still work. If it fails, check this machine's internet connection.",
  },
};

/** Shown above the input when GET /chat/status reports a problem. */
function KeyNotice({ status, checking, onRecheck }: { status: ChatStatus; checking: boolean; onRecheck: () => void }) {
  if (status.ok) return null;
  const help = KEY_HELP[status.reason];
  const needsRestart = status.reason === "missing" || status.reason === "invalid";
  return (
    <div className={`key-notice ${status.reason === "unreachable" ? "soft" : ""}`} role="status">
      <KeyRound size={18} style={{ flexShrink: 0, marginTop: 2 }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="kn-title">{help.title}</div>
        <div className="kn-body">{help.body}</div>
        {needsRestart && (
          <code className="kn-cmd">docker compose up -d api</code>
        )}
        {needsRestart && <div className="kn-hint">“restart” isn't enough: “up -d” re-reads .env. Search and Documents work without a key.</div>}
      </div>
      <button className="btn sm ghost" onClick={onRecheck} disabled={checking}>
        <RefreshCw size={14} className={checking ? "spin" : ""} /> Check again
      </button>
    </div>
  );
}

/** Turns the raw /chat errors for key problems into a plain message. */
function friendlyError(e: Error): string {
  if (e instanceof ApiError) {
    if (e.status === 503 && /OPENROUTER_API_KEY/.test(e.message))
      return "The chatbot has no OpenRouter API key. See the notice above the input for how to add one.";
    if (e.status === 502 && /\b401\b|User not found|No auth credentials/i.test(e.message))
      return "OpenRouter rejected the API key. See the notice above the input.";
    if (e.status === 502 && /\b402\b|credits/i.test(e.message))
      return "The OpenRouter key has run out of credits.";
    if (e.status === 0) return "Could not reach the API. Is the stack running (docker compose up -d)?";
  }
  return e.message;
}
