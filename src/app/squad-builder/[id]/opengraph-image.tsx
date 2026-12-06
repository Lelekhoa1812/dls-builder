import { ImageResponse } from "next/og";
import { getSavedSquad } from "@/lib/server/squads";
import { getPlayersByIds } from "@/lib/server/players";
import { FORMATIONS } from "@/lib/dls/formations";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Dream League Soccer squad";

const BAND = (v: number) => (v >= 90 ? "#38d9ea" : v >= 80 ? "#4fd67f" : v >= 70 ? "#f1d14b" : v >= 60 ? "#f59b40" : "#ef5a50");
const PITCH = { w: 520, h: 560 };

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const id = (await params).id;
  const s = /^[a-z0-9]{6,12}$/.test(id) ? await getSavedSquad(id) : null;
  const bg = "#090d0b";
  if (!s) return new ImageResponse(<div style={{ display: "flex", width: "100%", height: "100%", background: bg }} />, size);
  const slots = FORMATIONS[s.formation] ?? [];
  const ids = s.payload.slots.filter((x): x is number => !!x);
  const players = await getPlayersByIds(ids);
  const byId = new Map(players.map((p) => [p.id, p]));
  const placed = slots.map((slot, i) => ({ slot, p: s.payload.slots[i] ? byId.get(s.payload.slots[i]!) ?? null : null }));
  const rated = placed.filter((x) => x.p);
  const avg = rated.length ? rated.reduce((a, x) => a + Number(x.p!.ovr_exact ?? x.p!.final_ovr), 0) / rated.length : null;
  const best = [...rated].sort((a, b) => b.p!.final_ovr - a.p!.final_ovr).slice(0, 3);

  return new ImageResponse(
    (
      <div style={{ display: "flex", width: "100%", height: "100%", background: bg, color: "#e8f0eb", padding: 48, fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", flexDirection: "column", flex: 1, paddingRight: 40 }}>
          <div style={{ display: "flex", fontSize: 26, fontWeight: 800, color: "#c9f23e", letterSpacing: 2 }}>DLS BUILDER</div>
          <div style={{ display: "flex", fontSize: 72, fontWeight: 800, textTransform: "uppercase", lineHeight: 1.02, marginTop: 28 }}>{s.name.slice(0, 40)}</div>
          <div style={{ display: "flex", fontSize: 30, color: "#a3b5aa", marginTop: 14 }}>{`${s.formation} formation`}</div>
          <div style={{ display: "flex", alignItems: "flex-end", gap: 16, marginTop: 36 }}>
            <div style={{ display: "flex", fontSize: 150, fontWeight: 800, lineHeight: 1, color: avg ? BAND(avg) : "#a3b5aa" }}>{avg ? avg.toFixed(1) : "–"}</div>
            <div style={{ display: "flex", fontSize: 28, color: "#a3b5aa", paddingBottom: 18 }}>average OVR</div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", marginTop: "auto", gap: 8 }}>
            {best.map(({ p }) => (
              <div key={p!.id} style={{ display: "flex", fontSize: 28, gap: 14 }}>
                <div style={{ display: "flex", fontWeight: 800, color: BAND(p!.final_ovr), width: 56 }}>{p!.final_ovr}</div>
                <div style={{ display: "flex", color: "#e8f0eb" }}>{p!.display_name}</div>
              </div>
            ))}
          </div>
        </div>
        <div style={{ display: "flex", position: "relative", width: PITCH.w, height: PITCH.h, alignSelf: "center", background: "#14301f", border: "3px solid #2f5b41", borderRadius: 18 }}>
          <div style={{ display: "flex", position: "absolute", left: 0, right: 0, top: PITCH.h / 2 - 1, height: 3, background: "#2f5b41" }} />
          {placed.map(({ slot, p }, i) => (
            <div
              key={i}
              style={{
                display: "flex", flexDirection: "column", alignItems: "center", position: "absolute", width: 110,
                left: (slot.x / 100) * PITCH.w - 55, top: ((100 - slot.y) / 100) * (PITCH.h - 70) + 8,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 46, height: 46, borderRadius: 23, background: p ? "#0b100d" : "transparent", border: `3px solid ${p ? BAND(p.final_ovr) : "#2f5b41"}`, fontSize: 21, fontWeight: 800, color: p ? BAND(p.final_ovr) : "#2f5b41" }}>
                {p ? p.final_ovr : slot.role.slice(0, 2)}
              </div>
              <div style={{ display: "flex", fontSize: 15, fontWeight: 700, marginTop: 3, color: "#e8f0eb" }}>{p ? p.display_name.split(" ").slice(-1)[0].slice(0, 12) : ""}</div>
            </div>
          ))}
        </div>
      </div>
    ),
    size,
  );
}
