# testing-buddy

Point it at a repository and get a **risk-ranked test plan** for recent changes:
what changed, what it could break, and which tests to run first — posted on your
PRs or run locally.

This is the MVP of the system described in [GOALS.md](./GOALS.md). It implements
the high-signal core of that pipeline and leaves clear seams for the rest.

- **Zero runtime dependencies.** Pure Node (≥18) + git. Runs in GitHub Actions
  with no `npm install`.
- **LLM-optional.** With `ANTHROPIC_API_KEY` set, Claude classifies change intent
  and risk; without it, a heuristic classifier is used. The tool always runs.

## What it does

| Stage | Implemented |
|-------|-------------|
| **Harvest** — collect changed files, commits, and the diff for a range/window | ✅ |
| **Understand (structural)** — extract changed *symbols* from the diff | ✅ (heuristic; tree-sitter is the natural upgrade) |
| **Understand (blast radius)** — transitive dependents via import graph + historical co-change | ✅ (JS/TS + Python import resolution; temporal coupling for any language) |
| **Understand (intent/risk)** — LLM summary + classification + high-risk flags | ✅ (Claude via `fetch`, heuristic fallback) |
| **Plan** — risk-ranked test selection (changed tests, blast radius, naming, coverage map) | ✅ |
| **Report** — markdown / JSON / console, with confidence levels | ✅ |
| Differential testing, test generation, mutation gating, flaky-test handling | ⏭ future (see GOALS.md) |

## Quick start

```bash
# Analyze the last commit of the current repo
node bin/testing-buddy.mjs analyze

# Point at another repo and look at the last 24h
node bin/testing-buddy.mjs analyze --repo ../service --since 24h

# PR-style diff, write a markdown report
node bin/testing-buddy.mjs analyze --base origin/main --head HEAD --format md --out report.md

# Enable LLM risk classification
ANTHROPIC_API_KEY=sk-ant-... node bin/testing-buddy.mjs analyze --repo ../service
```

Run `node bin/testing-buddy.mjs analyze --help` for all options (`--max-depth`,
`--coverage`, `--intent-file`, `--model`, `--no-llm`, `--fail-on`, …).

## Deployment

- **GitHub Actions (primary):** [`.github/workflows/testing-buddy.yml`](./.github/workflows/testing-buddy.yml)
  runs on every PR and posts/updates a single risk + test-plan comment. Add the
  `ANTHROPIC_API_KEY` repo secret to enable LLM classification. Copy the workflow
  into any repo to use it there.
- **Local desktop (Electron):** an optional GUI lives in [`electron/`](./electron)
  for when you want a stable local runner — `cd electron && npm install && npm start`.

## Models

The risk stage defaults to **Claude Sonnet 4.6** (`claude-sonnet-4-6`). Override
with `--model haiku` (cheap, `claude-haiku-4-5`), `--model opus`
(`claude-opus-4-8`), or any full model id. Structured JSON is requested via the
Messages API `output_config.format` (json_schema).

## Development

```bash
node --test        # unit tests (Node's built-in runner; no deps)
```

Layout:

```
bin/testing-buddy.mjs   entry point
src/harvest.js          stage 1 — change window
src/symbols.js          stage 2a — changed symbols
src/graph.js            stage 2b — blast radius (import graph + temporal coupling)
src/risk.js + llm.js    stage 2c — intent/risk (Claude + heuristic)
src/select.js           stage 3 — test selection
src/report.js           stage 5 — rendering
src/cli.js              orchestration + arg parsing
```

Findings are advisory and tagged with a confidence level — review before acting.
