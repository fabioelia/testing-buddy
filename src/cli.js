import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isGitRepo } from "./util.js";
import { harvest } from "./harvest.js";
import { extractChangedSymbols } from "./symbols.js";
import { listTrackedFiles, buildGraph, blastRadius, temporalCoupling } from "./graph.js";
import { selectTests } from "./select.js";
import { assessRisk } from "./risk.js";
import { buildReport, toMarkdown, toConsole } from "./report.js";

const HELP = `testing-buddy — point it at a repo, get a risk-ranked test plan for recent changes.

Usage:
  testing-buddy analyze [options]

Options:
  --repo <path>         Target repository (default: current directory)
  --base <ref>          Base ref to compare from (default: merge-base of HEAD~1)
  --head <ref>          Head ref to compare to (default: HEAD)
  --since <duration>    Window mode, e.g. 24h, 7d, 90m (overrides --base)
  --max-depth <n>       Blast-radius traversal depth (default: 3)
  --coverage <file>     JSON coverage map: { "src/file": ["test/a", ...] }
  --intent <text>       PR/change intent to feed the risk classifier
  --intent-file <path>  Read intent from a file (e.g. the PR body, in CI)
  --model <name|id>     LLM model: sonnet (default) | haiku | opus | <full id>
  --no-llm              Skip the LLM; use the heuristic risk classifier only
  --format <fmt>        console (default) | md | json
  --out <file>          Write the report (md unless --format json) to a file
  --fail-on <level>     Exit non-zero when risk >= level (low|medium|high)
  --help                Show this help
  --version             Show version

Environment:
  ANTHROPIC_API_KEY     Enables LLM-backed intent/risk classification.

Examples:
  testing-buddy analyze --repo ../service --since 24h
  testing-buddy analyze --base origin/main --head HEAD --format md --out report.md
`;

const BOOL_FLAGS = new Set(["help", "version", "no-llm"]);

export function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    let a = argv[i];
    if (a.startsWith("--")) {
      a = a.slice(2);
      let val;
      const eq = a.indexOf("=");
      if (eq >= 0) {
        val = a.slice(eq + 1);
        a = a.slice(0, eq);
      }
      if (BOOL_FLAGS.has(a)) {
        args[a] = true;
      } else if (val !== undefined) {
        args[a] = val;
      } else {
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith("--")) {
          args[a] = next;
          i++;
        } else {
          args[a] = true;
        }
      }
    } else {
      args._.push(a);
    }
  }
  return args;
}

function readVersion() {
  try {
    const pkg = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "package.json");
    return JSON.parse(fs.readFileSync(pkg, "utf8")).version;
  } catch {
    return "0.0.0";
  }
}

export async function main(argv) {
  const args = parseArgs(argv);
  if (args.help || args._[0] === "help") {
    console.log(HELP);
    return 0;
  }
  if (args.version) {
    console.log(readVersion());
    return 0;
  }
  const cmd = args._[0] || "analyze";
  if (cmd !== "analyze") {
    console.error(`Unknown command: ${cmd}\n`);
    console.log(HELP);
    return 2;
  }
  return analyze(args);
}

async function analyze(args) {
  const repo = path.resolve(args.repo || ".");
  if (!isGitRepo(repo)) {
    console.error(`Not a git repository: ${repo}`);
    return 2;
  }

  // 1. Harvest the change window.
  const h = harvest({ repo, base: args.base, head: args.head, since: args.since });
  const changedSymbols = extractChangedSymbols(h.diff);
  const changedFiles = h.files.filter((f) => f.status !== "D").map((f) => f.file);

  // 2. Understand — blast radius (static import graph + temporal coupling).
  const allFiles = listTrackedFiles(repo);
  const { importedBy } = buildGraph(repo, allFiles);
  const maxDepth = Number(args["max-depth"] || 3);
  const blast = blastRadius(changedFiles, importedBy, maxDepth);
  const temporal = temporalCoupling(repo, changedFiles);

  // Merge temporal coupling into the blast set used for test selection.
  const blastAll = new Map(blast);
  for (const [f, info] of temporal) {
    if (!blastAll.has(f)) blastAll.set(f, { distance: null, reason: info.reason });
  }

  // 3. Risk classification (LLM with heuristic fallback).
  let intent = args.intent;
  if (!intent && args["intent-file"]) {
    try {
      intent = fs.readFileSync(path.resolve(args["intent-file"]), "utf8").trim();
    } catch {
      /* best effort */
    }
  }
  const risk = await assessRisk({
    files: h.files,
    commits: h.commits,
    diff: h.diff,
    blastSize: blastAll.size,
    model: args.model,
    noLlm: !!args["no-llm"],
    prDescription: intent,
  });

  // 4. Test plan.
  let coverage = null;
  if (args.coverage) {
    try {
      coverage = JSON.parse(fs.readFileSync(path.resolve(args.coverage), "utf8"));
    } catch {
      console.error(`Could not read coverage map: ${args.coverage}`);
    }
  }
  const tests = selectTests({ files: h.files, changedFiles, blast: blastAll, allFiles, coverage });

  // 5. Report.
  const report = buildReport({
    repo,
    range: { base: h.base, head: h.head },
    files: h.files,
    commits: h.commits,
    changedSymbols,
    blast: blastAll,
    temporal,
    risk,
    tests,
  });

  output(report, args);

  if (args["fail-on"]) {
    const order = { low: 0, medium: 1, high: 2 };
    if ((order[risk.riskLevel] ?? 0) >= (order[args["fail-on"]] ?? 99)) return 1;
  }
  return 0;
}

function output(report, args) {
  const fmt = args.format || "console";
  const render =
    fmt === "json" ? JSON.stringify(report, null, 2) : fmt === "md" ? toMarkdown(report) : toConsole(report);

  if (args.out) {
    const fileBody = args.format === "json" ? JSON.stringify(report, null, 2) : toMarkdown(report);
    fs.writeFileSync(path.resolve(args.out), fileBody + "\n");
    process.stderr.write(`Report written to ${args.out}\n`);
    process.stdout.write(toConsole(report) + "\n");
  } else {
    process.stdout.write(render + "\n");
  }
}
