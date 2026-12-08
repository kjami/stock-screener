# Developer docs

Start with the [project README](../README.md) for setup and commands. These pages explain how the code fits together and how to change it safely.

| Page | Read it when you want to… |
| --- | --- |
| [Architecture](architecture.md) | understand the four systems (S0–S3), the modules and how a request flows through the app |
| [Development](development.md) | set up, run, test and add code (a tool, a system, a metric) |
| [Data pipeline](data-pipeline.md) | know where fundamentals, news and 10-K passages come from and how to refresh them |
| [Evaluation](evaluation.md) | run evals, read the metrics, use the LLM judge, or change the test set |
| [Guardrails](guardrails.md) | see what the input and output checks do, or add a pattern |
| [Deployment](deployment.md) | understand CI, the eval gate, the Render deploy and the keep-alive ping |

Also here:

- [decision-rule.md](decision-rule.md): how the winning system was chosen (fixed before any judge score existed).
- [failure-log.md](failure-log.md): failures and pivots from real runs and evals.

The design doc of record (problem, architecture, evaluation plan, guardrails) is a separate Claude Docs page; these pages describe the code as it is.
