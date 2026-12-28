import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHandler, summarizeEvidence } from "../src/mcp.mjs";

// No network in here. fetch is faked per test, same as checks.test.mjs.

const rpc = (method, params, id = 1) => ({ jsonrpc: "2.0", id, method, params });

test("mcp initialize negotiates a known protocol version", async () => {
  const handle = createHandler();
  const known = await handle(rpc("initialize", { protocolVersion: "2025-03-26" }));
  assert.equal(known.result.protocolVersion, "2025-03-26");
  assert.equal(known.result.serverInfo.name, "chowkidar");
  const unknown = await handle(rpc("initialize", { protocolVersion: "1999-01-01" }));
  assert.notEqual(unknown.result.protocolVersion, "1999-01-01");
});

test("mcp tools/list exposes the evidence checks and no model tool", async () => {
  const handle = createHandler();
  const res = await handle(rpc("tools/list"));
  const names = res.result.tools.map((t) => t.name);
  assert.deepEqual(names, [
    "check_site_health",
    "check_github_ci",
    "check_readme_scripts",
    "check_deadlines",
    "closing_soon",
    "run_all_checks",
    "summarize_evidence",
  ]);
  for (const tool of res.result.tools) assert.equal(tool.inputSchema.type, "object");
});

test("mcp ping answers and notifications stay silent", async () => {
  const handle = createHandler();
  assert.deepEqual((await handle(rpc("ping"))).result, {});
  assert.equal(await handle({ jsonrpc: "2.0", method: "notifications/initialized" }), null);
});

test("mcp unknown method is a json-rpc error, unknown tool is a tool error", async () => {
  const handle = createHandler();
  const method = await handle(rpc("resources/list"));
  assert.equal(method.error.code, -32601);
  const tool = await handle(rpc("tools/call", { name: "fix_everything", arguments: {} }));
  assert.equal(tool.result.isError, true);
  assert.match(tool.result.content[0].text, /Unknown tool/);
});

test("mcp closing_soon is deterministic and drops past deadlines", async () => {
  const handle = createHandler();
  const inTwoDays = new Date(Date.now() + 2 * 864e5).toISOString();
  const res = await handle(rpc("tools/call", {
    name: "closing_soon",
    arguments: {
      opportunities: [
        { title: "Soon", deadline_at: inTwoDays },
        { title: "Past", deadline_at: "2020-01-01T00:00:00Z" },
        { title: "Broken", deadline_at: "not a date" },
      ],
    },
  }));
  assert.equal(res.result.isError, false);
  assert.deepEqual(res.result.structuredContent.closingSoon.map((o) => o.title), ["Soon"]);
});

test("mcp site health uses injected fetch and reports a timeout as evidence", async () => {
  const ok = createHandler({ fetchFn: async () => ({ ok: true, status: 200 }) });
  const good = await ok(rpc("tools/call", { name: "check_site_health", arguments: { url: "https://example.com" } }));
  assert.equal(good.result.structuredContent.status, 200);

  const down = createHandler({ fetchFn: async () => { throw new Error("The operation timed out"); } });
  const bad = await down(rpc("tools/call", { name: "check_site_health", arguments: { url: "https://example.com" } }));
  // A failed check is evidence, not a tool crash, and no cause is invented.
  assert.equal(bad.result.isError, false);
  assert.equal(bad.result.structuredContent.ok, false);
  assert.match(bad.result.structuredContent.error, /timed out/);
});

test("mcp rejects non-http urls and malformed repos before fetching", async () => {
  let fetched = false;
  const handle = createHandler({ fetchFn: async () => { fetched = true; return { ok: true, status: 200 }; } });
  const fileUrl = await handle(rpc("tools/call", { name: "check_site_health", arguments: { url: "file:///etc/passwd" } }));
  assert.equal(fileUrl.result.isError, true);
  const repo = await handle(rpc("tools/call", { name: "check_github_ci", arguments: { repo: "../../etc" } }));
  assert.equal(repo.result.isError, true);
  assert.equal(fetched, false);
});

test("mcp github rate limit stays unknown through run_all_checks summary", async () => {
  const handle = createHandler({ fetchFn: async () => ({ ok: false, status: 403 }) });
  const res = await handle(rpc("tools/call", {
    name: "run_all_checks",
    arguments: { repos: ["nishu0403/deadlinedai"] },
  }));
  assert.equal(res.result.structuredContent.evidence[0].unknown, true);
  assert.equal(res.result.structuredContent.summary.unknowns, 1);
  assert.equal(res.result.structuredContent.summary.ok, 0);
  assert.match(res.result.structuredContent.summary.verdict, /Not a clean bill of health/);
});

test("mcp readme scripts check reads a real temp dir", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "chowkidar-mcp-"));
  await writeFile(path.join(dir, "README.md"), "Run `npm run mcp` then `npm run demo`.\n");
  await writeFile(path.join(dir, "package.json"), JSON.stringify({ scripts: { mcp: "node src/mcp.mjs" } }));
  const handle = createHandler();
  const res = await handle(rpc("tools/call", { name: "check_readme_scripts", arguments: { dir } }));
  assert.equal(res.result.structuredContent.ok, false);
  assert.deepEqual(res.result.structuredContent.missing, ["demo"]);
});

test("summarize evidence never calls unknowns a quiet night", () => {
  assert.match(summarizeEvidence([]).verdict, /No checks ran/);
  const mixed = summarizeEvidence([
    { check: "site-health", ok: true },
    { check: "github-ci", ok: true, unknown: true },
    { check: "deadlines", ok: false },
  ]);
  assert.deepEqual(
    { problems: mixed.problems, unknowns: mixed.unknowns, ok: mixed.ok },
    { problems: 1, unknowns: 1, ok: 1 },
  );
});
