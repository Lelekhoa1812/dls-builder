import { ImageResponse } from "next/og";
import { toId } from "@/lib/ids";
import { getPlayer } from "@/lib/server/players";
import { CARD_TYPES, statValue } from "@/lib/dls/stats";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Player card";

const BAND = (v: number) => (v >= 90 ? "#38d9ea" : v >= 80 ? "#4fd67f" : v >= 70 ? "#f1d14b" : v >= 60 ? "#f59b40" : "#ef5a50");

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const id = toId((await params).id);
  const p = id ? await getPlayer(id) : null;
  if (!p) return new ImageResponse(<div style={{ display: "flex", width: "100%", height: "100%", background: "#090d0b" }} />, size);
  const tone = p.card_type === "normal" ? "#151d19" : (CARD_TYPES[p.card_type]?.tone ?? "#151d19");
  const gk = p.pos === "GK";
  const s = p.stats as Record<string, number>;
  const stats: [string, string][] = gk
    ? [["SPE", "spe"], ["ACC", "acc"], ["GKR", "gkr"], ["STR", "str"], ["CON", "con"], ["PAS", "pas"], ["GKH", "gkh"], ["TAC", "tac"]]
    : [["SPE", "spe"], ["ACC", "acc"], ["STA", "sta"], ["STR", "str"], ["CON", "con"], ["PAS", "pas"], ["SHO", "sho"], ["TAC", "tac"]];
  return new ImageResponse(
    (
      <div style={{ display: "flex", width: "100%", height: "100%", background: `linear-gradient(135deg, ${tone} 0%, #090d0b 70%)`, color: "#e8f0eb", padding: 56, fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
          <div style={{ display: "flex", alignItems: "flex-end", gap: 24 }}>
            <div style={{ display: "flex", fontSize: 168, fontWeight: 800, lineHeight: 1, color: BAND(p.final_ovr) }}>{p.final_ovr}</div>
            <div style={{ display: "flex", flexDirection: "column", paddingBottom: 18 }}>
              <div style={{ display: "flex", fontSize: 44, fontWeight: 700 }}>{p.pos}</div>
              <div style={{ display: "flex", fontSize: 26, color: "#a3b5aa" }}>{`${Number(p.ovr_exact ?? p.final_ovr).toFixed(1)} exact`}</div>
            </div>
          </div>
          <div style={{ display: "flex", fontSize: 76, fontWeight: 800, textTransform: "uppercase", marginTop: 12, lineHeight: 1 }}>{p.display_name}</div>
          <div style={{ display: "flex", fontSize: 28, color: "#a3b5aa", marginTop: 12 }}>{[p.team_name, p.country, p.year].filter(Boolean).join(" · ")}</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 14, marginTop: "auto", width: 640 }}>
            {stats.map(([label, k]) => {
              const v = statValue(s[k]);
              return (
                <div key={label} style={{ display: "flex", flexDirection: "column", alignItems: "center", width: 140, padding: "10px 0", background: "rgba(0,0,0,0.35)", borderRadius: 12 }}>
                  <div style={{ display: "flex", fontSize: 20, color: "#a3b5aa" }}>{label}</div>
                  <div style={{ display: "flex", fontSize: 44, fontWeight: 800, color: BAND(v) }}>{Math.round(v)}</div>
                </div>
              );
            })}
          </div>
        </div>
        <div style={{ display: "flex", position: "absolute", top: 40, right: 56, fontSize: 26, fontWeight: 800, color: "#c9f23e", letterSpacing: 2 }}>DLS BUILDER</div>
      </div>
    ),
    size,
  );
}
