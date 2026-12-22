import "server-only";
import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";
import { cookies } from "next/headers";
import { z } from "zod";
import { query } from "./db";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number, opts: { N: number }) => Promise<Buffer>;
const COOKIE = "dls_session";
const SESSION_DAYS = 30;
const N = 16384;

export const credentialsSchema = z.object({
  username: z.string().trim().regex(/^[A-Za-z0-9_.@+-]{3,64}$/, "Username: 3–64 letters, numbers or _ . @ + -"),
  password: z.string().min(8, "Password needs at least 8 characters").max(128),
});

/** New accounts only. An email would end up on show, so it is refused here; older accounts that have one can still sign in. */
export const signupSchema = credentialsSchema.extend({
  username: z.string().trim().regex(/^[A-Za-z0-9_.+-]{3,32}$/, "Username: 3–32 letters, numbers or _ . + - (not an email address)"),
});
export const displayNameSchema = z.string().trim().min(2, "Name needs at least 2 characters").max(32, "Name can be up to 32 characters")
  .regex(/^[\p{L}\p{N} _.'-]+$/u, "Use letters, numbers, spaces or _ . ' -");

/** `name` is the only one of these that may be shown to other people. */
export type SessionUser = { id: number; username: string; name: string; displayName: string | null; isAdmin: boolean };

/** The public name in SQL, for a query that joins users as `u`. Never a username that could be an email address. */
export const PUBLIC_NAME_SQL = `coalesce(u.display_name, case when u.username like '%@%' then 'Player ' || u.id else u.username end)`;

/** True when someone else already goes by this name, as a username or as a display name. */
export async function nameTaken(name: string, exceptUserId = 0) {
  const rows = await query(`select 1 from users where id <> $2 and (username_lc = lower($1) or lower(display_name) = lower($1)) limit 1`, [name, exceptUserId]);
  return rows.length > 0;
}

export const isAdmin = (username: string) =>
  (process.env.ADMIN_USERNAMES ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean).includes(username.toLowerCase());

export async function hashPassword(pw: string) {
  const salt = randomBytes(16);
  const hash = await scrypt(pw, salt, 32, { N });
  return `scrypt$${N}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export async function verifyPassword(pw: string, stored: string) {
  const [alg, n, salt, hash] = stored.split("$");
  if (alg !== "scrypt") return false;
  const expected = Buffer.from(hash, "base64");
  const actual = await scrypt(pw, Buffer.from(salt, "base64"), expected.length, { N: Number(n) });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

const tokenHash = (t: string) => createHash("sha256").update(t).digest("hex");

export async function startSession(userId: number) {
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5);
  await query(`insert into sessions (token_hash, user_id, expires_at) values ($1, $2, $3)`, [tokenHash(token), userId, expires]);
  // Sign-in is rare enough to tidy up on: nothing else removes sessions that ran out.
  await query(`delete from sessions where expires_at < now()`).catch(() => {});
  (await cookies()).set(COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", expires });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await query(`delete from sessions where token_hash = $1`, [tokenHash(token)]).catch(() => {});
  jar.delete(COOKIE);
}

/** Signs the user out on every device. With `keepCurrent`, this one stays signed in. */
export async function endAllSessions(userId: number, keepCurrent = false) {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  await query(`delete from sessions where user_id = $1 and token_hash <> $2`, [userId, keepCurrent && token ? tokenHash(token) : ""]);
  if (!keepCurrent) jar.delete(COOKIE);
}

/** The signed-in user, or null. Never throws: guests are the normal case. */
export async function currentUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const rows = await query<{ id: string; username: string; display_name: string | null; name: string }>(
    `select u.id::int as id, u.username, u.display_name, ${PUBLIC_NAME_SQL} as name from sessions s join users u on u.id = s.user_id
     where s.token_hash = $1 and s.expires_at > now()`,
    [tokenHash(token)],
  ).catch(() => []);
  const r = rows[0];
  return r ? { id: Number(r.id), username: r.username, name: r.name, displayName: r.display_name, isAdmin: isAdmin(r.username) } : null;
}
