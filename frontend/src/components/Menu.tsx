import { useCallback, useState, type ReactNode } from "react";
import { useDismiss } from "../hooks";

interface Props {
  /** The button that opens the menu; receives the open state and a toggle. */
  trigger: (open: boolean, toggle: () => void) => ReactNode;
  children: (close: () => void) => ReactNode;
  placement?: "up" | "down";
  align?: "left" | "right";
  className?: string;
}

export function Menu({ trigger, children, placement = "down", align = "left", className = "" }: Props) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useDismiss<HTMLDivElement>(open, close);
  return (
    <div className="menu-anchor" ref={ref}>
      {trigger(open, () => setOpen((o) => !o))}
      {open && (
        <div className={`menu ${placement} ${align} ${className}`} role="menu">
          {children(close)}
        </div>
      )}
    </div>
  );
}
