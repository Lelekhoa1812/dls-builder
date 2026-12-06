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

export type SessionUser = { id: number; username: string; isAdmin: boolean };

const isAdmin = (username: string) =>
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
  (await cookies()).set(COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", expires });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await query(`delete from sessions where token_hash = $1`, [tokenHash(token)]).catch(() => {});
  jar.delete(COOKIE);
}

/** The signed-in user, or null. Never throws: guests are the normal case. */
export async function currentUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const rows = await query<{ id: string; username: string }>(
    `select u.id::int as id, u.username from sessions s join users u on u.id = s.user_id
     where s.token_hash = $1 and s.expires_at > now()`,
    [tokenHash(token)],
  ).catch(() => []);
  const r = rows[0];
  return r ? { id: Number(r.id), username: r.username, isAdmin: isAdmin(r.username) } : null;
}
