import { access, appendFile, mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runAllChecks } from "./checks.mjs";
import { inspect, review, modelSpec } from "./agents.mjs";

// One pass = collect evidence, inspector notes, reviewer check, report.
// State is checkpointed to runs/<id>.state.json after every step, written
// to a temp file then renamed, so killing the process mid-pass loses at
// most the step that was running. Resume skips finished steps.

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const runsDir = path.join(root, "runs");

export const config = {
  sites: ["https://deadlinedai.onrender.com/api/health"],
  repos: ["nishu0403/deadlinedai"],
  localDirs: [process.env.WATCH_DIR].filter(Boolean),
  deadlineApi: "https://deadlinedai.onrender.com/api/opportunities/upcoming?days=7",
};

// Ids become filenames. Keep them boring so a stray ../ cannot write
// outside runs/.
export function safeId(id) {
  const clean = String(id).replace(/[^A-Za-z0-9._-]/g, "-").replace(/^\.+/, "");
  return clean || "pass";
}

async function log(id, event, dir = runsDir) {
  await mkdir(dir, { recursive: true });
  const line = JSON.stringify({ ts: new Date().toISOString(), run: id, ...event }) + "\n";
  await appendFile(path.join(dir, `${id}.jsonl`), line);
  console.log(line.trim());
}

async function saveState(id, state, dir = runsDir) {
  await mkdir(dir, { recursive: true });
  const tmp = path.join(dir, `${id}.state.json.tmp`);
  await writeFile(tmp, JSON.stringify(state, null, 2));
  await rename(tmp, path.join(dir, `${id}.state.json`));
}

async function loadState(id, dir = runsDir) {
  try {
    const state = JSON.parse(await readFile(path.join(dir, `${id}.state.json`), "utf8"));
    if (!state.done || typeof state.done !== "object") state.done = {};
    return state;
  } catch {
    return { id, startedAt: new Date().toISOString(), done: {} };
  }
}

async function writeReport(id, state, dir = runsDir, now = Date.now()) {
  const report = morningReport(state, now);
  await mkdir(dir, { recursive: true });
  const target = path.join(dir, `${id}.md`);
  const tmp = path.join(dir, `${id}.md.tmp`);
  await writeFile(tmp, report);
  await rename(tmp, target);
  return report;
}

export function nepalTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Katmandu",
    day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true,
  }).format(d) + " Nepal time";
}

// One evidence row as a sentence a tired human can read at 7 AM.
// Raw JSON stays in the .state.json if anyone wants it.
export function describeEvidence(r) {
  switch (r.check) {
    case "site-health":
      return r.ok
        ? `Site answered ${r.status} in ${r.ms} ms (${r.url})`
        : `Site did not answer properly: ${r.error || `status ${r.status}`} (${r.url})`;
    case "github-ci":
      if (r.unknown) return `CI on ${r.repo} main unknown this pass: ${r.note}`;
      if (r.running) return `CI on ${r.repo} main is still running (${r.sha || "unknown commit"})`;
      return r.ok
        ? `CI on ${r.repo} main is green (${r.sha || "unknown commit"})`
        : `CI on ${r.repo} main is ${r.conclusion || r.note || r.error || `status ${r.status}`}. ${r.url || ""}`.trim();
    case "readme-scripts":
      return r.ok
        ? `README in ${r.dir} only mentions scripts that exist`
        : `README in ${r.dir} mentions missing scripts: ${(r.missing || []).join(", ") || r.error}`;
    case "deadlines": {
      if (!r.ok) return `Deadline check failed: ${r.error || `status ${r.status}`}`;
      const soon = r.closingWithin7Days || [];
      if (!soon.length) return "Nothing closes within 7 days";
      return "Closing within 7 days: " + soon
        .map((o) => `${o.title} (${o.daysLeft} days left, ${nepalTime(o.deadline)})`)
        .join("; ");
    }
    default:
      return `${r.check}: ${r.ok ? "ok" : "problem"}`;
  }
}

