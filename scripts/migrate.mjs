// Applies db/schema.sql only (idempotent). Use `pnpm db:migrate`; db:seed also applies it.
import { neon } from "@neondatabase/serverless";
import { readFileSync } from "node:fs";
const env = readFileSync(".env", "utf8");
const pick = (k) => env.match(new RegExp(`^${k}=(.*)$`, "m"))?.[1]?.replace(/^["']|["']$/g, "");
const url = process.env.DATABASE_URL ?? pick("DATABASE_URL") ?? pick("NEON_POSTGRES_URL");
const sql = neon(url);
for (const stmt of readFileSync("db/schema.sql", "utf8").split(/;\s*\n/).map((s) => s.trim()).filter(Boolean)) {
  await sql.query(stmt);
}
console.log("schema applied");
