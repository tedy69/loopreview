# Openloops integration

LoopReview pins Openloops 0.27.0 and its Nanosaas 0.15.0 peer. The published
Openloops declarations and audited source commit
b13f0ffd9d812fd3765268a7ff52c1103e01cba6 define the integration below.
[Upstream integration guide](https://github.com/jbarcosdev/openloops/blob/b13f0ffd9d812fd3765268a7ff52c1103e01cba6/docs/integration-guide.md)

| API                                               | Use in LoopReview                                                                                                                                                                 |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Agent and AgentLoop from openloops/core           | Each review uses a new agent and a loop with one review node. The wrapper bounds its model turns independently.                                                                   |
| Tool from openloops/tools                         | The agent registers four real Openloops tools. The custom node invokes only these tools after validating the model's name and arguments with Zod.                                 |
| LLMClient from openloops/clients                  | Sends typed messages and tool descriptions to Anthropic and returns tool calls, response text and provider-reported usage. Types are inferred from the exported method signature. |
| configure and runWithConfigs from nanosaas/common | Set the local database and per-process app configuration. The secret context only contains the explicit provider key and timeout settings.                                        |
| getMongoDBClient from nanosaas/db                 | Uses a disposable database per review, drops it after a normal run and closes the client.                                                                                         |

The custom loop bypasses dynamic MCP discovery and the conversation confirmation
path by never calling the harness tool-discovery or approval methods. The model
can select among four read-only tools. LoopReview interprets and validates that
selection. It accepts a finding only when its category, path, line, side and
quoted evidence can be matched to a tool response. No LLM prompt can extend that
authorization.

## Persistence and model configuration

The audited Agent preflight creates a chat, checks its actor context and
persists state before the custom node starts. The public Agent has no supported
in-memory mode. Starting a MongoDB container with the optional Compose file
provides the required server.

```sh
docker compose up -d mongo
```

The Compose port binds to host loopback for a dedicated review environment.
Use it only on a disposable machine with no other users or applications using
that port. Per-review collections live in a randomly named database. Check and
destroy the disposable database service after an interrupted run. Openloops may
persist raw model responses, prompt metadata, chats and diagnostics in that
database. The parent discards worker diagnostics to keep stdout machine-readable.

A separately approved live test requires a dedicated Anthropic key configured as
LOOPREVIEW_ANTHROPIC_API_KEY and a controlled egress policy for the provider. No
real model or production MongoDB service is used by the ordinary CI suite. Run
the paid test only after authorization, by setting LOOPREVIEW_LIVE_SMOKE=1 and
running npm run test:smoke after build. The opt-in credential must be set in the
environment, never in source or fixtures.

## Cancellation and errors

Openloops Agent.run has no AbortSignal. Agent.stopAgent requests a cooperative
stop at a loop boundary. LoopReview also runs each review in a child process with
a clean environment. On cancellation it allows a brief cleanup window, then
terminates the process group. On deadline it terminates immediately. An aborted
provider attempt may already have consumed tokens. A hard stop can prevent
database cleanup.

SDK calls reject with ReviewError. Failures surfaced by the Openloops Agent omit
raw provider errors from the report. Reports include token usage only when the
provider returned counts, and omit costs. The SDK compiles with strict optional
properties. skipLibCheck isolates incompatible declarations published by Nanosaas
while keeping strict checking on LoopReview's source.

[Agent contract](https://github.com/jbarcosdev/openloops/blob/b13f0ffd9d812fd3765268a7ff52c1103e01cba6/src/harness/agent-loop.ts) · [Stopping an agent](https://github.com/jbarcosdev/openloops/blob/b13f0ffd9d812fd3765268a7ff52c1103e01cba6/docs/agent.md#stopping-a-running-turn)

## Installed versions

The release archive carries the reviewed runtime shrinkwrap and declares exact
dependencies for security-sensitive packages. An npm consumer can have another
dependency graph or hoisting layout. The worker verifies the actual Openloops
and Nanosaas resolution paths and required dependency versions before importing
the engine. It refuses version mismatches or separate Nanosaas copies, which
could otherwise bypass the worker's MongoDB configuration.