export function deadlinesUnder24Hours(evidence, now = Date.now()) {
  const urgent = [];
  for (const r of Array.isArray(evidence) ? evidence : []) {
    if (r.check !== "deadlines" || !r.ok) continue;
    for (const o of Array.isArray(r.closingWithin7Days) ? r.closingWithin7Days : []) {
      const at = new Date(o.deadline).getTime();
      const remaining = Number.isFinite(at)
        ? at - now
        : (typeof o.daysLeft === "number" ? o.daysLeft * 864e5 : NaN);
      if (Number.isFinite(remaining) && remaining > 0 && remaining < 864e5) {
        urgent.push({ title: o.title, deadline: o.deadline ?? null, remainingMs: remaining });
      }
    }
  }
  return urgent.sort((a, b) => a.remainingMs - b.remainingMs);
}

export function morningReport(state, now = Date.now()) {
  const done = state.done || {};
  const evidence = done.evidence || [];
  const problems = evidence.filter((r) => !r.ok);
  const unknowns = evidence.filter((r) => r.unknown);
  const urgent = deadlinesUnder24Hours(evidence, now);
  // Unknown is not ok. A rate-limited pass must never read as a quiet
  // night, or the one report he trusts at 7 AM is lying by omission.
  let verdict = !evidence.length
    ? "No checks ran. That itself is the problem."
    : problems.length
      ? `${problems.length} problem${problems.length === 1 ? "" : "s"} need${problems.length === 1 ? "s" : ""} your eyes this morning.${unknowns.length ? ` ${unknowns.length} more check${unknowns.length === 1 ? "" : "s"} could not be verified.` : ""}`
      : unknowns.length
        ? `No problems found, but ${unknowns.length} check${unknowns.length === 1 ? "" : "s"} could not be verified this pass. Not a clean bill of health.`
        : urgent.length
          ? "Everything I watch answered the way it should, but a deadline needs attention."
          : "Quiet night. Everything I watch answered the way it should.";
  if (urgent.length) {
    const urgentText = `URGENT: ${urgent.length} deadline${urgent.length === 1 ? "" : "s"} ${urgent.length === 1 ? "closes" : "close"} in under 24 hours: ${urgent.map((o) => o.deadline ? `${o.title} (${nepalTime(o.deadline)})` : o.title).join("; ")}.`;
    verdict = `${urgentText} ${verdict}`;
  }
  const lines = [
    `# Morning report, ${state.id}`,
    "",
    verdict,
    "",
    `Shift started ${nepalTime(state.startedAt)}. Model: ${modelSpec()}.`,
    "",
    "## What the checks found",
    "",
  ];
  // Problems first, then unknowns, then the clean checks. Nobody reads
  // to the bottom of a handover note.
  for (const r of [...problems, ...unknowns, ...evidence.filter((r) => r.ok && !r.unknown)]) {
    lines.push(`- ${r.unknown ? "UNKNOWN" : r.ok ? "OK" : "PROBLEM"}: ${describeEvidence(r)}`);
  }
  const inspectorNotes = done.inspect ?? (state.agentError?.step === "inspect"
    ? `(inspector failed: ${state.agentError.message})`
    : "(not run)");
  const reviewNotes = done.review ?? (state.agentError?.step === "review"
    ? `(reviewer failed: ${state.agentError.message})`
    : "(not run)");
  lines.push("", "## Inspector notes", "", inspectorNotes, "");
  lines.push("## Reviewer check", "", reviewNotes, "");
  lines.push("Findings above come from the checks. Suggestions from the agents are separate and unverified until I look.");
  return lines.join("\n") + "\n";
}

// Whole-shift handover: one line per pass, so the 6-hour proof and the
// story of the night sit on one page instead of 24 separate reports.
export function shiftSummary(passes, startedAt, endedAt) {
  const failed = passes.filter((p) => p.error);
  const withProblems = passes.filter((p) => p.problems > 0);
  const withUnknowns = passes.filter((p) => p.unknowns > 0);
  const lines = [
    "# Chowkidar shift summary",
    "",
    `Ran ${nepalTime(startedAt)} to ${nepalTime(endedAt)}. ${passes.length} passes, ${failed.length} failed, ${withProblems.length} with problems, ${withUnknowns.length} with unknowns.`,
    "",
  ];
  for (const p of passes) {
    lines.push(p.error
      ? `- ${p.id}: pass failed, ${p.error}`
      : `- ${p.id}: ${p.problems ? `${p.problems} problem(s)` : p.unknowns ? `${p.unknowns} unknown, not verified` : "all ok"} (runs/${p.id}.md)`);
  }
  lines.push("", "Per-pass reports and JSONL logs are in runs/. Nothing here was touched up after the fact.");
  return lines.join("\n") + "\n";
}

