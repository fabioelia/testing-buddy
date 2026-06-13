import { test } from "node:test";
import assert from "node:assert/strict";
import { parseArgs } from "../src/cli.js";

test("parseArgs handles values, equals form, booleans, and positionals", () => {
  const a = parseArgs([
    "analyze",
    "--repo",
    "../svc",
    "--since=24h",
    "--no-llm",
    "--max-depth",
    "2",
  ]);
  assert.deepEqual(a._, ["analyze"]);
  assert.equal(a.repo, "../svc");
  assert.equal(a.since, "24h");
  assert.equal(a["no-llm"], true);
  assert.equal(a["max-depth"], "2");
});

test("parseArgs treats a flag with no value as boolean true", () => {
  const a = parseArgs(["--format", "--out", "r.md"]);
  // --format has no following value (next is a flag) -> true
  assert.equal(a.format, true);
  assert.equal(a.out, "r.md");
});
