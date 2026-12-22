import "server-only";

export type Verdict = { kind: "ok" } | { kind: "hold"; reason: string } | { kind: "reject"; reason: string };

const LINK = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|io|gg|me|xyz|ru|cn|top|vip|shop)\b)/i;
const CONTACT = /(@[a-z0-9_.]{3,}|\b\d{9,}\b|telegram|whatsapp|discord\.gg)/i;

/**
 * Cheap, deterministic first line of defence. Obvious junk is rejected outright; anything that
 * looks like promotion (links, contact details) is held for a moderator instead of published.
 */
export function screenReview(text: string): Verdict {
  const t = text.trim();
  if (/(.)\1{9,}/.test(t)) return { kind: "reject", reason: "That looks like repeated characters. Please write a real review." };
  const letters = t.replace(/[^A-Za-z]/g, "");
  if (letters.length > 24 && letters.replace(/[^A-Z]/g, "").length / letters.length > 0.7)
    return { kind: "reject", reason: "Please turn off caps lock and try again." };
  const words = t.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length >= 8 && new Set(words).size / words.length < 0.35) return { kind: "reject", reason: "That review repeats the same words. Say a little more about how the card plays." };
  if (LINK.test(t) || CONTACT.test(t)) return { kind: "hold", reason: "links or contact details" };
  return { kind: "ok" };
}

/** Squad and display names are too short to hold for review: junk and promotion are simply refused. Null when the name is fine. */
export function nameProblem(name: string): string | null {
  if (/(.)\1{5,}/u.test(name)) return "That name repeats one character. Please pick another.";
  if (LINK.test(name) || CONTACT.test(name)) return "Names can't include links or contact details.";
  return null;
}

/** Distinct reports at which a review is hidden pending moderator review. */
export const REPORT_HIDE_THRESHOLD = 3;
