import { test } from "node:test";
import assert from "node:assert/strict";
import { blastRadius } from "../src/graph.js";

test("blastRadius walks reverse-dependency edges to maxDepth", () => {
  // a <- b <- c  (c imports b, b imports a)
  const importedBy = new Map([
    ["src/a.js", new Set(["src/b.js"])],
    ["src/b.js", new Set(["src/c.js"])],
  ]);

  const depth2 = blastRadius(["src/a.js"], importedBy, 3);
  assert.equal(depth2.get("src/b.js").distance, 1);
  assert.equal(depth2.get("src/c.js").distance, 2);

  const capped = blastRadius(["src/a.js"], importedBy, 1);
  assert.ok(capped.has("src/b.js"));
  assert.ok(!capped.has("src/c.js"), "respects maxDepth");
});

test("blastRadius does not include the changed files themselves", () => {
  const importedBy = new Map([["src/a.js", new Set(["src/b.js"])]]);
  const r = blastRadius(["src/a.js"], importedBy, 3);
  assert.ok(!r.has("src/a.js"));
});
