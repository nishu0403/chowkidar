import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { missingReadmeScripts, checkSiteHealth, checkGithubCi, closingSoon } from "../src/checks.mjs";
import { morningReport, describeEvidence, safeId, nextDelayMs, shiftSummary, runPass, runOvernight } from "../src/shift.mjs";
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

test("morning verdict flags deadlines under 24 hours", () => {
  const now = Date.parse("2026-12-22T00:00:00Z");
  const md = morningReport({
    id: "urgent",
    startedAt: "2026-12-22T00:00:00Z",
    done: {
      evidence: [{
        check: "deadlines",
        ok: true,
        closingWithin7Days: [
          { title: "Close one", deadline: "2026-12-22T12:00:00Z", daysLeft: 0.5 },
          { title: "Exactly a day", deadline: "2026-12-23T00:00:00Z", daysLeft: 1 },
          { title: "Later", deadline: "2026-12-24T00:00:00Z", daysLeft: 2 },
        ],
      }],
      inspect: "notes",
      review: "confirmed",
    },
  }, now);
  const verdictLine = md.split("\n").find((line) => line.startsWith("URGENT:"));
  assert.ok(verdictLine);
  assert.match(verdictLine, /under 24 hours/);
  assert.match(verdictLine, /Close one/);
  assert.doesNotMatch(verdictLine, /Exactly a day|Later/);
});

test("check report is written before agents and kept when inspector fails", async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "chowkidar-report-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  let reportBeforeAgents = "";
  const evidence = [{ check: "site-health", ok: true, status: 200, ms: 12, url: "https://example.com" }];

  await assert.rejects(
    runPass("early-failure", {
      runsDir: dir,
      runChecks: async () => evidence,
      inspect: async () => {
        reportBeforeAgents = await readFile(path.join(dir, "early-failure.md"), "utf8");
        throw new Error("inspector unavailable");
      },
      review: async () => "unused",
    }),
    /inspector unavailable/,
  );

  assert.match(reportBeforeAgents, /Site answered 200/);
  assert.match(reportBeforeAgents, /\(not run\)/);
  const saved = await readFile(path.join(dir, "early-failure.md"), "utf8");
  assert.match(saved, /Site answered 200/);
  assert.match(saved, /inspector failed: inspector unavailable/);
  const state = JSON.parse(await readFile(path.join(dir, "early-failure.state.json"), "utf8"));
  assert.deepEqual(state.done.evidence, evidence);
  assert.equal(state.done.inspect, undefined);
});

test("check report keeps inspector notes when reviewer fails", async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "chowkidar-review-"));
  t.after(() => rm(dir, { recursive: true, force: true }));

  await assert.rejects(
    runPass("review-failure", {
      runsDir: dir,
      runChecks: async () => [{ check: "site-health", ok: true, status: 200, ms: 5, url: "https://example.com" }],
      inspect: async () => "inspector notes here",
      review: async () => { throw new Error("reviewer unavailable"); },
    }),
    /reviewer unavailable/,
  );

  const saved = await readFile(path.join(dir, "review-failure.md"), "utf8");
  assert.match(saved, /Site answered 200/);
  assert.match(saved, /inspector notes here/);
  assert.match(saved, /reviewer failed: reviewer unavailable/);
});

test("overnight completes an interrupted pass before starting a new one", async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "chowkidar-resume-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(path.join(dir, "finished.state.json"), JSON.stringify({
    id: "finished",
    startedAt: "2026-12-21T00:00:00.000Z",
    done: {
      evidence: [{ check: "site-health", ok: true }],
      inspect: "notes",
      review: "confirmed",
    },
  }));
  await writeFile(path.join(dir, "finished.md"), "already done\n");
  await writeFile(path.join(dir, "half-done.state.json"), JSON.stringify({
    id: "half-done",
    startedAt: "2026-12-21T12:00:00.000Z",
    done: {
      evidence: [{ check: "site-health", ok: true }],
      inspect: undefined,
    },
  }));
  await writeFile(path.join(dir, "half-done.md"), "early check report\n");

  let clock = Date.parse("2026-12-22T00:00:00.000Z");
  const calls = [];
  await runOvernight({
    runsDir: dir,
    hours: 0.01,
    everyMs: 60000,
    now: () => clock,
    sleep: async (ms) => { clock += ms; },
    runPass: async (id) => { calls.push(id); },
  });

  assert.equal(calls.length, 2);
  assert.equal(calls[0], "half-done");
  assert.match(calls[1], /^2026-12-22-00-00-00$/);
  assert.ok(!calls.includes("finished"));
});
