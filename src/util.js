import { execFileSync } from "node:child_process";

/** The well-known SHA of git's empty tree — used as a base for the initial commit. */
export const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

/** Run a git command, returning stdout. Throws on non-zero exit. */
export function git(args, cwd) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 128 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

/** Run a git command, returning stdout or null on failure (never throws). */
export function gitSafe(args, cwd) {
  try {
    return git(args, cwd);
  } catch {
    return null;
  }
}

export function isGitRepo(cwd) {
  return gitSafe(["rev-parse", "--is-inside-work-tree"], cwd)?.trim() === "true";
}

export function uniq(arr) {
  return [...new Set(arr)];
}

/**
 * Translate a compact duration ("24h", "7d", "90m") into a git --since string.
 * Pass-through for anything git already understands ("2 days ago", "yesterday").
 */
export function toGitSince(s) {
  const m = /^(\d+)\s*([smhdw])$/.exec(String(s).trim());
  if (!m) return s;
  const names = { s: "seconds", m: "minutes", h: "hours", d: "days", w: "weeks" };
  return `${m[1]} ${names[m[2]]} ago`;
}
