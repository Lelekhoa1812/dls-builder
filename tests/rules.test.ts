import { test } from "node:test";
import assert from "node:assert/strict";
import { serverToolInputs } from "../src/lib/chat/schemas";
import { filtersKey, parseFilters, type PlayerFilters } from "../src/lib/dls/filters";
import { buildWhere } from "../src/lib/server/players";

const base = parseFilters({});
const only = (f: Record<string, string>) => parseFilters(f);

test("anyOf is joined with OR, noneOf with NOT, and both sit under the plain filters", () => {
  const f: PlayerFilters = { ...only({ ovrMin: "80" }), anyOf: [only({ country: "Brazil" }), only({ team: "Arsenal" })], noneOf: [only({ pos: "GK" })] };
  const { where, params } = buildWhere(f);
  assert.match(where, /final_ovr >= \$1 and not retired and \(\(country = any\(\$2\)\) or \(\(team_name = any\(\$3/);
  assert.match(where, /not coalesce\(\(\(pos = any\(\$4\) \)\), false\)$/);
  assert.equal(params.length, 4);
  // Only the whole search hides retired cards: repeating it inside a group would undo retired: true.
  assert.equal(where.split("not retired").length, 2);
});

test("rules change the cache key", () => {
  const a = { ...base, anyOf: [only({ country: "Brazil" })] };
  const b = { ...base, anyOf: [only({ country: "France" })] };
  assert.notEqual(filtersKey(a), filtersKey(b));
  assert.notEqual(filtersKey(a), filtersKey(base));
});

test("a URL cannot set rules", () => {
  assert.equal((parseFilters(new URLSearchParams("anyOf=1&noneOf=x")) as PlayerFilters).anyOf, undefined);
});

test("the assistant's rules are checked: bad or empty groups are refused, one level of nesting works", () => {
  const ok = (v: unknown) => serverToolInputs.optimizeXi.safeParse(v).success;
  assert.ok(ok({ anyOf: [{ country: "Brazil" }, { team: ["Arsenal"] }] }));
  assert.ok(ok({ anyOf: '{"minStats":{"spe":90}}' }));
  assert.ok(ok({ allOf: [{ anyOf: [{ pos: ["CB"] }, { heightMin: 190 }] }, { noneOf: [{ foot: "Left" }] }] }));
  assert.ok(!ok({ anyOf: [{ nationality: "Brazil" }] }));
  assert.ok(!ok({ anyOf: [{}] }));
  assert.ok(!ok({ anyOf: [{ country: [] }] }));
});

test("a group that filters nothing is refused, and ignored if it reaches the query", () => {
  const ok = (v: unknown) => serverToolInputs.optimizeXi.safeParse(v).success;
  assert.ok(!ok({ noneOf: [{ minStats: {} }] }));
  assert.ok(!ok({ anyOf: [{ q: "" }] }));
  const { where } = buildWhere({ ...base, noneOf: [base], anyOf: [base] });
  assert.equal(where, "not hidden and not retired");
});
