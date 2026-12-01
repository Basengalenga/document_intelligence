import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useDismiss } from "../hooks";

interface Props {
  /** The button that opens the menu; receives the open state and a toggle. */
  trigger: (open: boolean, toggle: () => void) => ReactNode;
  children: (close: () => void) => ReactNode;
  /** Preferred side; flips to the other one when the menu wouldn't fit. */
  placement?: "up" | "down";
  align?: "left" | "right";
  className?: string;
}

export function Menu({ trigger, children, placement = "down", align = "left", className = "" }: Props) {
  const [open, setOpen] = useState(false);
  const [side, setSide] = useState(placement);
  const [maxHeight, setMaxHeight] = useState<number | undefined>();
  const close = useCallback(() => setOpen(false), []);
  const ref = useDismiss<HTMLDivElement>(open, close);
  const menu = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open || !ref.current || !menu.current) return;
    const anchor = ref.current.getBoundingClientRect();
    const h = menu.current.offsetHeight + 8;
    const above = anchor.top;
    const below = window.innerHeight - anchor.bottom;
    const next = placement === "up" ? (above >= h || above >= below ? "up" : "down") : below >= h || below >= above ? "down" : "up";
    setSide(next);
    // Neither side fits (short window): scroll inside the menu.
    const room = (next === "up" ? above : below) - 14;
    setMaxHeight(room < h - 8 ? room : undefined);
  }, [open, placement, ref]);

  return (
    <div className="menu-anchor" ref={ref}>
      {trigger(open, () => setOpen((o) => !o))}
      {open && (
        <div
          ref={menu}
          className={`menu ${side} ${align} ${className}`}
          style={maxHeight ? { maxHeight, overflowY: "auto" } : undefined}
          role="menu"
        >
          {children(close)}
        </div>
      )}
    </div>
  );
}
