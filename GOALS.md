# testing-buddy — Project Goal

## Vision

**testing-buddy** is an automated regression-detection system. It continuously
harvests recently merged changes, understands what they actually did (and what
they were *supposed* to do), selects and generates the tests most likely to
catch a regression, runs them, and surfaces high-signal findings with
confidence levels — rather than spamming noise.

The guiding principle: **catch the things nobody said would change.** That is
the definition of a regression, and it's the bar the system holds itself to.

## The core pipeline

Five stages — **harvest → understand → plan → execute/detect → triage** — with
a learning loop wrapped around the whole thing.

### 1. Harvest the change window
Query merged PRs/commits over a rolling window (git log, plus the GitHub/GitLab
API so we also capture PR descriptions, linked issues, reviewers, and labels).
Bundle each into a **change set** object: the diff, the changed files, the
author, and the human-written intent. The PR description and linked ticket are
gold — they state what the change was *supposed* to do, which we compare against
what it *actually* did.

### 2. Understand the change — at two layers
Naive systems treat a diff as plain text. We don't.

- **Structural:** Run a semantic/AST diff (tree-sitter as the workhorse) to
  extract the changed *symbols* — functions, methods, exported APIs — not line
  ranges. Walk the call graph and dependency graph to compute the **blast
  radius**: everything that transitively calls or depends on the changed
  symbols. ("The change is in `parseConfig`, reachable from 14 call sites and
  two public endpoints.")
- **Semantic / intent:** Feed the diff + PR description to an LLM to summarize
  intent, classify the change (bugfix / feature / refactor / config /
  migration), and flag high-risk patterns — concurrency, auth, money handling,
  schema migrations, error-handling changes, serialization boundaries. Output a
  structured **risk profile**, not prose.

### 3. Build the test plan — selection + generation + prioritization
- **Test Impact Analysis (TIA)** is the regression backbone: maintain a
  per-test coverage map (which tests exercise which files/lines), then select
  tests whose footprint intersects the changed code plus its blast radius.
- **Predictive test selection:** an ML model trained on our own
  commit/test/failure history that ranks tests by *probability of failing on
  this change*. Proven at scale (Meta reported ~3× fewer test executions and
  ~2× lower infra cost; productized in Develocity, Launchable/CloudBees,
  BrowserStack). A 50k-test, 6-hour suite can drop to ~3k tests in under 30
  minutes while still catching the majority of defects.
- **Close coverage gaps:** where a changed symbol has no covering test,
  generate one. Naive "LLM, write tests for this function" underperforms; the
  state of the art guides the LLM with static analysis and a
  compile-run-repair feedback loop (extract coverage from passing tests, feed
  it back to push branch coverage, decompose complex methods, auto-repair
  non-compiling tests). Supplement with **property-based testing** (Hypothesis,
  fast-check, jqwik) seeded from changed signatures, and **fuzzing** for
  anything that parses or deserializes input.
- **Prioritize** the whole plan by the stage-2 risk score so the most
  likely-to-break things run first and report fastest.

### 4. Execute and detect regressions
Beyond pass/fail on the selected suite:

- **Differential / A-B testing:** run old and new builds against the same
  inputs and diff the outputs. Devastatingly effective for refactors that
  "shouldn't change behavior" — any divergence is a candidate regression.
- **Golden/snapshot + performance baselines:** diff serialized outputs against
  stored goldens; compare latency/memory against *statistical* baselines (not
  fixed thresholds, or flakes drown you).
- **Production-traffic replay:** for services, record real requests and replay
  them against the new build, diffing responses. Catches integration
  regressions no synthetic test will.

### 5. Triage, attribute, surface
This stage determines whether anyone trusts the system.

- **Flaky-test handling is non-negotiable:** re-run on failure, dedup
  statistically, quarantine known-flaky tests. (~16% of tests are flaky even at
  Google; report flakes as regressions and people stop reading the output
  within a week.)
- **Attribution:** narrow failures to the specific commit via bisect-style
  search, then hand the failing test + diff + stack trace to an LLM for a
  root-cause hypothesis.
- **Surface with confidence levels:** PR comments, a dashboard, and
  notifications — each finding tagged high/medium/low confidence so humans route
  attention.

## The clever bits

What separates a useful system from a noisy test-spammer:

- **Characterization tests + behavioral-contract diffing.** Before the change
  lands, generate characterization tests that pin *current* behavior of the
  affected code on `main`. After the change, re-run. Behavior that changed
  *and* matches the stated intent → auto-approve; behavior that changed *but
  wasn't mentioned* → highest-signal regression candidate.
- **Mutation testing as a quality gate on generated tests.** Don't trust a
  generated test just because it passes. Inject deliberate bugs and verify the
  new tests actually *catch* breakage — the main defense against AI-generated
  suites that encode current (possibly buggy) behavior as "correct."
- **Risk-weighted compute budgeting.** Treat generation and fuzzing as a
  budget. Spend heavily on high-risk changes (auth, payments, migrations, and
  files git history shows are repeatedly buggy), almost nothing on docs/comment
  changes. A defect-prediction model trained on our own history drives the
  allocation.
- **Blast radius from history, not just static analysis.** Static call graphs
  miss runtime coupling, reflection, config-driven dispatch, and microservice
  boundaries. Mine git history for files that historically change/break
  together and union that temporal coupling with the static dependency graph.
- **Embedding-based failure clustering.** When 40 tests fail from one root
  cause, cluster by failure signature so it surfaces as one issue, not forty —
  and find "this looks like that bug from March" by similarity.
- **Human-in-the-loop gating for the permanent suite.** Generated tests run
  immediately in the ephemeral job, but only enter the durable regression suite
  after a human approves them. Roll out as a ~90-day pilot on the
  highest-ROI/lowest-risk surface, running predictive selection in parallel
  with the full suite before trusting it to skip tests.

## Pragmatic MVP path

Resist building all of it at once. Minimum viable version that delivers real
value:

1. Harvest merged PRs → semantic diff → changed symbols + blast radius.
2. Coverage-map-based test selection (bootstrap maps from one full instrumented
   run).
3. LLM intent summary + risk classification per PR.
4. Differential testing on refactor-classified changes (cheapest high-signal
   win).
5. A daily report with attribution and confidence levels.

Then layer on predictive ML selection, generation, mutation gating, and traffic
replay as the system earns trust and accumulates the historical data those
stages need.

## Open questions (to make this concrete)

Nearly every choice above bends to stack and scale. To turn this map into a
concrete architecture with specific tools and a build order, we need:

- **Language(s)** — AST tooling, coverage instrumentation, and property-test
  libraries differ a lot.
- **Repo structure** — monorepo vs. polyrepo.
- **Services with replayable traffic?** — gates traffic-replay work.
- **Current suite size and flakiness** — sets the ROI and the starting surface.
