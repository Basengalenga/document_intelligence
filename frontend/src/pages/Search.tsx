import { AlertCircle, ArrowRight, Menu as MenuIcon, Minus, Plus, Search as SearchIcon } from "lucide-react";
import { useState } from "react";
import { api, type SearchResult } from "../api";
import type { PanelContent } from "../components/Panel";
import { RetrievalPicker } from "../components/RetrievalPicker";
import { retrievalLabel, type Retrieval } from "../retrieval";

export interface SearchState {
  q: string;
  k: number;
  results: SearchResult[] | null;
  ran?: { q: string; retrieval: Retrieval; ms: number };
  error?: string;
}

interface Props {
  state: SearchState;
  setState: (fn: (s: SearchState) => SearchState) => void;
  retrieval: Retrieval;
  setRetrieval: (r: Retrieval) => void;
  openPanel: (c: PanelContent) => void;
  selected?: PanelContent | null;
  onMenu: () => void;
}

export function Search({ state, setState, retrieval, setRetrieval, openPanel, selected, onMenu }: Props) {
  const [loading, setLoading] = useState(false);

  const run = async () => {
    const q = state.q.trim();
    if (!q || loading) return;
    setLoading(true);
    const t0 = performance.now();
    try {
      const results = await api.search(q, retrieval.chunking, retrieval.modelo, state.k);
      setState((s) => ({ ...s, results, error: undefined, ran: { q, retrieval, ms: performance.now() - t0 } }));
    } catch (e) {
      setState((s) => ({ ...s, results: null, error: (e as Error).message }));
    }
    setLoading(false);
  };

  const k = state.k;
  const setK = (n: number) => setState((s) => ({ ...s, k: Math.min(50, Math.max(1, n)) }));

  return (
    <div className="main-col">
      <header className="chat-header mobile-only">
        <button className="icon-btn" onClick={onMenu} aria-label="Open sidebar">
          <MenuIcon size={18} />
        </button>
      </header>
      <div className="main-scroll">
        <div className="page">
          <div className="page-head">
            <div>
              <h1 className="page-title">Search</h1>
              <div className="page-sub">Semantic search over the active documents: results are ranked by meaning, not keywords.</div>
            </div>
          </div>

          <form
            className="searchbar"
            onSubmit={(e) => {
              e.preventDefault();
              run();
            }}
          >
            <SearchIcon size={18} style={{ color: "var(--text-3)", flexShrink: 0 }} />
            <input
              autoFocus
              value={state.q}
              onChange={(e) => setState((s) => ({ ...s, q: e.target.value }))}
              placeholder="e.g. how does multi-head attention work?"
              aria-label="Query"
            />
            <button className="send" type="submit" disabled={!state.q.trim() || loading} aria-label="Search">
              <ArrowRight size={18} strokeWidth={2.4} />
            </button>
          </form>

          <div className="search-opts">
            <RetrievalPicker value={retrieval} onChange={setRetrieval} placement="down" align="left" />
            <span style={{ marginLeft: 8 }}>Results</span>
            <span className="stepper">
              <button type="button" onClick={() => setK(k - 1)} disabled={k <= 1} aria-label="Fewer results">
                <Minus size={13} />
              </button>
              <span>{k}</span>
              <button type="button" onClick={() => setK(k + 1)} disabled={k >= 50} aria-label="More results">
                <Plus size={13} />
              </button>
            </span>
          </div>

          {loading && (
            <div className="thinking">
              <SearchIcon className="spark" size={18} />
              <span className="shimmer">Searching… the first query with each model can take a while</span>
            </div>
          )}
          {!loading && state.error && (
            <div className="error-box">
              <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{state.error}</span>
            </div>
          )}
          {!loading && state.results && state.ran && (
            <>
              <div className="results-meta">
                {state.results.length} result{state.results.length === 1 ? "" : "s"} for “{state.ran.q}” · {retrievalLabel(state.ran.retrieval)} ·{" "}
                {(state.ran.ms / 1000).toFixed(2)} s
              </div>
              {state.results.length === 0 && <div className="empty">No results. Are there active, processed documents?</div>}
              {state.results.map((r, i) => {
                const doc = r.original_name ?? r.file_id;
                const isSel = selected?.kind === "chunk" && selected.fileId === r.file_id && selected.chunk === r.position;
                return (
                  <button
                    key={`${r.file_id}-${r.position}`}
                    className={`result-card ${isSel ? "selected" : ""}`}
                    onClick={() =>
                      openPanel({
                        kind: "chunk",
                        document: doc,
                        chunk: r.position,
                        score: r.score,
                        text: r.text,
                        headings: r.headings,
                        fileId: r.file_id,
                        query: state.ran?.q,
                      })
                    }
                  >
                    <div className="rc-top">
                      <span className="rc-rank">#{i + 1}</span>
                      <span className="rc-doc">{doc}</span>
                      <span className="rc-chunk">chunk {r.position}</span>
                      <span className="score">
                        <span className="score-bar">
                          <i style={{ width: `${Math.max(0, Math.min(1, r.score)) * 100}%` }} />
                        </span>
                        {r.score.toFixed(3)}
                      </span>
                    </div>
                    {r.headings && r.headings.length > 0 && <div className="rc-headings">{stripImages(r.headings.join(" › "))}</div>}
                    <div className="rc-text">{stripImages(r.text)}</div>
                  </button>
                );
              })}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** Card previews are plain text: drop Markdown image tags and markup noise. */
const stripImages = (s: string) =>
  s
    .replace(/!?\[[^\]]*\]\(<?[^)>]*>?\)/g, "")
    .replace(/[#*_`>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim() || "(image only)";
