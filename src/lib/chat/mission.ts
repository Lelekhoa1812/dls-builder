export type Mission = { goal: string; criteria: string[]; status: "active" | "needs_user" | "satisfied"; notes?: string; updatedAt: number };
const KEY = "dls:ai-mission:v1";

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
