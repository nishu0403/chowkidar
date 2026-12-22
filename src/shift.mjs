import { appendFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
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

async function log(id, event) {
  await mkdir(runsDir, { recursive: true });
  const line = JSON.stringify({ ts: new Date().toISOString(), run: id, ...event }) + "\n";
  await appendFile(path.join(runsDir, `${id}.jsonl`), line);
  console.log(line.trim());
}

async function saveState(id, state) {
  await mkdir(runsDir, { recursive: true });
  const tmp = path.join(runsDir, `${id}.state.json.tmp`);
  await writeFile(tmp, JSON.stringify(state, null, 2));
  await rename(tmp, path.join(runsDir, `${id}.state.json`));
}

async function loadState(id) {
  try {
    return JSON.parse(await readFile(path.join(runsDir, `${id}.state.json`), "utf8"));
  } catch {
    return { id, startedAt: new Date().toISOString(), done: {} };
  }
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

export function morningReport(state) {
  const evidence = state.done.evidence || [];
  const problems = evidence.filter((r) => !r.ok);
  const unknowns = evidence.filter((r) => r.unknown);
  // Unknown is not ok. A rate-limited pass must never read as a quiet
  // night, or the one report he trusts at 7 AM is lying by omission.
  const verdict = !evidence.length
    ? "No checks ran. That itself is the problem."
    : problems.length
      ? `${problems.length} problem${problems.length === 1 ? "" : "s"} need${problems.length === 1 ? "s" : ""} your eyes this morning.${unknowns.length ? ` ${unknowns.length} more check${unknowns.length === 1 ? "" : "s"} could not be verified.` : ""}`
      : unknowns.length
        ? `No problems found, but ${unknowns.length} check${unknowns.length === 1 ? "" : "s"} could not be verified this pass. Not a clean bill of health.`
        : "Quiet night. Everything I watch answered the way it should.";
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
  lines.push("", "## Inspector notes", "", state.done.inspect || "(not run)", "");
  lines.push("## Reviewer check", "", state.done.review || "(not run)", "");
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

export async function runPass(rawId) {
  const id = safeId(rawId);
  const state = await loadState(id);
  await log(id, { event: "pass_start", resumed: Object.keys(state.done) });

  if (!state.done.evidence) {
    state.done.evidence = await runAllChecks(config);
    await saveState(id, state);
    await log(id, { event: "checkpoint", step: "evidence", problems: state.done.evidence.filter((r) => !r.ok).length, unknowns: state.done.evidence.filter((r) => r.unknown).length });
  }
  if (process.env.PAUSE_FOR_DRILL === "1" && !state.done.inspect) {
    await log(id, { event: "drill_pause", next: "inspect", hint: "kill me now, then resume with the same id" });
    await new Promise((r) => setTimeout(r, 30000));
  }
  if (!state.done.inspect) {
    state.done.inspect = await inspect(state.done.evidence);
    await saveState(id, state);
    await log(id, { event: "checkpoint", step: "inspect" });
  }
  if (!state.done.review) {
    state.done.review = await review(state.done.evidence, state.done.inspect);
    await saveState(id, state);
    await log(id, { event: "checkpoint", step: "review" });
  }
  const report = morningReport(state);
  await writeFile(path.join(runsDir, `${id}.md`), report);
  await log(id, { event: "pass_done", report: `runs/${id}.md` });
  return report;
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
    const startedAt = new Date().toISOString();
    const end = Date.now() + hours * 3600000;
    (async () => {
      await log("shift", { event: "shift_start", hours, passEveryMin: everyMs / 60000 });
      const passes = [];
      while (Date.now() < end) {
        const passStartedAt = Date.now();
        const passId = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
        try {
          await runPass(passId);
          const state = await loadState(safeId(passId));
          passes.push({ id: safeId(passId), problems: (state.done.evidence || []).filter((r) => !r.ok).length, unknowns: (state.done.evidence || []).filter((r) => r.unknown).length });
        } catch (e) {
          passes.push({ id: safeId(passId), error: String(e.message || e) });
          await log("shift", { event: "pass_failed", passId, error: String(e.message || e) });
        }
        const delay = nextDelayMs(passStartedAt, everyMs);
        // Sleep even in the last interval, capped at the shift end.
        // Skipping the sleep there spins the loop and hammers the APIs.
        const nap = Math.min(delay, Math.max(0, end - Date.now()));
        if (nap > 0) await new Promise((r) => setTimeout(r, nap));
      }
      const endedAt = new Date().toISOString();
      await writeFile(path.join(runsDir, "shift-summary.md"), shiftSummary(passes, startedAt, endedAt));
      await log("shift", { event: "shift_end", passes: passes.length, summary: "runs/shift-summary.md" });
    })().catch((e) => { console.error(e); process.exit(1); });
  } else {
    console.log("Usage: node src/shift.mjs start|resume <id> | overnight");
  }
}
