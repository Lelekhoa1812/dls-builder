import { STAT_LABELS, type StatKey } from "@/lib/dls/stats";

/** Octagon radar on the 0–100 scale. Optional second series for comparisons. */
export function StatRadar({ series, keys, size = 260 }: { series: { values: Partial<Record<StatKey, number>>; color: string; label: string }[]; keys: StatKey[]; size?: number }) {
  const c = size / 2;
  const r = c - 34;
  const pt = (i: number, v: number) => {
    const a = (Math.PI * 2 * i) / keys.length - Math.PI / 2;
    return [c + Math.cos(a) * r * (v / 100), c + Math.sin(a) * r * (v / 100)];
  };
  const ring = (v: number) => keys.map((_, i) => pt(i, v).join(",")).join(" ");
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="h-auto w-full max-w-[300px]" role="img" aria-label={`Attribute radar: ${series.map((s) => s.label).join(" vs ")}`}>
      {[25, 50, 75, 100].map((v) => (
        <polygon key={v} points={ring(v)} fill="none" stroke="var(--line-strong)" strokeWidth={v === 100 ? 1.2 : 0.8} />
      ))}
      {keys.map((_, i) => {
        const [x, y] = pt(i, 100);
        return <line key={i} x1={c} y1={c} x2={x} y2={y} stroke="var(--line)" />;
      })}
      {series.map((s) => (
        <polygon key={s.label} points={keys.map((k, i) => pt(i, s.values[k] ?? 0).join(",")).join(" ")} fill={s.color} fillOpacity={0.18} stroke={s.color} strokeWidth={2} strokeLinejoin="round" />
      ))}
      {keys.map((k, i) => {
        const [x, y] = pt(i, 122);
        return (
          <text key={k} x={x} y={y} textAnchor="middle" dominantBaseline="middle" className="fill-[var(--ink-2)] text-[11px] font-semibold">
            {STAT_LABELS[k].short}
          </text>
        );
      })}
    </svg>
  );
}
