import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import {
  checkDeadlines,
  checkGithubCi,
  checkReadmeScripts,
  checkSiteHealth,
  closingSoon,
  runAllChecks,
} from "./checks.mjs";

// Chowkidar over MCP, stdio transport, plain Node. No SDK on purpose:
// the protocol surface used here is small (initialize, ping, tools/list,
// tools/call) and a dependency would be one more thing to break at 3 AM.
// If this grows resources/prompts or HTTP transport, revisit that.
//
// Every tool returns deterministic evidence from checks.mjs. No model
// runs in here, so nothing in a tool result is an opinion. Unknown stays
// unknown: a rate-limited GitHub check is not a green CI, and a timeout
// says the request timed out, not why.

const SUPPORTED_PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const MAX_ITEMS = 20;

const TOOLS = [
  {
    name: "check_site_health",
    description:
      "Fetch a URL once and report status and timing. A timeout or network error is reported as evidence with the error text; the cause is not guessed.",
    inputSchema: {
      type: "object",
      properties: { url: { type: "string", description: "http(s) URL to fetch" } },
      required: ["url"],
      additionalProperties: false,
    },
  },
  {
    name: "check_github_ci",
    description:
      "Latest GitHub Actions run on main for owner/repo. Still running is not a failure. Rate limit (403/429) returns unknown: true, never a pass or a failure.",
    inputSchema: {
      type: "object",
      properties: { repo: { type: "string", description: "owner/repo, e.g. nishu0403/deadlinedai" } },
      required: ["repo"],
      additionalProperties: false,
    },
  },
  {
    name: "check_readme_scripts",
    description:
      "Read README.md and package.json in a local directory and flag any `npm run <script>` the README mentions that package.json does not define. Reads only those two files.",
    inputSchema: {
      type: "object",
      properties: { dir: { type: "string", description: "Local directory containing README.md and package.json" } },
      required: ["dir"],
      additionalProperties: false,
    },
  },
  {
    name: "check_deadlines",
    description:
      "Fetch a JSON opportunities API and list what closes within 7 days, soonest first. Closing soon is information, not a failure.",
    inputSchema: {
      type: "object",
      properties: { apiUrl: { type: "string", description: "http(s) URL returning JSON opportunities" } },
      required: ["apiUrl"],
      additionalProperties: false,
    },
  },
  {
    name: "closing_soon",
    description:
      "Pure/offline: given opportunities with title and deadline or deadline_at, return those closing within the window, soonest first. Past and unparseable deadlines are dropped.",
    inputSchema: {
      type: "object",
      properties: {
        opportunities: { type: "array", items: { type: "object" } },
        days: { type: "number", description: "Window in days, default 7" },
      },
      required: ["opportunities"],
      additionalProperties: false,
    },
  },
  {
    name: "run_all_checks",
    description:
      "Run site, CI, README-script and deadline checks in parallel and return all evidence rows plus a problems/unknowns/ok summary.",
    inputSchema: {
      type: "object",
      properties: {
        sites: { type: "array", items: { type: "string" } },
        repos: { type: "array", items: { type: "string" } },
        localDirs: { type: "array", items: { type: "string" } },
        deadlineApi: { type: "string" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "summarize_evidence",
    description:
      "Count problems, unknowns and ok rows in evidence from the other tools. Unknowns are never folded into ok, so a rate-limited pass cannot read as a quiet night.",
    inputSchema: {
      type: "object",
      properties: { evidence: { type: "array", items: { type: "object" } } },
      required: ["evidence"],
      additionalProperties: false,
    },
  },
];

export function summarizeEvidence(evidence) {
  const rows = Array.isArray(evidence) ? evidence : [];
  const problems = rows.filter((r) => r && !r.ok && !r.unknown).length;
  const unknowns = rows.filter((r) => r && r.unknown).length;
  const ok = rows.filter((r) => r && r.ok && !r.unknown).length;
  const verdict = !rows.length
    ? "No checks ran. That itself is the problem."
    : problems
      ? `${problems} problem(s) need eyes${unknowns ? `, ${unknowns} check(s) could not be verified` : ""}.`
      : unknowns
        ? `No problems found, but ${unknowns} check(s) could not be verified. Not a clean bill of health.`
        : "All checks passed.";
  return { total: rows.length, problems, unknowns, ok, verdict };
}

function badInput(message) {
  const err = new Error(message);
  err.isToolError = true;
  return err;
}

function requireHttpUrl(value, field) {
  if (typeof value !== "string" || value.length > 2048) throw badInput(`${field} must be an http(s) URL string`);
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw badInput(`${field} is not a valid URL: ${value}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw badInput(`${field} must use http or https, got ${parsed.protocol}`);
  }
  return value;
}

function requireRepo(value) {
  if (typeof value !== "string" || !/^[\w.-]+\/[\w.-]+$/.test(value)) {
    throw badInput(`repo must look like owner/repo, got: ${String(value)}`);
  }
  return value;
}

function requireStringArray(value, field) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_ITEMS || value.some((v) => typeof v !== "string")) {
    throw badInput(`${field} must be an array of at most ${MAX_ITEMS} strings`);
  }
  return value;
}

async function callTool(name, args, fetchFn) {
  const a = args && typeof args === "object" ? args : {};
  switch (name) {
    case "check_site_health":
      return checkSiteHealth(requireHttpUrl(a.url, "url"), fetchFn);
    case "check_github_ci":
      return checkGithubCi(requireRepo(a.repo), fetchFn);
    case "check_readme_scripts": {
      if (typeof a.dir !== "string" || !a.dir) throw badInput("dir must be a non-empty string");
      return checkReadmeScripts(a.dir);
    }
    case "check_deadlines":
      return checkDeadlines(requireHttpUrl(a.apiUrl, "apiUrl"), fetchFn);
    case "closing_soon": {
      if (!Array.isArray(a.opportunities) || a.opportunities.length > 500) {
        throw badInput("opportunities must be an array of at most 500 items");
      }
      const days = a.days === undefined ? 7 : Number(a.days);
      if (!Number.isFinite(days) || days <= 0 || days > 365) throw badInput("days must be between 1 and 365");
      return { closingSoon: closingSoon(a.opportunities, Date.now(), days) };
    }
    case "run_all_checks": {
      const config = {
        sites: requireStringArray(a.sites, "sites").map((u) => requireHttpUrl(u, "sites[]")),
        repos: requireStringArray(a.repos, "repos").map(requireRepo),
        localDirs: requireStringArray(a.localDirs, "localDirs"),
        deadlineApi: a.deadlineApi === undefined ? undefined : requireHttpUrl(a.deadlineApi, "deadlineApi"),
      };
      const evidence = await runAllChecks(config, fetchFn);
      return { evidence, summary: summarizeEvidence(evidence) };
    }
    case "summarize_evidence": {
      if (!Array.isArray(a.evidence)) throw badInput("evidence must be an array");
      return summarizeEvidence(a.evidence);
    }
    default:
      throw badInput(`Unknown tool: ${String(name)}`);
  }
}

// fetchFn is injectable so tests never touch the network.
export function createHandler({ fetchFn = fetch } = {}) {
  return async function handleMessage(msg) {
    if (!msg || typeof msg !== "object" || Array.isArray(msg)) {
      return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request: expected one JSON-RPC object" } };
    }
    const { id, method, params } = msg;
    const isNotification = id === undefined || id === null;
    const reply = (result) => (isNotification ? null : { jsonrpc: "2.0", id, result });
    const fail = (code, message) => (isNotification ? null : { jsonrpc: "2.0", id, error: { code, message } });

    try {
      switch (method) {
        case "initialize": {
          const asked = params?.protocolVersion;
          return reply({
            protocolVersion: SUPPORTED_PROTOCOLS.includes(asked) ? asked : SUPPORTED_PROTOCOLS[0],
            capabilities: { tools: {} },
            serverInfo: { name: "chowkidar", version: "0.1.0" },
            instructions:
              "Evidence-first repo checks. Tool results are deterministic check output, not model opinion. Unknown means not verified, never ok. A timeout does not explain itself.",
          });
        }
        case "notifications/initialized":
        case "notifications/cancelled":
          return null;
        case "ping":
          return reply({});
        case "tools/list":
          return reply({ tools: TOOLS });
        case "tools/call": {
          try {
            const result = await callTool(params?.name, params?.arguments, fetchFn);
            return reply({
              content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
              structuredContent: result,
              isError: false,
            });
          } catch (err) {
            if (!err.isToolError) throw err;
            return reply({
              content: [{ type: "text", text: String(err.message || err) }],
              isError: true,
            });
          }
        }
        default:
          return fail(-32601, `Method not found: ${String(method)}`);
      }
    } catch (err) {
      return fail(-32603, `Internal error: ${String(err.message || err)}`);
    }
  };
}

export const handleMessage = createHandler();

export async function serveStdio(input = process.stdin, output = process.stdout) {
  const handle = createHandler();
  const rl = createInterface({ input, crlfDelay: Infinity });
  for await (const line of rl) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let msg;
    try {
      msg = JSON.parse(trimmed);
    } catch {
      output.write(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }) + "\n");
      continue;
    }
    const response = await handle(msg);
    if (response) output.write(JSON.stringify(response) + "\n");
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // Client hung up mid-write. That's a normal way for stdio to end.
  process.stdout.on("error", (err) => { if (err.code === "EPIPE") process.exit(0); throw err; });
  // stdout is the protocol channel. Anything human goes to stderr.
  console.error("chowkidar MCP server on stdio (tools: " + TOOLS.map((t) => t.name).join(", ") + ")");
  serveStdio().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
