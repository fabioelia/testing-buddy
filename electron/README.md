# testing-buddy desktop (Electron)

An optional local GUI for testing-buddy — pick a repository, run the analyzer,
and read the report. Use this when you want a stable local tool rather than (or
in addition to) the GitHub Actions integration.

The core analyzer is dependency-free and lives in `../src`; this shell only wires
the UI to the same CLI (`../bin/testing-buddy.mjs`), so the two surfaces can't
drift apart.

## Run

```bash
cd electron
npm install      # installs Electron (the only dependency, dev-only)
npm start
```

Set `ANTHROPIC_API_KEY` in your environment before launching to enable
LLM-backed risk classification.

## Notes

- The window picker analyzes whatever git repository you select.
- The markdown report is shown verbatim; rendering it as HTML is a natural next
  step if you want a richer view.