// Sleep only what is left of the interval. A pass that took 4 minutes
// should not push every later pass 4 minutes later, all night.
export function nextDelayMs(passStartedAt, everyMs, now = Date.now()) {
  return Math.max(0, passStartedAt + everyMs - now);
}

async function fileExists(file) {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

export async function findInterruptedPasses(dir = runsDir) {
  let names;
  try {
    names = await readdir(dir);
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }
  const interrupted = [];
  for (const name of names) {
    if (!name.endsWith(".state.json")) continue;
    const id = name.slice(0, -".state.json".length);
    let state;
    try {
      state = JSON.parse(await readFile(path.join(dir, name), "utf8"));
    } catch {
      continue;
    }
    const done = state?.done || {};
    const agentsFinished = Array.isArray(done.evidence)
      && typeof done.inspect === "string"
      && typeof done.review === "string";
    const reportExists = await fileExists(path.join(dir, `${id}.md`));
    if (!(agentsFinished && reportExists)) {
      interrupted.push({ id, startedAt: typeof state?.startedAt === "string" ? state.startedAt : "" });
    }
  }
  return interrupted
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.id.localeCompare(b.id))
    .map((o) => o.id);
}

export async function resumeInterruptedPasses(options = {}) {
  const dir = options.runsDir || runsDir;
  const runOne = options.runPass || ((id) => runPass(id, { runsDir: dir }));
  const logEvent = options.log || ((id, event) => log(id, event, dir));
  const ids = await findInterruptedPasses(dir);
  const results = [];
  for (const id of ids) {
    try {
      await runOne(id);
      results.push({ id, ok: true });
    } catch (err) {
      const error = String(err?.message || err);
      results.push({ id, ok: false, error });
      await logEvent("shift", { event: "resume_failed", passId: id, error, report: `runs/${id}.md` });
    }
  }
  return results;
}

export async function runPass(rawId, options = {}) {
  const dir = options.runsDir || runsDir;
  const runChecksFn = options.runChecks || runAllChecks;
  const inspectFn = options.inspect || inspect;
  const reviewFn = options.review || review;
  const checksConfig = options.config || config;
  const now = options.now || (() => Date.now());
  const id = safeId(rawId);
  const state = await loadState(id, dir);
  await log(id, { event: "pass_start", resumed: Object.keys(state.done) }, dir);

  if (state.done.evidence === undefined) {
    state.done.evidence = await runChecksFn(checksConfig);
    await saveState(id, state, dir);
    await log(id, { event: "checkpoint", step: "evidence", problems: state.done.evidence.filter((r) => !r.ok).length, unknowns: state.done.evidence.filter((r) => r.unknown).length }, dir);
  }

  // Persist the deterministic findings before either agent is called. If an
  // agent fails, this report stays on disk and is annotated with the failure.
  await writeReport(id, state, dir, now());
  await log(id, { event: "checkpoint", step: "report" }, dir);

  if (process.env.PAUSE_FOR_DRILL === "1" && state.done.inspect === undefined) {
    await log(id, { event: "drill_pause", next: "inspect", hint: "kill me now, then resume with the same id" }, dir);
    await new Promise((r) => setTimeout(r, 30000));
  }
  if (state.done.inspect === undefined) {
    try {
      state.done.inspect = await inspectFn(state.done.evidence);
      delete state.agentError;
      await saveState(id, state, dir);
      await log(id, { event: "checkpoint", step: "inspect" }, dir);
    } catch (err) {
      state.agentError = { step: "inspect", message: String(err?.message || err) };
      await saveState(id, state, dir);
      await writeReport(id, state, dir, now());
      await log(id, { event: "agent_failed", step: "inspect", error: state.agentError.message }, dir);
      throw err;
    }
  }
  if (state.done.review === undefined) {
    try {
      state.done.review = await reviewFn(state.done.evidence, state.done.inspect);
      delete state.agentError;
      await saveState(id, state, dir);
      await log(id, { event: "checkpoint", step: "review" }, dir);
    } catch (err) {
      state.agentError = { step: "review", message: String(err?.message || err) };
      await saveState(id, state, dir);
      await writeReport(id, state, dir, now());
      await log(id, { event: "agent_failed", step: "review", error: state.agentError.message }, dir);
      throw err;
    }
  }
  const report = await writeReport(id, state, dir, now());
  await log(id, { event: "pass_done", report: `runs/${id}.md` }, dir);
  return report;
}

