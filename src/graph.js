import fs from "node:fs";
import path from "node:path";
import { gitSafe } from "./util.js";

/**
 * Stage 2b — compute the blast radius.
 *
 * Two complementary signals:
 *   1. A static import/dependency graph (who imports the changed code), walked
 *      transitively to find everything reachable from a change.
 *   2. Temporal coupling mined from git history (files that historically change
 *      together), which catches runtime/config coupling the static graph misses.
 *
 * Import resolution is solid for JS/TS and Python and best-effort elsewhere —
 * the resolver is the obvious place to extend per-language.
 */

const SRC_EXT = new Set([
  ".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs", ".py",
]);

const JS_EXTS = ["", ".js", ".ts", ".tsx", ".jsx", ".mjs", ".cjs"];

export function listTrackedFiles(repo) {
  const out = gitSafe(["ls-files"], repo) || "";
  return out.split("\n").filter(Boolean);
}

function resolveRelativeJs(fromFile, spec, fileSet) {
  const baseDir = path.posix.dirname(fromFile);
  const target = path.posix.normalize(path.posix.join(baseDir, spec));
  for (const e of JS_EXTS) {
    if (fileSet.has(target + e)) return target + e;
  }
  for (const e of JS_EXTS.slice(1)) {
    const idx = path.posix.join(target, "index" + e);
    if (fileSet.has(idx)) return idx;
  }
  return null;
}

function resolvePython(fromFile, mod, fileSet) {
  const candidates = [];
  if (mod.startsWith(".")) {
    const dots = (mod.match(/^\.+/) || [""])[0].length;
    let dir = path.posix.dirname(fromFile);
    for (let i = 1; i < dots; i++) dir = path.posix.dirname(dir);
    const rest = mod.slice(dots).replace(/\./g, "/");
    const baseP = rest ? path.posix.join(dir, rest) : dir;
    candidates.push(baseP + ".py", path.posix.join(baseP, "__init__.py"));
  } else {
    const p = mod.replace(/\./g, "/");
    candidates.push(p + ".py", path.posix.join(p, "__init__.py"));
  }
  for (const c of candidates) if (fileSet.has(c)) return c;
  return null;
}

function resolveImports(file, content, fileSet) {
  const ext = path.extname(file);
  const deps = new Set();

  if ([".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs"].includes(ext)) {
    const specs = [];
    for (const m of content.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)) specs.push(m[1]);
    for (const m of content.matchAll(/\brequire\(\s*['"]([^'"]+)['"]\s*\)/g)) specs.push(m[1]);
    for (const m of content.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) specs.push(m[1]);
    for (const spec of specs) {
      if (!spec.startsWith(".")) continue; // bare import = external dependency
      const resolved = resolveRelativeJs(file, spec, fileSet);
      if (resolved) deps.add(resolved);
    }
  } else if (ext === ".py") {
    for (const m of content.matchAll(/^\s*from\s+(\.*[\w.]*)\s+import\b/gm)) {
      const r = resolvePython(file, m[1], fileSet);
      if (r) deps.add(r);
    }
    for (const m of content.matchAll(/^\s*import\s+([\w.]+)/gm)) {
      const r = resolvePython(file, m[1], fileSet);
      if (r) deps.add(r);
    }
  }
  return deps;
}

/** Build forward (imports) and reverse (importedBy) dependency maps. */
export function buildGraph(repo, files) {
  const fileSet = new Set(files);
  const imports = new Map();
  const importedBy = new Map();
  for (const f of files) {
    if (!SRC_EXT.has(path.extname(f))) continue;
    let content;
    try {
      content = fs.readFileSync(path.join(repo, f), "utf8");
    } catch {
      continue;
    }
    const deps = resolveImports(f, content, fileSet);
    if (deps.size) imports.set(f, deps);
    for (const d of deps) {
      if (!importedBy.has(d)) importedBy.set(d, new Set());
      importedBy.get(d).add(f);
    }
  }
  return { imports, importedBy };
}

/** Transitive dependents of the changed files, up to maxDepth hops. */
export function blastRadius(changedFiles, importedBy, maxDepth = 3) {
  const result = new Map();
  const visited = new Set(changedFiles);
  let current = new Set();
  for (const f of changedFiles) {
    for (const dep of importedBy.get(f) || []) current.add(dep);
  }
  let depth = 1;
  while (current.size && depth <= maxDepth) {
    const next = new Set();
    for (const f of current) {
      if (visited.has(f)) continue;
      visited.add(f);
      if (!result.has(f)) result.set(f, { distance: depth, reason: "dependency" });
      for (const dep of importedBy.get(f) || []) {
        if (!visited.has(dep)) next.add(dep);
      }
    }
    current = next;
    depth++;
  }
  return result;
}

/** Files that historically co-change with the changed set (temporal coupling). */
export function temporalCoupling(repo, changedFiles, { maxCommits = 500, minShared = 2 } = {}) {
  const log = gitSafe(["log", `-n${maxCommits}`, "--name-only", "--format=%x1e"], repo) || "";
  const blocks = log
    .split("\x1e")
    .map((b) => b.split("\n").filter(Boolean))
    .filter((a) => a.length);

  const changedSet = new Set(changedFiles);
  const counts = new Map(); // other -> times it co-changed with any changed file

  for (const filesInCommit of blocks) {
    if (!filesInCommit.some((f) => changedSet.has(f))) continue;
    for (const other of filesInCommit) {
      if (changedSet.has(other)) continue;
      counts.set(other, (counts.get(other) || 0) + 1);
    }
  }

  const result = new Map();
  for (const [other, count] of counts) {
    if (count >= minShared) result.set(other, { count, reason: "temporal-coupling" });
  }
  return result;
}
