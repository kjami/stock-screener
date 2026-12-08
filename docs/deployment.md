# Deployment

The demo runs on Render's free plan as a Docker web service. GitHub Actions decides when it deploys: only after the tests, a mock eval, a container boot check and a real-model eval gate pass.

```mermaid
flowchart LR
  PR[pull request] --> C[checks<br/>typecheck, tests, mock eval,<br/>Docker build + boot]
  M[merge to main] --> C
  C --> G[eval-gate<br/>S1 on 6 cases, real model<br/>pnpm eval:gate]
  G --> D[deploy<br/>Render deploy hook,<br/>wait for /api/health = commit]
  K[every 10 min] --> P[keep-alive<br/>ping /api/health]
```

## Files

| File | Role |
| --- | --- |
| [Dockerfile](../Dockerfile) | `node:26-slim`, pnpm installed with npm (Node 25+ ships no corepack), runs `node --import tsx scripts/app-server.ts` on `0.0.0.0:4320` |
| [.dockerignore](../.dockerignore) | keeps the image to code, committed data and committed run summaries |
| [render.yaml](../render.yaml) | Render Blueprint: free web service, Docker, auto-deploy **off**, health check `/api/health`, env vars |
| [.github/workflows/ci-deploy.yml](../.github/workflows/ci-deploy.yml) | jobs `checks`, `eval-gate`, `deploy` |
| [.github/workflows/keep-alive.yml](../.github/workflows/keep-alive.yml) | the 10-minute ping |
| [scripts/eval-gate.ts](../scripts/eval-gate.ts) | the gate's thresholds ([evaluation.md](evaluation.md#the-eval-gate)) |

## CI and deploy workflow

| Job | Runs on | Does | Cost |
| --- | --- | --- | --- |
| `checks` | every PR and push | `pnpm typecheck`, `pnpm test`, mock smoke and mock S1 eval, `docker build`, boot the image and check `/`, `/api/health`, `/api/meta`, `/api/results` return 200 and AI routes return 401 without a key | free |
| `eval-gate` | push to `main`, manual runs | S1 on 6 cases with the real model, then `pnpm eval:gate`; the run folder is kept as an artifact for 14 days | ~$0.15 |
| `deploy` | `main` only, after both | POSTs the Render deploy hook with `ref=<commit>`, then polls `/api/health` until `commit` matches (up to 15 minutes) | free |

**Manual runs:** Actions → CI and deploy → Run workflow. `skip_eval` deploys on the tests alone; `deploy` off runs the checks only.

**Settings** (Settings → Secrets and variables → Actions):

| Name | Kind | Used by |
| --- | --- | --- |
| `OPENAI_API_KEY` | secret | eval gate only; never set on Render |
| `PINECONE_API_KEY` | secret | eval gate (10-K search) |
| `RENDER_DEPLOY_HOOK` | secret | deploy |
| `DEMO_URL` | variable | deploy check and keep-alive (currently `https://stock-screener.kish.rocks`) |
| `EVAL_CASES` | variable, optional | the gate's case ids |

## Render service

Environment (set in the dashboard; `render.yaml` declares all but `EMBEDDING_PROVIDER` and `EMBEDDING_MODEL`): `MODEL_GENERATOR`, `MODEL_ORCHESTRATOR`, `MODEL_SUBAGENT`, `REASONING_EFFORT` (the evaluated S1 settings), `VECTOR_STORE=pinecone`, `PINECONE_INDEX`, `PINECONE_API_KEY`, `EMBEDDING_PROVIDER=openai`, `EMBEDDING_MODEL=text-embedding-3-small`, `EMBEDDING_API_KEY`. Render sets `PORT` and `RENDER_GIT_COMMIT`.

**No `API_KEY` on Render.** Visitors type their own key in the page; without one, AI requests return 401. A server key would pay for every visitor (~$0.02–0.03 per AI action); if you add one, use a separate OpenAI project key with a monthly budget limit. The server does pay for query embeddings through `EMBEDDING_API_KEY` (fractions of a cent), so 10-K search stays dense+keyword for visitors with Anthropic or Google keys.

**Free plan limits:** a service sleeps after 15 minutes without traffic (waking takes about a minute), and Render may restart it at any time. One always-awake service fits in the 750 free hours a month. The keep-alive workflow pings twice per run, 7 minutes apart, because scheduled runs often start late. GitHub disables schedules after 60 days without repository activity; re-enable it in the Actions tab.

## Lessons from setting it up

| Symptom | Cause | Fix |
| --- | --- | --- |
| Docker build: `corepack: not found` | Node 25+ no longer bundles corepack | install pnpm with `npm install -g pnpm@<version>` |
| CI install: `ERR_PNPM_IGNORED_BUILDS` | pnpm 12 needs build scripts approved | `allowBuilds` in `pnpm-workspace.yaml` |
| A setting saved in Render has no effect | Render applies env var changes only on a restart or deploy | Manual Deploy → Restart service, or save with "Save and deploy"; check `startedAt` in `/api/health` |
| "The stream ended before the AI finished" | the service restarted during a request (a deploy or a settings change) | retry; check Render's logs for a restart or `Out of memory` |
| Custom domain: `NXDOMAIN` on one machine | the local ISP resolver cached "not found" from before the CNAME existed (up to the zone's negative TTL, 1 hour) | wait, or use another resolver (1.1.1.1); public DNS already resolves it |
| Actions warning: Node.js 20 is deprecated | old major versions of actions | use their Node 24 majors (checkout, setup-node, pnpm/action-setup, upload-artifact) |

## Running the image locally

```bash
docker build -t stock-screener .
docker run -p 4320:4320 -e VECTOR_STORE=pinecone -e PINECONE_API_KEY=… stock-screener
```

Then open http://localhost:4320 and enter a key in the page.
