import { Children, useEffect, useState, type ReactNode } from "react";

const WIDE = "(min-width: 1280px)";

/** Three columns from xl on, else two. */
function useColumnCount(): 2 | 3 {
  const [wide, setWide] = useState(() => typeof window !== "undefined" && window.matchMedia(WIDE).matches);
  useEffect(() => {
    const query = window.matchMedia(WIDE);
    const update = () => setWide(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return wide ? 3 : 2;
}

/**
 * Cards in independent columns – two from md on, three from xl on (taken in turns), so a tall card
 * leaves no gap beside it and short ones do not stretch. Below md one column in the given order:
 * the columns dissolve (display: contents) and `order` restores the sequence.
 */
export function Columns({ children, gap = "gap-6" }: { children: ReactNode; gap?: "gap-4" | "gap-6" }) {
  const count = useColumnCount();
  const items = Children.toArray(children);
  const columns = Array.from({ length: count }, (_, col) =>
    items.flatMap((item, i) => (i % count === col ? [<div key={i} style={{ order: i }}>{item}</div>] : [])),
  );
  return (
    <div className={`flex flex-col ${gap} md:grid md:items-start ${count === 3 ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
      {columns.map((col, i) => (
        <div key={i} className={`contents md:flex md:flex-col ${gap}`}>
          {col}
        </div>
      ))}
    </div>
  );
}
