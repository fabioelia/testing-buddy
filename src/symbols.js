/**
 * Stage 2a — understand the change structurally.
 *
 * Extract the *symbols* (functions, methods, classes) touched by a diff rather
 * than raw line ranges. This is a pragmatic, language-agnostic heuristic built
 * on two signals: git's own hunk section headers (`@@ ... @@ <section>`, which
 * git derives per-language) and a set of definition-shaped regexes applied to
 * the changed lines. It is intentionally a pluggable default — a tree-sitter
 * backed extractor can replace `extractChangedSymbols` behind the same shape.
 */

const KEYWORDS = new Set([
  "if", "for", "while", "switch", "return", "else", "case", "do", "try",
  "catch", "finally", "func", "def", "function", "class", "public", "private",
  "protected", "static", "const", "let", "var", "new", "async", "await",
  "import", "export", "from", "package", "struct", "interface", "type",
  "void", "int", "string", "bool", "self", "this", "default",
]);

const DEF_PATTERNS = [
  /\bfunction\s+([A-Za-z_$][\w$]*)/g, // JS/TS
  /\bclass\s+([A-Za-z_$][\w$]*)/g, // JS/TS/Py/Java/...
  /\bdef\s+([A-Za-z_][\w]*)/g, // Python/Ruby
  /\bfunc\s+(?:\([^)]*\)\s*)?([A-Za-z_][\w]*)/g, // Go
  /\b(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:function\b|\([^)]*\)\s*=>|[A-Za-z_$][\w$.]*\s*=>)/g, // JS arrow/fn
];

export function splitDiffByFile(diff) {
  const lines = diff.split("\n");
  const files = [];
  let cur = null;
  for (const line of lines) {
    if (line.startsWith("diff --git ")) {
      if (cur) files.push(cur);
      const m = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
      cur = { file: m ? m[2] : "unknown", status: "M", sections: [], changedLines: [] };
    } else if (!cur) {
      continue;
    } else if (line.startsWith("new file")) {
      cur.status = "A";
    } else if (line.startsWith("deleted file")) {
      cur.status = "D";
    } else if (line.startsWith("@@")) {
      const m = /^@@ .* @@\s?(.*)$/.exec(line);
      if (m && m[1].trim()) cur.sections.push(m[1].trim());
    } else if (
      (line.startsWith("+") || line.startsWith("-")) &&
      !line.startsWith("+++") &&
      !line.startsWith("---")
    ) {
      cur.changedLines.push(line.slice(1));
    }
  }
  if (cur) files.push(cur);
  return files;
}

function lastIdentifier(section) {
  const calls = [...section.matchAll(/([A-Za-z_$][\w$]*)\s*\(/g)]
    .map((m) => m[1])
    .filter((x) => !KEYWORDS.has(x));
  if (calls.length) return calls[calls.length - 1];
  const ids = [...section.matchAll(/[A-Za-z_$][\w$]*/g)]
    .map((m) => m[0])
    .filter((x) => !KEYWORDS.has(x));
  return ids.length ? ids[ids.length - 1] : null;
}

export function extractChangedSymbols(diff) {
  return splitDiffByFile(diff).map((f) => {
    const symbols = new Set();
    for (const sec of f.sections) {
      const id = lastIdentifier(sec);
      if (id) symbols.add(id);
    }
    const changed = f.changedLines.join("\n");
    for (const re of DEF_PATTERNS) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(changed))) {
        if (m[1] && !KEYWORDS.has(m[1])) symbols.add(m[1]);
      }
    }
    return { file: f.file, status: f.status, symbols: [...symbols] };
  });
}
