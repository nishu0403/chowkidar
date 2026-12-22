import { test } from "node:test";
import assert from "node:assert/strict";
import { missingReadmeScripts, checkSiteHealth, checkGithubCi, closingSoon } from "../src/checks.mjs";
import { morningReport, describeEvidence, safeId, nextDelayMs, shiftSummary } from "../src/shift.mjs";
import { agentText } from "../src/agents.mjs";

test("readme scripts that do not exist are flagged", () => {
  const missing = missingReadmeScripts("run `npm run demo` then `npm run start`", { scripts: { start: "node ." } });
  assert.deepEqual(missing, ["demo"]);
});

test("clean readme flags nothing", () => {
  assert.deepEqual(missingReadmeScripts("npm run start", { scripts: { start: "node ." } }), []);
});

test("site health reports status and timing", async () => {
  const fake = async () => ({ ok: true, status: 200 });
  const r = await checkSiteHealth("https://example.com", fake);
  assert.equal(r.ok, true);
  assert.equal(r.status, 200);
});

test("site health failure is evidence, not a crash", async () => {
  const fake = async () => { throw new Error("timed out"); };
  const r = await checkSiteHealth("https://example.com", fake);
  assert.equal(r.ok, false);
  assert.match(r.error, /timed out/);
});

test("ci still running is not reported as a failure", async () => {
  const fake = async () => ({
    ok: true,
    json: async () => ({ workflow_runs: [{ status: "in_progress", conclusion: null, head_branch: "main", head_sha: "abcdef1234", html_url: "https://example.com/run" }] }),
  });
  const r = await checkGithubCi("nishu0403/deadlinedai", fake);
  assert.equal(r.ok, true);
  assert.equal(r.running, true);
  assert.match(describeEvidence(r), /still running/);
});

test("ci failure on main is a problem with a link", async () => {
  const fake = async () => ({
    ok: true,
    json: async () => ({ workflow_runs: [{ status: "completed", conclusion: "failure", head_branch: "main", head_sha: "abcdef1234", html_url: "https://example.com/run" }] }),
  });
  const r = await checkGithubCi("nishu0403/deadlinedai", fake);
  assert.equal(r.ok, false);
  assert.match(describeEvidence(r), /failure/);
});

test("closing soon sorts, drops past and invalid deadlines", () => {
  const now = Date.parse("2026-12-22T00:00:00Z");
  const soon = closingSoon([
    { title: "Later", deadline: "2026-12-27T00:00:00Z" },
    { title: "Past", deadline: "2026-12-20T00:00:00Z" },
    { title: "Broken", deadline: "not a date" },
    { title: "Sooner", deadline: "2026-12-23T12:00:00Z" },
    { title: "Too far", deadline: "2027-01-20T00:00:00Z" },
  ], now);
  assert.deepEqual(soon.map((o) => o.title), ["Sooner", "Later"]);
  assert.equal(soon[0].daysLeft, 1.5);
});

test("morning report separates evidence from agent notes", () => {
  const md = morningReport({ id: "t1", startedAt: "2026-12-22T00:00:00Z", done: { evidence: [{ check: "site-health", ok: true, status: 200, ms: 12, url: "https://example.com" }], inspect: "all good", review: "confirmed" } });
  assert.match(md, /Morning report, t1/);
  assert.match(md, /Quiet night/);
  assert.match(md, /Site answered 200/);
  assert.match(md, /all good/);
  assert.match(md, /unverified until I look/);
  assert.doesNotMatch(md, /\{"check"/);
});

test("morning report puts problems first and counts them", () => {
  const md = morningReport({
    id: "t2", startedAt: "2026-12-22T00:00:00Z",
    done: {
      evidence: [
        { check: "site-health", ok: true, status: 200, ms: 5, url: "https://example.com" },
        { check: "github-ci", ok: false, repo: "a/b", conclusion: "failure", sha: "abc1234", url: "https://example.com/run" },
      ],
      inspect: "ci red", review: "confirmed",
    },
  });
  assert.match(md, /1 problem needs your eyes/);
  assert.ok(md.indexOf("PROBLEM") < md.indexOf("OK:"));
});

test("pass ids cannot escape the runs folder", () => {
  assert.equal(safeId("../../etc/passwd"), "-..-etc-passwd");
  assert.equal(safeId("tonight"), "tonight");
  assert.equal(safeId("..."), "pass");
});

test("overnight delay accounts for pass duration", () => {
  assert.equal(nextDelayMs(1000, 900000, 1000 + 240000), 660000);
  assert.equal(nextDelayMs(1000, 900000, 1000 + 9999999), 0);
});

test("shift summary tells the story of the night in one page", () => {
  const md = shiftSummary(
    [{ id: "p1", problems: 0 }, { id: "p2", problems: 2 }, { id: "p3", error: "boom" }],
    "2026-12-22T17:00:00Z", "2026-12-22T23:00:00Z",
  );
  assert.match(md, /3 passes, 1 failed, 1 with problems/);
  assert.match(md, /p2: 2 problem/);
  assert.match(md, /Nepal time/);
});

test("agent output that is not a string still becomes text", () => {
  assert.equal(agentText({ content: "notes" }), "notes");
  assert.match(agentText({ content: { weird: true } }), /weird/);
  assert.doesNotMatch(agentText({ content: { weird: true } }), /object Object/);
  assert.match(agentText(undefined), /returned nothing/);
  assert.match(agentText({ content: "" }), /returned nothing/);
});

test("closing soon reads DeadlineDai deadline_at field", () => {
  const now = Date.parse("2026-12-22T00:00:00Z");
  const soon = closingSoon([{ title: "Clock B", deadline_at: "2026-12-23T18:14:59Z" }], now);
  assert.equal(soon[0].title, "Clock B");
});

test("github rate limit is unknown, not a ci failure", async () => {
  const fake = async () => ({ ok: false, status: 403 });
  const r = await checkGithubCi("nishu0403/deadlinedai", fake);
  assert.equal(r.ok, true);
  assert.equal(r.unknown, true);
  assert.match(describeEvidence(r), /unknown this pass/);
});

test("unknown check never reads as a quiet night", () => {
  const md = morningReport({
    id: "t3", startedAt: "2026-12-22T00:00:00Z",
    done: {
      evidence: [
        { check: "site-health", ok: true, status: 200, ms: 5, url: "https://example.com" },
        { check: "github-ci", ok: true, unknown: true, repo: "a/b", note: "GitHub API rate limit, CI state unknown this pass" },
      ],
      inspect: "notes", review: "confirmed",
    },
  });
  assert.doesNotMatch(md, /Quiet night/);
  assert.match(md, /could not be verified/);
  assert.ok(md.indexOf("UNKNOWN") < md.indexOf("OK:"));
});

test("shift summary counts unknowns separately from all ok", () => {
  const md = shiftSummary(
    [{ id: "p1", problems: 0, unknowns: 1 }, { id: "p2", problems: 0, unknowns: 0 }],
    "2026-12-22T17:00:00Z", "2026-12-22T23:00:00Z",
  );
  assert.match(md, /1 with unknowns/);
  assert.match(md, /p1: 1 unknown, not verified/);
  assert.match(md, /p2: all ok/);
});
