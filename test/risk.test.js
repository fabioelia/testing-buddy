import { test } from "node:test";
import assert from "node:assert/strict";
import { heuristicRisk } from "../src/risk.js";
import { resolveModel, MODELS } from "../src/llm.js";

test("heuristicRisk flags high-risk categories and scores up", () => {
  const r = heuristicRisk({
    files: [{ status: "M", file: "src/auth/login.js" }],
    commits: [{ subject: "rework password hashing and jwt session tokens" }],
    diff: "+ const token = signJwt(user)\n- const token = oldJwt(user)\n",
    blastSize: 5,
  });
  assert.equal(r.source, "heuristic");
  assert.ok(r.focusAreas.includes("auth"));
  assert.ok(r.highRiskFlags.some((f) => f.includes("auth")));
  assert.ok(["medium", "high"].includes(r.riskLevel));
});

test("heuristicRisk rates a docs-only change low", () => {
  const r = heuristicRisk({
    files: [{ status: "M", file: "README.md" }],
    commits: [{ subject: "fix typo" }],
    diff: "+ a word\n- another word\n",
    blastSize: 0,
  });
  assert.equal(r.riskLevel, "low");
});

test("resolveModel maps aliases and passes through ids", () => {
  assert.equal(resolveModel("sonnet"), MODELS.sonnet);
  assert.equal(resolveModel("haiku"), MODELS.haiku);
  assert.equal(resolveModel(), MODELS.sonnet);
  assert.equal(resolveModel("claude-custom-1"), "claude-custom-1");
});
