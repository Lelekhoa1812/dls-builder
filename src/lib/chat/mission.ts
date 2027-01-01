export type Mission = { goal: string; criteria: string[]; status: "active" | "needs_user" | "satisfied"; notes?: string; updatedAt: number };
const KEY = "dls:ai-mission:v1";

/** The model sometimes types the mission status into its reply; that line is for the app, not the reader. */
export const stripStatus = (text: string) => text.replace(/^[ \t]*[*_]*status\s*:[\s*_`]*(active|needs_user|satisfied)[*_`.]*[ \t]*$/gim, "").trimEnd();

export function loadMission(): Mission | null {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? "null") as Mission | null;
    return d && typeof d.goal === "string" ? d : null;
  } catch {
    return null;
  }
}
export function saveMission(m: Mission | null) {
  try {
    if (!m) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(m));
  } catch {}
}
export const missionLine = (m: Mission | null) =>
  m ? `mission (${m.status}): ${m.goal}${m.criteria.length ? ` | criteria: ${m.criteria.join("; ")}` : ""}${m.notes ? ` | notes: ${m.notes}` : ""}` : "mission: none yet";
