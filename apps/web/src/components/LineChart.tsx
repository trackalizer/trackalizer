import { niceScale, type ChartPoint } from "@trackalizer/shared";
import { useEffect, useRef, useState, type PointerEvent } from "react";

/** Line colour: brand teal 600, checked for contrast on light and dark cards. */
const SERIES_COLOR = "#0d9488";
const AXIS_WIDTH = 48;
const PAD = 6;

/**
 * Single-series line chart as SVG: recessive grid with round ticks, 2 px line, dots while there
 * are few points. Hovering (or tapping) selects the nearest point – crosshair plus value and date
 * above the plot; without a selection the latest point is shown (`readout="hover"`: nothing, for
 * places that show the latest value already). `bars` draws one bar per value from zero – for
 * daily amounts like steps, where the size matters more than the trend.
 */
export function LineChart({
  points,
  unit,
  precision,
  locale,
  height = 220,
  readout = "always",
  bars = false,
  daily = bars,
}: {
  points: ChartPoint[];
  unit: string;
  precision: number;
  locale: string;
  height?: number;
  readout?: "always" | "hover";
  bars?: boolean;
  /** Points stand for whole days (or weeks): the readout shows the date without a time. Default: with `bars`. */
  daily?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hoverId, setHoverId] = useState<string | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Bars start at zero, so their height compares the amounts
  const scale = niceScale(bars ? [0, ...points.map((p) => p.v)] : points.map((p) => p.v));
  const t0 = points[0]?.t ?? 0;
  const t1 = points.at(-1)?.t ?? 1;
  const plotWidth = Math.max(width - AXIS_WIDTH, 1);
  const x = (t: number) => AXIS_WIDTH + (t1 === t0 ? plotWidth / 2 : PAD + ((t - t0) / (t1 - t0)) * (plotWidth - 2 * PAD));
  const y = (v: number) => PAD + (1 - (v - scale.min) / (scale.max - scale.min)) * (height - 2 * PAD);
  const xy = points.map((p) => ({ ...p, x: x(p.t), y: y(p.v) }));
  const hovered = xy.find((p) => p.id === hoverId);
  const selected = hovered ?? (readout === "always" ? xy.at(-1) : undefined);

  const number = (v: number, digits: number) =>
    new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);
  const tickDigits = Math.max(0, ...scale.ticks.map((t) => (String(t).split(".")[1] ?? "").length));
  const shortDate = (t: number) => new Date(t).toLocaleDateString(locale, { day: "2-digit", month: "2-digit", year: "2-digit" });

  function onMove(e: PointerEvent<SVGSVGElement>) {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    let best = xy[0];
    for (const p of xy) if (best && Math.abs(p.x - px) < Math.abs(best.x - px)) best = p;
    if (best) setHoverId(best.id);
  }

  return (
    <div className="space-y-2">
      {readout === "hover" && !selected && <p className="text-xl" aria-hidden="true">&nbsp;</p>}
      {selected && (
        <p className="flex items-baseline gap-2" aria-live="polite">
          <span className="text-xl font-bold tabular-nums">
            {number(selected.v, precision)}
            {unit && ` ${unit}`}
          </span>
          <span className="text-sm text-stone-500">
            {/* Daily amounts have no time of day */}
            {new Date(selected.t).toLocaleString(locale, daily ? { weekday: "short", dateStyle: undefined, day: "2-digit", month: "2-digit", year: "numeric" } : { dateStyle: "medium", timeStyle: "short" })}
          </span>
        </p>
      )}
      <div ref={box}>
        {width > 0 && (
          <svg
            width={width}
            height={height}
            role="img"
            className="block touch-none"
            onPointerMove={onMove}
            onPointerDown={onMove}
            onPointerLeave={() => setHoverId(null)}
          >
            {scale.ticks.map((tick) => (
              <g key={tick}>
                <line x1={AXIS_WIDTH} x2={width} y1={y(tick)} y2={y(tick)} className="stroke-stone-200 dark:stroke-stone-800" />
                <text
                  x={AXIS_WIDTH - 8}
                  y={y(tick)}
                  textAnchor="end"
                  dominantBaseline="middle"
                  className="fill-stone-500 text-[11px] tabular-nums"
                >
                  {number(tick, tickDigits)}
                </text>
              </g>
            ))}
            {selected && (
              <line x1={selected.x} x2={selected.x} y1={0} y2={height} className="stroke-stone-400 dark:stroke-stone-600" strokeDasharray="3 3" />
            )}
            {bars &&
              xy.map((p) => {
                const barWidth = Math.max(2, Math.min(16, ((plotWidth - 2 * PAD) / Math.max(points.length, 1)) * 0.7));
                const top = Math.min(p.y, y(scale.min) - 1);
                return (
                  <rect
                    key={`bar-${p.id}`}
                    x={p.x - barWidth / 2}
                    y={top}
                    width={barWidth}
                    height={y(scale.min) - top}
                    rx={Math.min(4, barWidth / 2)}
                    fill={SERIES_COLOR}
                    opacity={selected && p.id !== selected.id && hovered ? 0.55 : 1}
                  />
                );
              })}
            {!bars && <polyline
              points={xy.map((p) => `${p.x},${p.y}`).join(" ")}
              fill="none"
              stroke={SERIES_COLOR}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />}
            {xy
              .filter((p) => !bars && (xy.length <= 60 || p.id === selected?.id))
              .map((p) => (
                <circle
                  key={p.id}
                  cx={p.x}
                  cy={p.y}
                  r={p.id === selected?.id ? 5 : 4}
                  fill={SERIES_COLOR}
                  strokeWidth={2}
                  // ring in the card colour separates the dot from the line
                  className="stroke-white dark:stroke-stone-900"
                />
              ))}
          </svg>
        )}
      </div>
      {points.length > 1 && (
        <div className="flex justify-between text-[11px] text-stone-500" style={{ paddingLeft: AXIS_WIDTH }}>
          <span>{shortDate(t0)}</span>
          <span>{shortDate(t1)}</span>
        </div>
      )}
    </div>
  );
}
