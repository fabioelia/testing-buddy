import { gitSafe, EMPTY_TREE, toGitSince } from "./util.js";

/**
 * Stage 1 — harvest the change window.
 *
 * Resolves the comparison range and bundles the changed files, commit metadata,
 * and the unified diff into a single change-set object. We diff against the
 * merge-base of (base, head) so the result matches PR semantics (the changes
 * introduced by head, not unrelated changes that landed on base).
 */
export function resolveRange({ repo, base, head, since }) {
  head = head || "HEAD";

  let rawBase = base;
  if (since && !base) {
    const out =
      gitSafe(["log", `--since=${toGitSince(since)}`, "--format=%H", head], repo) || "";
    const commits = out.split("\n").filter(Boolean);
    if (commits.length === 0) return { base: head, head, empty: true };
    const oldest = commits[commits.length - 1];
    const parent = gitSafe(["rev-parse", `${oldest}^`], repo);
    rawBase = parent ? parent.trim() : EMPTY_TREE;
  } else if (!base) {
    const parent = gitSafe(["rev-parse", `${head}~1`], repo);
    rawBase = parent ? parent.trim() : EMPTY_TREE;
  }

  // Prefer the merge-base for PR-accurate diffs; fall back to the raw base
  // (e.g. when rawBase is the empty tree on an initial commit).
  const mb = gitSafe(["merge-base", rawBase, head], repo);
  const diffBase = mb ? mb.trim() : rawBase;

  return { base: diffBase, head, rawBase, empty: false };
}

export function harvest({ repo, base, head, since }) {
  const range = resolveRange({ repo, base, head, since });
  if (range.empty) {
    return { base: range.base, head: range.head, files: [], commits: [], diff: "" };
  }

  const { base: b, head: h } = range;

  const nameStatus = gitSafe(["diff", "--name-status", b, h], repo) || "";
  const files = nameStatus
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const parts = line.split("\t");
      return { status: parts[0][0], file: parts[parts.length - 1] };
    });

  const diff = gitSafe(["diff", b, h], repo) || "";

  const log = gitSafe(["log", "--format=%H%x1f%an%x1f%s", `${b}..${h}`], repo) || "";
  const commits = log
    .split("\n")
    .filter(Boolean)
    .map((l) => {
      const [hash, author, subject] = l.split("\x1f");
      return { hash, author, subject };
    });

  return { base: b, head: h, files, commits, diff };
}
