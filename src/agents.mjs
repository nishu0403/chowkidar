import { runAgent, tool } from "@future-agi/omega-core";

// Two Omega agents. Inspector explains the evidence, reviewer checks the
// explanation against the same evidence. Model comes from NIGHT_MODEL:
//   ollama:qwen2.5:3b   free, local, the intended path
//   echo                 keyless smoke test, says nothing useful on purpose
// Anything else is passed through as a vendor:model string for Omega.

export function agentText(out) {
  const text = out?.content ?? out?.text ?? out;
  // An empty reply from the model is a note that says so, not a crash
  // that kills the pass at 3 AM.
  if (text == null || text === "") return "(model returned nothing this pass)";
  return (typeof text === "string" ? text : JSON.stringify(text)).slice(0, 4000);
}

export function modelSpec() {
  return process.env.NIGHT_MODEL || "ollama:qwen2.5:3b";
}

function evidenceTool(evidence) {
  return tool({
    name: "get_evidence",
    description: "Returns tonight's check results as JSON. This is the only source of facts.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: async () => ({ evidence }),
  });
}

export async function inspect(evidence) {
  const out = await runAgent(
    {
      name: "inspector",
      instructions:
        "You are the night inspector for a solo student developer in Nepal. Call get_evidence. " +
        "Write short plain notes on what is broken or closing soon. Only use facts from the evidence. " +
        "If everything passed, say so in one line. No invented causes, no fixes you did not verify.",
      model: modelSpec(),
      tools: [evidenceTool(evidence)],
    },
    "Inspect tonight's evidence and write your notes."
  );
  return agentText(out);
}

export async function review(evidence, inspectorNotes) {
  const out = await runAgent(
    {
      name: "reviewer",
      instructions:
        "You review the inspector's notes against the evidence from get_evidence. " +
        "Flag any claim the evidence does not support. Confirm what is correct. Short and plain.",
      model: modelSpec(),
      tools: [evidenceTool(evidence)],
    },
    `Inspector notes:\n${inspectorNotes}\n\nCheck these against the evidence.`
  );
  return agentText(out);
}
