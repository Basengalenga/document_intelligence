import { Check, ChevronDown } from "lucide-react";
import { CHUNK_LABEL, GROUPS, MODELS, recallOf, type Retrieval } from "../retrieval";
import { Menu } from "./Menu";

interface Props {
  value: Retrieval;
  onChange: (r: Retrieval) => void;
  placement?: "up" | "down";
  align?: "left" | "right";
}

/** One menu for both choices (like a model picker): every entry is a valid
 *  chunking + embedding model pair, so SimCSE + 508 can't be picked. */
export function RetrievalPicker({ value, onChange, placement = "up", align = "right" }: Props) {
  return (
    <Menu
      placement={placement}
      align={align}
      className="picker-menu"
      trigger={(open, toggle) => (
        <button className="picker-btn" onClick={toggle} aria-expanded={open} aria-haspopup="menu" title="Retrieval model">
          <span>{MODELS[value.modelo].name}</span>
          <span className="picker-sub">· {CHUNK_LABEL[value.chunking]}</span>
          <ChevronDown size={15} />
        </button>
      )}
    >
      {(close) =>
        GROUPS.map((g, i) => (
          <div key={g.chunking}>
            {i > 0 && <div className="menu-sep" />}
            <div className="menu-label">
              {g.title} <span style={{ fontWeight: 400 }}>· {g.hint}</span>
            </div>
            {g.modelos.map((m) => {
              const on = value.chunking === g.chunking && value.modelo === m;
              return (
                <button
                  key={m}
                  className="picker-opt"
                  role="menuitemradio"
                  aria-checked={on}
                  onClick={() => {
                    onChange({ chunking: g.chunking, modelo: m });
                    close();
                  }}
                >
                  <span style={{ flex: 1 }}>
                    <span className="name">
                      {MODELS[m].name}
                      {MODELS[m].ours && <span className="tag-ours">ours</span>}
                    </span>
                    <span className="desc" style={{ display: "block" }}>
                      {MODELS[m].desc}
                      {recallOf(g.chunking, m) !== undefined && <> · Recall@5 {recallOf(g.chunking, m).toFixed(2)}</>}
                    </span>
                  </span>
                  <span className="check">{on && <Check size={16} />}</span>
                </button>
              );
            })}
          </div>
        )).concat(
          <div key="note" className="picker-note">
            Recall@5 on our benchmark (24 questions)
          </div>,
        )
      }
    </Menu>
  );
}
