import { test } from "node:test";
import assert from "node:assert/strict";
import { isTestFile, selectTests } from "../src/select.js";

test("isTestFile recognizes common conventions", () => {
  assert.ok(isTestFile("src/foo.test.js"));
  assert.ok(isTestFile("test/foo.spec.ts"));
  assert.ok(isTestFile("pkg/foo_test.go"));
  assert.ok(isTestFile("tests/test_foo.py"));
  assert.ok(isTestFile("a/__tests__/b.js"));
  assert.ok(!isTestFile("src/foo.js"));
});

test("selectTests combines blast radius, name match, and changed tests, ranked", () => {
  const allFiles = ["src/parser.js", "src/parser.test.js", "test/unrelated.test.js"];
  const files = [{ status: "M", file: "src/parser.js" }];
  const blast = new Map([["src/parser.test.js", { distance: 1, reason: "dependency" }]]);

  const tests = selectTests({
    files,
    changedFiles: ["src/parser.js"],
    blast,
    allFiles,
  });

  assert.equal(tests[0].file, "src/parser.test.js", "highest score wins");
  assert.ok(tests[0].score >= 3, "blast + name match accumulate");
  assert.ok(!tests.some((t) => t.file === "test/unrelated.test.js"));
});

test("selectTests honors a coverage map", () => {
  const tests = selectTests({
    files: [{ status: "M", file: "src/x.js" }],
    changedFiles: ["src/x.js"],
    blast: new Map(),
    allFiles: ["test/cov.test.js"],
    coverage: { "src/x.js": ["test/cov.test.js"] },
  });
  assert.equal(tests[0].file, "test/cov.test.js");
  assert.ok(tests[0].reasons.includes("coverage map"));
});