export async function runOvernight(options = {}) {
  const dir = options.runsDir || runsDir;
  const hours = options.hours ?? Number(process.env.SHIFT_HOURS || 6);
  const everyMs = options.everyMs ?? Number(process.env.PASS_EVERY_MIN || 15) * 60000;
  if (!(hours > 0) || !(everyMs > 0)) {
    throw new Error("SHIFT_HOURS and PASS_EVERY_MIN must be positive numbers.");
  }
  const now = options.now || (() => Date.now());
  const sleep = options.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const logEvent = options.log || ((id, event) => log(id, event, dir));
  const runOne = options.runPass || ((id) => runPass(id, {
    runsDir: dir,
    runChecks: options.runChecks,
    inspect: options.inspect,
    review: options.review,
    config: options.config,
    now,
  }));
  const startedAt = new Date(now()).toISOString();
  const end = now() + hours * 3600000;

  // Finish an interrupted pass before opening a fresh pass for this shift.
  const resumed = await resumeInterruptedPasses({ runsDir: dir, runPass: runOne, log: logEvent });
  await logEvent("shift", { event: "shift_start", hours, passEveryMin: everyMs / 60000, resumed: resumed.map((r) => r.id) });
  const passes = [];
  while (now() < end) {
    const passStartedAt = now();
    const passId = new Date(now()).toISOString().slice(0, 19).replace(/[:T]/g, "-");
    try {
      await runOne(passId);
      const state = await loadState(safeId(passId), dir);
      passes.push({ id: safeId(passId), problems: (state.done.evidence || []).filter((r) => !r.ok).length, unknowns: (state.done.evidence || []).filter((r) => r.unknown).length });
    } catch (e) {
      passes.push({ id: safeId(passId), error: String(e.message || e) });
      await logEvent("shift", { event: "pass_failed", passId, error: String(e.message || e) });
    }
    const delay = nextDelayMs(passStartedAt, everyMs, now());
    // Sleep even in the last interval, capped at the shift end.
    // Skipping the sleep there spins the loop and hammers the APIs.
    const nap = Math.min(delay, Math.max(0, end - now()));
    if (nap > 0) await sleep(nap);
  }
  const endedAt = new Date(now()).toISOString();
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, "shift-summary.md"), shiftSummary(passes, startedAt, endedAt));
  await logEvent("shift", { event: "shift_end", passes: passes.length, summary: "runs/shift-summary.md" });
  return passes;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, idArg] = process.argv.slice(2);
  const id = idArg || new Date().toISOString().slice(0, 13).replace("T", "-");
  if (cmd === "start" || cmd === "resume") {
    runPass(id).then((r) => console.log("\n" + r)).catch((e) => { console.error(e); process.exit(1); });
  } else if (cmd === "overnight") {
    const hours = Number(process.env.SHIFT_HOURS || 6);
    const everyMs = Number(process.env.PASS_EVERY_MIN || 15) * 60000;
    if (!(hours > 0) || !(everyMs > 0)) {
      console.error("SHIFT_HOURS and PASS_EVERY_MIN must be positive numbers.");
      process.exit(1);
    }
    runOvernight({ hours, everyMs }).catch((e) => { console.error(e); process.exit(1); });
  } else {
    console.log("Usage: node src/shift.mjs start|resume <id> | overnight");
  }
}
