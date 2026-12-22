import { FAVOURITES_MAX } from "@/lib/dls/limits";
import { SITE_URL } from "@/lib/site";

export const dynamic = "force-static";

const q = (name: string, description: string, schema: object, required = false) => ({ name, in: "query", description, required, schema });
const str = { type: "string" };
const int = { type: "integer" };
const json = (schema: object) => ({ "application/json": { schema } });
const errors = (...codes: number[]) =>
  Object.fromEntries(codes.map((c) => [c, { description: { 400: "Invalid id", 404: "Not found", 429: "Too many requests. See Retry-After.", 500: "Server error" }[c], content: { "application/problem+json": { schema: { $ref: "#/components/schemas/Problem" } } } }]));
const items = { type: "object", properties: { items: { type: "array", items: { $ref: "#/components/schemas/Player" } } } };
const ids = q("ids", `Comma-separated player ids, up to ${FAVOURITES_MAX}`, str, true);

/** The public, read-only part of the API. Everything else serves the site itself and may change. */
const doc = {
  openapi: "3.1.0",
  info: { title: "DLS Builder API", version: "1.0.0", description: "Read-only Dream League Soccer player data. No key needed. Fan-made; not affiliated with First Touch Games." },
  servers: [{ url: SITE_URL }],
  security: [],
  paths: {
    "/api/players": {
      get: {
        operationId: "listPlayers",
        summary: "Filter and sort player cards",
        parameters: [
          q("q", "Name, club or nation. Accents are optional", str),
          q("pos", "Primary positions, comma-separated, for example CB,LB", str),
          q("canPlay", "Primary or secondary position, comma-separated", str),
          q("team", "Club names, comma-separated", str),
          q("country", "Nations, comma-separated", str),
          q("card", "Card types, comma-separated", str),
          q("foot", "Preferred foot", { type: "string", enum: ["Left", "Right", "Both"] }),
          ...["ovr", "height", "age"].flatMap((k) => [q(`${k}Min`, `Lowest ${k}`, int), q(`${k}Max`, `Highest ${k}`, int)]),
          q("sort", "ovr, potential (overall when fully developed), total, a stat key such as spe, height, age, name or newest", str),
          q("dir", "Sort direction", { type: "string", enum: ["asc", "desc"] }),
          q("page", "Page number, from 1", { type: "integer", minimum: 1 }),
          q("limit", "Cards per page", { type: "integer", minimum: 1 }),
        ],
        responses: { 200: { description: "One page of cards", content: json({ type: "object", properties: { items: items.properties.items, total: int, page: int, limit: int } }) }, ...errors(429, 500) },
      },
    },
    "/api/players/{id}": {
      get: {
        operationId: "getPlayer",
        summary: "One card with its history across game versions",
        parameters: [{ name: "id", in: "path", required: true, schema: int }],
        responses: { 200: { description: "The card", content: json({ type: "object", properties: { player: { $ref: "#/components/schemas/Player" }, versions: { type: "array", items: { type: "object" } } } }) }, ...errors(400, 404, 429, 500) },
      },
    },
    "/api/players/batch": { get: { operationId: "getPlayers", summary: "Several cards by id. Unknown ids are left out", parameters: [ids], responses: { 200: { description: "The cards", content: json(items) }, ...errors(429, 500) } } },
    "/api/search": {
      get: { operationId: "searchPlayers", summary: "Quick lookup, best match first", parameters: [q("q", "At least two characters", { type: "string", minLength: 2 }, true), q("pos", "One position", str)], responses: { 200: { description: "Matches", content: json(items) }, ...errors(429, 500) } },
    },
    "/api/facets": { get: { operationId: "getFacets", summary: "Clubs, nations and card types with how many cards each has", responses: { 200: { description: "Counts", content: json({ type: "object" }) }, ...errors(500) } } },
  },
  components: {
    schemas: {
      Player: {
        type: "object",
        properties: {
          id: int, display_name: str, final_ovr: { type: "integer", description: "Overall as shown in the game" }, ovr_exact: { type: ["number", "string", "null"], description: "Overall before rounding" },
          pos: str, sec_pos: { type: ["string", "null"] }, team_name: { type: ["string", "null"] }, country: { type: ["string", "null"] }, card_type: str, year: { type: ["integer", "string", "null"] },
          height: { type: ["integer", "null"] }, foot: { type: ["string", "null"] }, stats: { type: "object", additionalProperties: true },
        },
        additionalProperties: true,
      },
      Problem: { type: "object", description: "RFC 9457 problem details", properties: { type: str, title: str, status: int, detail: str, error: str } },
    },
  },
};

export const GET = () => Response.json(doc, { headers: { "Access-Control-Allow-Origin": "*" } });
