import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkCode, issueToken, startReset, validToken } from "../src/lib/server/gate";
import { safeNext } from "../src/app/gate/gate-form";
import { network } from "../src/lib/server/ratelimit";

const dir = mkdtempSync(join(tmpdir(), "gate-"));
const use = (name: string) => {
  process.env.SITE_GATE_FILE = join(dir, name);
  process.env.SITE_PASSCODE = "11112222";
};

test("the first passcode opens the gate, others do not, and tokens are signed and expire", () => {
  use("a.json");
  assert.ok(checkCode("11112222"));
  assert.ok(!checkCode("11112223"));
  assert.ok(!checkCode("1111222"));
  const token = issueToken(false, 0);
  assert.ok(validToken(token, 1000));
  assert.ok(!validToken(token, 13 * 3600 * 1000), "a visit ends after 12 hours");
  assert.ok(validToken(issueToken(true, 0), 100 * 86400 * 1000), "a remembered device lasts");
  assert.ok(!validToken(`${token}x`, 1000));
  assert.ok(!validToken(token.replace(/^1\./, "2."), 1000));
  assert.ok(!validToken(undefined));
});

test("an emailed code replaces the passcode only once used, and signs other devices out", async () => {
  use("b.json");
  const old = issueToken(true);
  let sent = "";
  await startReset(async (code) => void (sent = code));
  assert.match(sent, /^\d{8}$/);
  assert.ok(checkCode("11112222"), "asking for a code changes nothing yet");
  assert.ok(validToken(old));
  assert.ok(!readFileSync(process.env.SITE_GATE_FILE!, "utf8").includes(sent), "only a hash is stored");
  assert.ok(checkCode(sent));
  assert.ok(!checkCode("11112222"), "the old passcode is gone");
  assert.ok(checkCode(sent), "the new one stays");
  assert.ok(!validToken(old));
});

test("a failed send and an unreadable file leave the passcode alone", async () => {
  use("c.json");
  await assert.rejects(startReset(async () => Promise.reject(new Error("smtp down"))));
  assert.ok(checkCode("11112222"));
  writeFileSync(process.env.SITE_GATE_FILE!, "{broken");
  assert.throws(() => checkCode("11112222"));
});

test("a link cannot send a signed-in owner to another site", () => {
  const here = "https://a.trycloudflare.com";
  for (const bad of ["//evil.example", "/\t/evil.example", "/\n/evil.example", "/\\evil.example", "https://evil.example", "/.//evil.example", "/gate?next=x"]) {
    const to = safeNext(bad, here);
    assert.equal(new URL(to, here).origin, here, bad);
    assert.ok(!to.startsWith("/gate"), bad);
  }
  assert.equal(safeNext("/players?pos=GK", here), "/players?pos=GK");
});

test("a second reset request does not cancel the first code", async () => {
  use("d.json");
  const sent: string[] = [];
  for (let i = 0; i < 2; i++) await startReset(async (code) => void sent.push(code));
  assert.ok(checkCode(sent[0]));
});

test("IPv6 visitors are counted by their /64", () => {
  assert.equal(network("2001:db8:1:2:aaaa::1"), network("2001:0db8:0001:0002:ffff:1:2:3"));
  assert.notEqual(network("2001:db8:1:2::1"), network("2001:db8:1:3::1"));
  assert.equal(network("203.0.113.7"), "203.0.113.7");
});
