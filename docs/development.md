# Development

How to set up, run, test and extend the project. Commands are in the [README](../README.md#commands).

## Setup

- **Node 26** ([.nvmrc](../.nvmrc)) and **pnpm 12** (pinned in `package.json`'s `packageManager`).
- `pnpm install`. pnpm 12 refuses to install while a dependency's build script is unapproved; [pnpm-workspace.yaml](../pnpm-workspace.yaml) approves esbuild's, which tsx needs.
- `cp .env.example .env` and set `API_PROVIDER` and `API_KEY`. Every setting is documented in [.env.example](../.env.example) and validated in [src/config.ts](../src/config.ts); a bad value fails at start with a list of every problem.

You can work without any key: `API_PROVIDER=mock` returns canned output from [src/testing/mock-model.ts](../src/testing/mock-model.ts), and the tests always use it.

## Everyday commands

| Task | Command | Cost |
| --- | --- | --- |
| Type check | `pnpm typecheck` | free |
| Unit tests | `pnpm test` (or `pnpm test:watch`) | free, mock model |
| Run the app without a key | `API_PROVIDER=mock pnpm app` → http://localhost:4320 | free |
| Run the app for real | `pnpm app`, then enter a key in the page or set `API_KEY` | ~$0.02–0.03 per AI action |
| One S1 eval case | `pnpm eval --system s1 --cases con-01` | ~$0.025 |
| Guardrail effects on saved runs | `pnpm guardrails:report` | free |

Before a PR: `pnpm typecheck && pnpm test`. CI runs the same plus a mock eval and a Docker boot ([deployment.md](deployment.md)).

## Conventions

- **TypeScript, ES modules, run by tsx.** No build step: scripts import `.ts` files directly.
- **Zod at every boundary:** env ([config.ts](../src/config.ts)), investor input and model output ([schemas/](../src/schemas)), snapshots and labelled data. Schemas the model fills use `.nullable()`, not `.optional()`, because OpenAI's strict structured output needs every field present.
- **Code computes, the model explains.** Rules, exposure, beta gaps and fit live in [src/rules/](../src/rules) as pure functions. A number the model states is checked against the snapshot (metrics) and replaced by it (guardrail O3).
- **Tools never throw at the model.** Bad input becomes `{ error }` (see `run()` in [tools/index.ts](../src/tools/index.ts)), so an agent can read it and recover.
- **Everything is logged.** Use `callStructured` ([llm.ts](../src/llm.ts)) for model calls and the tool wrappers for data, so tokens, cost and latency land in `runs/<runId>/steps.jsonl`.
- **Provider SDKs only in [providers.ts](../src/providers.ts).** Everything else takes a `Config` and asks for a model by role (generator, orchestrator, subagent, judge).
- **Pure config.** `loadConfig(env)` reads nothing from disk; entry points call `loadConfigFromProcess()`, which loads `.env` first. Tests pass their own env.
- **Comments:** every function has a one-line `/** … */` saying what it returns or does; file headers explain the module's role and any non-obvious decision.
- **Commits:** what changed and why, in the subject and body; summaries of eval runs (`runs/*/summary.*`, `judge.*`) are committed, per-case logs are not.

## Tests

Vitest, in [test/](../test), one file per area (tools, systems, metrics, guardrails, app streaming, …). All run on the mock model and on temporary folders, so they need no key, network or gitignored data.

- Shared fixtures: [test/fixtures.ts](../test/fixtures.ts).
- Real committed data (snapshot, chunks, test set) is fair to use: it is frozen.
- To test a streamed app action, collect its events (see [test/app.test.ts](../test/app.test.ts)).

## Adding things

**A tool**
1. Write the plain function in [src/tools/index.ts](../src/tools/index.ts) using `run(ctx, name, input, fn)`, with a Zod input schema whose fields have `.describe()` text (the model reads it).
2. Export an AI SDK `tool()` wrapper next to the others for S2/S3.
3. Add tests in [test/tools.test.ts](../test/tools.test.ts).

**A system**
1. Implement `System` ([types.ts](../src/systems/types.ts)) in `src/systems/sN.ts`, returning `Output.parse(...)`.
2. Register it in [scripts/eval.ts](../scripts/eval.ts) (`SYSTEMS`) and, for the page, in `OTHER_SYSTEMS` in [src/app/stream.ts](../src/app/stream.ts).
3. Add its id to `SystemId` in [src/log.ts](../src/log.ts).

**A metric**
1. Compute it per case in `scoreCase` and aggregate it in `summarize` ([src/eval/metrics.ts](../src/eval/metrics.ts)); add a row with its target to `ROWS` in [runner.ts](../src/eval/runner.ts).
2. Re-score saved runs with `pnpm rescore runs/<runId> --reason "…"` so every run is scored by the same code.

**A guardrail pattern:** see [guardrails.md](guardrails.md#changing-the-patterns).

**A model or provider:** set `MODEL_<ROLE>` or `API_PROVIDER` in `.env`; add a price to `PRICES_PER_MTOK` in [config.ts](../src/config.ts), or its cost reports as unknown (never as $0).

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `ERR_PNPM_IGNORED_BUILDS` on install | a dependency's build script is not approved; add it under `allowBuilds` in `pnpm-workspace.yaml` |
| `node: bad option` or syntax errors | the shell's Node is older than 26; `nvm use` |
| `vectors for X are missing or stale` | local vector files are gitignored; run `pnpm ingest --stage embed` (~$0.07) or set `VECTOR_STORE=pinecone` |
| page warns "keyword ranking only (… key is missing)" | no embedding key for the request: set `EMBEDDING_API_KEY`, or use an OpenAI key in the page |
| `API_KEY is required` | set it in `.env`, or use `API_PROVIDER=mock`; only the app may start without one |
