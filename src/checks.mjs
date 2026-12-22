import { readFile } from "node:fs/promises";
import path from "node:path";

// Deterministic evidence first. The model only explains what these found,
// so a small local model can't invent a finding that isn't here.

export async function checkSiteHealth(url, fetchFn = fetch) {
  const started = Date.now();
  try {
    const res = await fetchFn(url, { signal: AbortSignal.timeout(20000) });
    return { check: "site-health", url, ok: res.ok, status: res.status, ms: Date.now() - started };
  } catch (err) {
    return { check: "site-health", url, ok: false, error: String(err.message || err), ms: Date.now() - started };
  }
}

export async function checkGithubCi(repo, fetchFn = fetch) {
  const url = `https://api.github.com/repos/${repo}/actions/runs?branch=main&per_page=1`;
  try {
    const headers = { accept: "application/vnd.github+json", "user-agent": "chowkidar-night-shift" };
    if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    const res = await fetchFn(url, { headers, signal: AbortSignal.timeout(20000) });
    // Rate-limited is unknown, not a red CI. Crying wolf all night helps nobody.
    if (res.status === 403 || res.status === 429) return { check: "github-ci", repo, ok: true, unknown: true, status: res.status, note: "GitHub API rate limit, CI state unknown this pass" };
    if (!res.ok) return { check: "github-ci", repo, ok: false, status: res.status };
    const data = await res.json();
    const run = data.workflow_runs?.[0];
    if (!run) return { check: "github-ci", repo, ok: false, note: "no workflow runs found on main" };
    const running = run.status !== "completed";
    // A run still going is not a failure. Crying wolf at 3 AM helps nobody.
    return { check: "github-ci", repo, ok: running || run.conclusion === "success", running, conclusion: run.conclusion, branch: run.head_branch, sha: run.head_sha?.slice(0, 7), url: run.html_url };
  } catch (err) {
    return { check: "github-ci", repo, ok: false, error: String(err.message || err) };
  }
}

export function missingReadmeScripts(readme, pkg) {
  const mentioned = [...readme.matchAll(/npm run ([\w:-]+)/g)].map((m) => m[1]);
  const defined = new Set(Object.keys(pkg.scripts || {}));
  return [...new Set(mentioned.filter((s) => !defined.has(s)))];
}

export async function checkReadmeScripts(dir) {
  try {
    const readme = await readFile(path.join(dir, "README.md"), "utf8");
    const pkg = JSON.parse(await readFile(path.join(dir, "package.json"), "utf8"));
    const missing = missingReadmeScripts(readme, pkg);
    return { check: "readme-scripts", dir, ok: missing.length === 0, missing };
  } catch (err) {
    return { check: "readme-scripts", dir, ok: false, error: String(err.message || err) };
  }
}

export function closingSoon(list, now = Date.now(), days = 7) {
  return (Array.isArray(list) ? list : [])
    .map((o) => { const deadline = o.deadline_at || o.deadline; return { title: o.title, deadline, at: new Date(deadline).getTime() }; })
    .filter((o) => Number.isFinite(o.at) && o.at > now && o.at - now < days * 864e5)
    .sort((a, b) => a.at - b.at)
    .map(({ title, deadline, at }) => ({ title, deadline, daysLeft: Math.round(((at - now) / 864e5) * 10) / 10 }));
}

export async function checkDeadlines(apiUrl, fetchFn = fetch) {
  try {
    const res = await fetchFn(apiUrl, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) return { check: "deadlines", ok: false, status: res.status };
    const data = await res.json();
    const list = data.opportunities || data.items || data.results || data;
    // Closing soon is information, not a failure. The list is the warning.
    return { check: "deadlines", ok: true, closingWithin7Days: closingSoon(list) };
  } catch (err) {
    return { check: "deadlines", ok: false, error: String(err.message || err) };
  }
}

export async function runAllChecks(config, fetchFn = fetch) {
  // In parallel. A sleeping free-tier site can take 20 seconds to wake,
  // and the other checks should not queue behind it.
  const jobs = [
    ...(config.sites || []).map((url) => checkSiteHealth(url, fetchFn)),
    ...(config.repos || []).map((repo) => checkGithubCi(repo, fetchFn)),
    ...(config.localDirs || []).map((dir) => checkReadmeScripts(dir)),
  ];
  if (config.deadlineApi) jobs.push(checkDeadlines(config.deadlineApi, fetchFn));
  return Promise.all(jobs);
}
