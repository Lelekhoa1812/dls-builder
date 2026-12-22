/* Mirrors DLS team crests and player photos into the Neon `media` bucket.
 * Usage: pnpm media:mirror [--only teams|players] [--limit N]
 * Resumable: objects that already exist in the bucket are skipped (HeadObject). */
import "dotenv/config";
import { HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { neon } from "@neondatabase/serverless";

const BUCKET = "media";
const CONCURRENCY = 12;
const REQUESTS_PER_SECOND_PER_HOST = 20;
const MIN_GAP_MS = 1000 / REQUESTS_PER_SECOND_PER_HOST;
const RETRIES = 2; // retries after the first attempt
const FETCH_TIMEOUT_MS = 30_000;
const PROGRESS_EVERY = 200;
const IMMUTABLE_CACHE = "public, max-age=31536000, immutable";

const TEAM_URL = (id: number) => `https://media.dls-hung1001.io.vn/teams/team-${id}`;
const PLAYER_URLS = (id: number) => [
  `https://cdn.sakibpro.com/assets/photos/dls27/${id}.webp`,
  `https://cdn.sakibpro.com/assets/photos/dls26/${id}.webp`,
];

type Only = "teams" | "players";
type Args = { only: Only | null; limit: number | null };
type Stats = {
  label: string;
  total: number;
  processed: number;
  uploaded: number;
  skipped: number;
  missing: number;
  failed: number;
  bytes: number;
  failures: string[];
  startedAt: number;
};
type Remote = { kind: "image"; body: Buffer; contentType: string } | { kind: "missing" };

class FatalStorageError extends Error {}

function parseArgs(argv: string[]): Args {
  const args: Args = { only: null, limit: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--only") {
      const v = argv[++i];
      if (v !== "teams" && v !== "players") throw new Error("--only must be 'teams' or 'players'");
      args.only = v;
    } else if (a === "--limit") {
      const n = Number(argv[++i]);
      if (!Number.isInteger(n) || n <= 0) throw new Error("--limit must be a positive integer");
      args.limit = n;
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }
  return args;
}

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set in .env`);
  return v;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const s3 = new S3Client({
  endpoint: required("AWS_ENDPOINT_URL_S3").replace(/\/$/, ""),
  region: required("AWS_REGION"),
  forcePathStyle: true,
  credentials: {
    accessKeyId: required("AWS_ACCESS_KEY_ID"),
    secretAccessKey: required("AWS_SECRET_ACCESS_KEY"),
  },
});

// Per-host spacing: each reservation takes the next free slot, so no host sees more than ~20 req/s.
const nextSlot = new Map<string, number>();
async function throttle(url: string) {
  const host = new URL(url).host;
  const now = Date.now();
  const at = Math.max(now, nextSlot.get(host) ?? 0);
  nextSlot.set(host, at + MIN_GAP_MS);
  if (at > now) await sleep(at - now);
}

async function fetchRemote(url: string): Promise<Remote> {
  let lastErr: unknown = null;
  for (let attempt = 0; attempt <= RETRIES; attempt++) {
    if (attempt > 0) await sleep(500 * 2 ** (attempt - 1)); // 500ms, then 1000ms
    await throttle(url);
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": "dls-media-mirror/1.0" },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (res.status === 429 || res.status >= 500) {
        lastErr = new Error(`HTTP ${res.status}`);
        await res.arrayBuffer().catch(() => undefined);
        continue;
      }
      if (res.status !== 200) {
        await res.arrayBuffer().catch(() => undefined);
        // Only "not there" means missing. A refusal (401, 403) is a failure worth seeing.
        if (res.status !== 404 && res.status !== 410) throw new Error(`HTTP ${res.status}`);
        return { kind: "missing" };
      }
      const contentType = res.headers.get("content-type") ?? "";
      const body = Buffer.from(await res.arrayBuffer());
      if (!contentType.startsWith("image/")) return { kind: "missing" };
      return { kind: "image", body, contentType };
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`${url}: ${lastErr instanceof Error ? lastErr.message : String(lastErr)}`);
}

async function exists(key: string): Promise<boolean> {
  try {
    await s3.send(new HeadObjectCommand({ Bucket: BUCKET, Key: key }));
    return true;
  } catch (e: any) {
    if (e?.$metadata?.httpStatusCode === 404 || e?.name === "NotFound") return false;
    throw e;
  }
}

async function put(key: string, body: Buffer, contentType: string, cacheControl: string) {
  try {
    await s3.send(new PutObjectCommand({ Bucket: BUCKET, Key: key, Body: body, ContentType: contentType, CacheControl: cacheControl }));
  } catch (e: any) {
    const status: number | undefined = e?.$metadata?.httpStatusCode;
    const name: string = e?.name ?? "";
    const msg: string = e?.message ?? String(e);
    if (status === 507 || status === 413 || /quota|storage|toolarge|insufficient/i.test(`${name} ${msg}`)) {
      throw new FatalStorageError(`${name || "Error"}: ${msg} (HTTP ${status ?? "n/a"})`);
    }
    throw e;
  }
}

const newStats = (label: string, total: number): Stats => ({
  label, total, processed: 0, uploaded: 0, skipped: 0, missing: 0, failed: 0, bytes: 0, failures: [], startedAt: Date.now(),
});

function progress(st: Stats) {
  if (st.processed % PROGRESS_EVERY !== 0 && st.processed !== st.total) return;
  const secs = ((Date.now() - st.startedAt) / 1000).toFixed(1);
  console.log(`[${st.label}] ${st.processed}/${st.total} uploaded=${st.uploaded} skipped=${st.skipped} missing=${st.missing} failed=${st.failed} elapsed=${secs}s`);
}

function recordFailure(st: Stats, id: number, e: unknown) {
  st.failed++;
  if (st.failures.length < 50) st.failures.push(`${id}: ${e instanceof Error ? e.message : String(e)}`);
}

async function mirrorTeam(id: number, st: Stats) {
  const key = `teams/${id}.png`;
  if (await exists(key)) return void st.skipped++;
  const r = await fetchRemote(TEAM_URL(id));
  if (r.kind === "missing") return void st.missing++;
  await put(key, r.body, r.contentType, IMMUTABLE_CACHE);
  st.uploaded++;
  st.bytes += r.body.length;
}

async function mirrorPlayer(id: number, st: Stats) {
  const key = `players/${id}.webp`;
  if (await exists(key)) return void st.skipped++;
  let found: Remote | null = null;
  let transient: unknown = null;
  for (const url of PLAYER_URLS(id)) {
    try {
      const r = await fetchRemote(url);
      if (r.kind === "image") {
        found = r;
        break;
      }
    } catch (e) {
      transient ??= e;
    }
  }
  if (found?.kind === "image") {
    await put(key, found.body, "image/webp", IMMUTABLE_CACHE);
    st.uploaded++;
    st.bytes += found.body.length;
  } else if (transient) {
    throw transient;
  } else {
    st.missing++;
  }
}

async function runCategory(ids: number[], st: Stats, fatal: { error: FatalStorageError | null }, work: (id: number, st: Stats) => Promise<void>) {
  let next = 0;
  const worker = async () => {
    while (!fatal.error && next < ids.length) {
      const id = ids[next++];
      try {
        await work(id, st);
      } catch (e) {
        if (e instanceof FatalStorageError) {
          fatal.error = e;
          return;
        }
        recordFailure(st, id, e);
      }
      st.processed++;
      progress(st);
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
}

const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`;

function printSummary(st: Stats) {
  const secs = ((Date.now() - st.startedAt) / 1000).toFixed(1);
  console.log(`\n== ${st.label} summary ==`);
  console.log(`total=${st.total} processed=${st.processed} uploaded=${st.uploaded} skipped=${st.skipped} missing=${st.missing} failed=${st.failed}`);
  console.log(`bytes uploaded=${st.bytes} (${mb(st.bytes)}) elapsed=${secs}s`);
  if (st.failures.length) {
    console.log(`failures (first ${st.failures.length}):`);
    for (const f of st.failures) console.log(`  ${f}`);
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const fatal: { error: FatalStorageError | null } = { error: null };
  const runStart = Date.now();

  await s3.send(new PutObjectCommand({ Bucket: BUCKET, Key: "health.txt", Body: "ok", ContentType: "text/plain", CacheControl: "no-cache" }));
  console.log("health.txt uploaded");

  const dbUrl = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
  if (!dbUrl) throw new Error("DATABASE_URL is not set in .env");
  const sql = neon(dbUrl, { fullResults: false });

  const summaries: Stats[] = [];

  if (args.only !== "players") {
    const rows = (await sql`SELECT id FROM teams ORDER BY id`) as { id: number }[];
    const ids = rows.map((r) => Number(r.id)).slice(0, args.limit ?? undefined);
    const st = newStats("teams", ids.length);
    console.log(`mirroring ${ids.length} team crests`);
    await runCategory(ids, st, fatal, mirrorTeam);
    summaries.push(st);
    printSummary(st);
  }

  if (!fatal.error && args.only !== "teams") {
    const rows = (await sql`SELECT id FROM players WHERE has_photo AND NOT COALESCE(hidden, false) ORDER BY final_ovr DESC NULLS LAST, id`) as { id: number }[];
    const ids = rows.map((r) => Number(r.id)).slice(0, args.limit ?? undefined);
    const st = newStats("players", ids.length);
    console.log(`mirroring ${ids.length} player photos`);
    await runCategory(ids, st, fatal, mirrorPlayer);
    summaries.push(st);
    printSummary(st);
  }

  const totals = summaries.reduce(
    (acc, s) => ({ uploaded: acc.uploaded + s.uploaded, skipped: acc.skipped + s.skipped, missing: acc.missing + s.missing, failed: acc.failed + s.failed, bytes: acc.bytes + s.bytes }),
    { uploaded: 0, skipped: 0, missing: 0, failed: 0, bytes: 0 },
  );
  console.log(`\n== overall ==`);
  console.log(`uploaded=${totals.uploaded} skipped=${totals.skipped} missing=${totals.missing} failed=${totals.failed} bytes=${totals.bytes} (${mb(totals.bytes)}) elapsed=${((Date.now() - runStart) / 1000).toFixed(1)}s`);

  if (fatal.error) {
    throw fatal.error;
  }
  const attempted = totals.uploaded + totals.missing + totals.failed;
  if (totals.failed > 20 && totals.failed > attempted * 0.05) throw new Error(`${totals.failed} of ${attempted} downloads failed`);
}

main().catch((e) => {
  console.error(`FATAL: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
