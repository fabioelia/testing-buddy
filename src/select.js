import path from "node:path";

/**
 * Stage 3 — build the test plan via selection.
 *
 * Selects tests by intersecting changed code + blast radius with the repo's
 * tests, using three signals: tests that themselves changed, tests that depend
 * on changed code (blast radius), and filename conventions. An optional coverage
 * map (sourceFile -> [testFiles]) is layered on top when available. Results are
 * scored so the highest-signal tests run and report first.
 */

const TEST_PATTERNS = [
  /(^|\/)tests?\//i,
  /(^|\/)__tests__\//,
  /\.test\.[jt]sx?$/,
  /\.spec\.[jt]sx?$/,
  /_test\.go$/,
  /(^|\/)test_[^/]+\.py$/,
  /_test\.py$/,
  /Test\.java$/,
  /Tests?\.cs$/,
  /_spec\.rb$/,
  /\.spec\.(py|rb)$/,
];

export function isTestFile(f) {
  return TEST_PATTERNS.some((re) => re.test(f));
}

export function selectTests({ files, changedFiles, blast, allFiles, coverage }) {
  const selected = new Map();
  const add = (f, reason, score) => {
    if (!selected.has(f)) selected.set(f, { reasons: new Set(), score: 0 });
    const e = selected.get(f);
    e.reasons.add(reason);
    e.score += score;
  };

  const allTests = allFiles.filter(isTestFile);

  // 1. Tests that changed in this window.
  for (const { file, status } of files) {
    if (isTestFile(file) && status !== "D") add(file, "changed test", 3);
  }

  // 2. Tests that depend on changed code (blast radius).
  for (const t of allTests) {
    if (blast.has(t)) add(t, "covers changed code", 2);
  }

  // 3. Filename-convention matches against changed source files.
  for (const cf of changedFiles) {
    if (isTestFile(cf)) continue;
    const base = path.posix.basename(cf).replace(/\.[^.]+$/, "");
    if (base.length < 3) continue;
    for (const t of allTests) {
      if (path.posix.basename(t).includes(base)) add(t, `name match (${base})`, 1);
    }
  }

  // 4. Coverage map intersection (highest confidence when present).
  if (coverage && typeof coverage === "object") {
    for (const cf of changedFiles) {
      const tests = coverage[cf];
      if (Array.isArray(tests)) for (const t of tests) add(t, "coverage map", 3);
    }
  }

  return [...selected.entries()]
    .map(([file, e]) => ({ file, reasons: [...e.reasons], score: e.score }))
    .sort((a, b) => b.score - a.score || a.file.localeCompare(b.file));
}
