import { createHmac, randomBytes, randomInt, scryptSync, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * The passcode in front of a self-hosted copy of the site. It is on only when SITE_PASSCODE is set. One process on one
 * machine serves it, so the state is a small private file: no database change, and deleting the file goes back to SITE_PASSCODE.
 */
export const GATE_COOKIE = "dls_gate";
export const CODE_LENGTH = 8;
export const REMEMBER_SECONDS = 180 * 86400;
const VISIT_SECONDS = 12 * 3600;
const PENDING_MS = 30 * 60_000;

type Secret = { salt: string; hash: string };
type Pending = Secret & { expires: number };
type State = { key: string; version: number; code?: Secret; pending?: Pending[] };
/** Emailed codes still waiting. Several are kept, so someone else asking again does not cancel the one the owner holds. */
const waiting = (s: State) => ([] as Pending[]).concat(s.pending ?? []).filter((p) => Date.now() < p.expires);

export const gateEnabled = () => !!process.env.SITE_PASSCODE;
const file = () => process.env.SITE_GATE_FILE || join(/* turbopackIgnore: true */ process.cwd(), ".data", "gate.json");

function save(s: State) {
  mkdirSync(dirname(file()), { recursive: true });
  const tmp = `${file()}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(s), { mode: 0o600 });
  renameSync(tmp, file());
}

function load(): State {
  try {
    return JSON.parse(readFileSync(file(), "utf8")) as State;
  } catch (e) {
    // Only a missing file starts afresh: overwriting an unreadable one would bring the first passcode back.
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    const fresh: State = { key: randomBytes(32).toString("hex"), version: 1 };
    save(fresh);
    return fresh;
  }
}

const seal = (code: string): Secret => {
  const salt = randomBytes(16).toString("hex");
  return { salt, hash: scryptSync(code, salt, 32).toString("hex") };
};
const same = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);
const opens = (code: string, s: Secret) => same(scryptSync(code, s.salt, 32), Buffer.from(s.hash, "hex"));

/** True when `code` opens the gate. Using an emailed code makes it the passcode and signs every other device out. */
export function checkCode(code: string): boolean {
  if (!new RegExp(`^\\d{${CODE_LENGTH}}$`).test(code)) return false;
  const s = load();
  const hit = waiting(s).find((p) => opens(code, p));
  if (hit) {
    save({ key: s.key, version: s.version + 1, code: { salt: hit.salt, hash: hit.hash } });
    return true;
  }
  return s.code ? opens(code, s.code) : same(Buffer.from(code), Buffer.from(process.env.SITE_PASSCODE ?? ""));
}

const sign = (key: string, text: string) => createHmac("sha256", key).update(text).digest("base64url");

export function issueToken(remember: boolean, now = Date.now()) {
  const s = load();
  const body = `${s.version}.${Math.floor(now / 1000) + (remember ? REMEMBER_SECONDS : VISIT_SECONDS)}`;
  return `${body}.${sign(s.key, body)}`;
}

export function validToken(token: string | undefined, now = Date.now()) {
  const [version, expires, mac] = (token ?? "").split(".");
  if (!mac) return false;
  const s = load();
  return Number(version) === s.version && Number(expires) * 1000 > now && same(Buffer.from(mac), Buffer.from(sign(s.key, `${version}.${expires}`)));
}

/**
 * A new random code to send by email. It is kept only once `send` succeeds, and the old passcode works until the new one
 * is used, so nobody can lock the owner out by asking for resets.
 */
export async function startReset(send: (code: string) => Promise<void>) {
  const code = String(randomInt(0, 10 ** CODE_LENGTH)).padStart(CODE_LENGTH, "0");
  await send(code);
  const s = load();
  save({ ...s, pending: [...waiting(s).slice(-2), { ...seal(code), expires: Date.now() + PENDING_MS }] });
}
