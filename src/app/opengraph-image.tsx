import { ImageResponse } from "next/og";

export const alt = "DLS Builder: Dream League Soccer player database and squad builder";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Share preview for every page without one of its own. */
export default function Image() {
  const line = "2px solid rgba(240,255,245,0.35)";
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: "#090d0b", color: "#e8f0eb", fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", padding: "0 72px", width: 760 }}>
          <div style={{ fontSize: 100, fontWeight: 700, letterSpacing: -2 }}>DLS Builder</div>
          <div style={{ fontSize: 38, marginTop: 20, color: "#a3b5aa", lineHeight: 1.35 }}>Every Dream League Soccer card, and a real pitch to build your squad on.</div>
          <div style={{ width: 120, height: 10, borderRadius: 5, marginTop: 44, background: "#c9f23e" }} />
        </div>
        <div style={{ display: "flex", flex: 1, background: "#123a22", position: "relative", alignItems: "center", justifyContent: "center" }}>
          <div style={{ position: "absolute", left: 40, right: 40, top: 40, bottom: 40, border: line, display: "flex" }} />
          <div style={{ position: "absolute", left: 40, right: 40, top: 314, height: 2, background: "rgba(240,255,245,0.35)", display: "flex" }} />
          <div style={{ width: 150, height: 150, borderRadius: 75, border: line, display: "flex" }} />
          <div style={{ position: "absolute", left: 130, right: 130, top: 40, height: 100, border: line, display: "flex" }} />
          <div style={{ position: "absolute", left: 130, right: 130, bottom: 40, height: 100, border: line, display: "flex" }} />
        </div>
      </div>
    ),
    size,
  );
}
