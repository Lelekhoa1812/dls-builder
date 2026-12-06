import type { VersionSnapshot } from "@/lib/dls/types";

/** OVR across game versions, oldest → newest. Real data, so a line chart earns its place. */
export function OvrHistory({ versions }: { versions: VersionSnapshot[] }) {
  const pts = [...versions].reverse().filter((v) => v.final_ovr != null);
  if (pts.length < 2) return null;
  const W = 640, H = 160, P = 28;
  const vals = pts.map((p) => p.final_ovr as number);
  const lo = Math.min(...vals) - 2, hi = Math.max(...vals) + 2;
  const x = (i: number) => P + (i * (W - P * 2)) / (pts.length - 1);
  const y = (v: number) => H - P - ((v - lo) / (hi - lo)) * (H - P * 2);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(p.final_ovr as number)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`Overall rating across ${pts.length} game versions`}>
      <path d={d} fill="none" stroke="var(--accent)" strokeWidth={2.5} strokeLinejoin="round" />
      {pts.map((p, i) => (
        <g key={p.version_key}>
          <circle cx={x(i)} cy={y(p.final_ovr as number)} r={4} fill="var(--panel)" stroke="var(--accent)" strokeWidth={2} />
          <text x={x(i)} y={y(p.final_ovr as number) - 10} textAnchor="middle" className="fill-[var(--ink)] text-[12px] font-semibold">{p.final_ovr}</text>
          <text x={x(i)} y={H - 6} textAnchor="middle" className="fill-[var(--ink-3)] text-[10px]">{p.game.toUpperCase()}</text>
        </g>
      ))}
    </svg>
  );
}
