import { test } from "node:test";
import assert from "node:assert/strict";
import { extractChangedSymbols, splitDiffByFile } from "../src/symbols.js";

const SAMPLE_DIFF = `diff --git a/src/config.js b/src/config.js
index 111..222 100644
--- a/src/config.js
+++ b/src/config.js
@@ -10,7 +10,7 @@ export function parseConfig(raw) {
-  return JSON.parse(raw);
+  return JSON.parse(raw || "{}");
diff --git a/src/new.py b/src/new.py
new file mode 100644
--- /dev/null
+++ b/src/new.py
@@ -0,0 +1,3 @@
+def handle_login(user):
+    return True
`;

test("splitDiffByFile splits per file and tracks status", () => {
  const files = splitDiffByFile(SAMPLE_DIFF);
  assert.equal(files.length, 2);
  assert.equal(files[0].file, "src/config.js");
  assert.equal(files[0].status, "M");
  assert.equal(files[1].file, "src/new.py");
  assert.equal(files[1].status, "A");
});

test("extractChangedSymbols picks up section headers and defs", () => {
  const syms = extractChangedSymbols(SAMPLE_DIFF);
  const config = syms.find((s) => s.file === "src/config.js");
  const py = syms.find((s) => s.file === "src/new.py");
  assert.ok(config.symbols.includes("parseConfig"), "from hunk section header");
  assert.ok(py.symbols.includes("handle_login"), "from added def line");
});
