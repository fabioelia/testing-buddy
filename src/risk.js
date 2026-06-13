import { callClaude, resolveModel } from "./llm.js";

/**
 * Stage 2c — risk profile.
 *
 * Two implementations behind one entry point (`assessRisk`):
 *   - llmRisk:       Claude summarizes intent, classifies the change, and flags
 *                    high-risk patterns, returned as structured JSON.
 *   - heuristicRisk: keyword/size/blast-radius scoring, used when no API key is
 *                    present or the API call fails. The tool always produces a
 *                    risk profile — the LLM only upgrades its quality/confidence.
 */

const CATEGORY_RULES = [
  ["migration", /(migrat|schema|alembic|liquibase|\.sql\b|\bddl\b)/i],
  ["auth", /(auth|login|logout|password|passwd|token|jwt|oauth|session|credential|permission|rbac)/i],
  ["money", /(payment|billing|invoice|charge|refund|price|pricing|stripe|paypal|ledger|currency)/i],
  ["concurrency", /(async|await|thread|mutex|lock|semaphore|goroutine|concurrent|\brace\b|worker|queue)/i],
  ["serialization", /(serial|deseriali|marshal|unmarshal|protobuf|pickle|yaml\.|json\.|parse\()/i],
  ["error-handling", /(\btry\b|\bcatch\b|\bexcept\b|\bthrow\b|\bpanic\b|\brescue\b|\bfinally\b)/i],
  ["config", /(\.env\b|config|\.ya?ml$|\.toml$|\.ini$|settings)/im],
  ["docs", /(\.md$|\/docs?\/|readme|license)/im],
];

const HIGH_RISK = new Set(["migration", "auth", "money", "concurrency", "serialization"]);

export function heuristicRisk({ files, commits, diff, blastSize = 0 }) {
  const blob = [
    files.map((f) => f.file).join("\n"),
    commits.map((c) => c.subject).join("\n"),
    diff,
  ].join("\n");

  const categories = [];
  for (const [name, re] of CATEGORY_RULES) if (re.test(blob)) categories.push(name);

  const flags = categories.filter((c) => HIGH_RISK.has(c)).map((c) => `touches ${c} code`);

  const nonDocFiles = files.filter((f) => !/\.(md|txt)$|\/docs?\//i.test(f.file));
  const changedLines = (diff.match(/^[+-]/gm) || []).length;

  let score = 0;
  score += flags.length * 20;
  score += Math.min(nonDocFiles.length * 3, 30);
  score += Math.min(Math.floor(changedLines / 50) * 5, 25);
  score += Math.min(blastSize * 2, 20);
  score = Math.min(score, 100);

  const riskLevel = score >= 60 ? "high" : score >= 30 ? "medium" : "low";

  return {
    source: "heuristic",
    confidence: "low",
    intent: commits[0]?.subject || "(no commit subject available)",
    category: categories[0] || (nonDocFiles.length ? "other" : "docs"),
    riskLevel,
    riskScore: score,
    highRiskFlags: flags,
    focusAreas: categories,
  };
}

const RISK_SCHEMA = {
  type: "object",
  properties: {
    intent: { type: "string" },
    category: {
      type: "string",
      enum: ["bugfix", "feature", "refactor", "config", "migration", "docs", "test", "other"],
    },
    riskLevel: { type: "string", enum: ["low", "medium", "high"] },
    riskScore: { type: "integer" },
    highRiskFlags: { type: "array", items: { type: "string" } },
    focusAreas: { type: "array", items: { type: "string" } },
  },
  required: ["intent", "category", "riskLevel", "riskScore", "highRiskFlags", "focusAreas"],
  additionalProperties: false,
};

export async function llmRisk({ apiKey, model, files, commits, diff, prDescription }) {
  const system =
    "You are a code-change risk analyst for a regression-detection system. " +
    "Given a diff, summarize the intent in one sentence, classify the change, " +
    "and flag high-risk patterns: auth, money handling, schema migrations, " +
    "concurrency, serialization boundaries, and error-handling changes. " +
    "riskScore is 0-100. Be precise and conservative.";

  const user = [
    prDescription ? `PR / intent description:\n${prDescription}\n` : "",
    `Changed files:\n${files.map((f) => `${f.status} ${f.file}`).join("\n")}`,
    `\nCommit subjects:\n${commits.map((c) => `- ${c.subject}`).join("\n")}`,
    `\nDiff (may be truncated):\n${diff.slice(0, 60000)}`,
  ].join("\n");

  const text = await callClaude({
    apiKey,
    model: resolveModel(model),
    system,
    user,
    schema: RISK_SCHEMA,
    maxTokens: 1500,
  });

  return { ...JSON.parse(text), source: "llm", confidence: "medium", model: resolveModel(model) };
}

export async function assessRisk(ctx) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (apiKey && !ctx.noLlm) {
    try {
      return await llmRisk({ apiKey, ...ctx });
    } catch (e) {
      const h = heuristicRisk(ctx);
      h.note = `LLM risk assessment unavailable (${e.message}); fell back to heuristic.`;
      return h;
    }
  }
  const h = heuristicRisk(ctx);
  if (!apiKey) h.note = "ANTHROPIC_API_KEY not set; used heuristic classifier.";
  else if (ctx.noLlm) h.note = "--no-llm set; used heuristic classifier.";
  return h;
}
