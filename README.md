# LoopReview

![License: MIT](https://img.shields.io/badge/license-MIT-blue)

Review selected repository files or tracked Git changes with Openloops. Each
reported finding cites a file, line and excerpt that LoopReview checked against
the material the model received.

Use LoopReview for a second pass over a change you own. It looks for concrete
security concerns, maintainability issues and architecture inconsistencies. Use
your normal scanners and human review for decisions that need independent verification.

## Run a review

Requirements are Node.js 22.19 or newer, Git for diff reviews, a disposable
MongoDB service on IPv4 loopback, and a dedicated Anthropic key for an approved
live run. Use synthetic fixtures during development. See the
[Openloops integration notes](docs/openloops-integration.md) for the database setup.

After a release, install the package with scripts disabled.

```sh
npm install --ignore-scripts @tedy69/loopreview
```

For a local assessment, substitute the inspected release tarball for the package
name. Command examples below assume the package binary is on your PATH. For a
project-local install, use your package script or npm exec with offline resolution.

```sh
loopreview audit .
loopreview audit ./src --format json
loopreview diff
loopreview diff --staged
loopreview diff --base HEAD~1
loopreview diff --format markdown --output review.md --fail-on high
```

- Set LOOPREVIEW_ANTHROPIC_API_KEY inside the disposable review environment. The review uses Anthropic claude-haiku-5-5 through Openloops.
- The CLI uses MongoDB on 127.0.0.1:27017. The SDK also accepts a loopback port.
- The default Git comparison is the tracked working tree against HEAD, including staged and unstaged changes. Use --staged for index-only changes. Untracked files are excluded from diffs.
- JSON is the sole stdout output in JSON mode. An output path creates a new file. An existing report is preserved.
- The exit codes are 0 for a complete review, 1 for findings at or above an explicit --fail-on threshold, and 2 for invalid input, execution failure, cancellation or a partial result. NO_COLOR turns off terminal colors.

## TypeScript SDK

```ts
import { createReviewer, ReviewError } from '@tedy69/loopreview';

const review = createReviewer({
  workspace: process.cwd(),
  rules: ['security', 'maintainability', 'architecture'],
  limits: { maxFiles: 24, timeoutMs: 45_000 },
});

const controller = new AbortController();

try {
  const report = await review.reviewDiff({ base: 'HEAD', signal: controller.signal });
  console.log(report.findings);
} catch (error) {
  if (error instanceof ReviewError) console.error(error.code, error.message);
  else throw error;
}
```

[SDK example](examples/sdk.mts) · [CLI example](examples/cli.md)

An offline fixture test produces a finding such as this one.

```text
MEDIUM · Limit input size
src.ts:2
  The input reaches JSON parsing without a size check.
  Evidence: return JSON.parse(body);
  Recommendation: Reject oversized bodies before parsing.
```

## Boundaries

```mermaid
flowchart LR
  A["CLI or SDK"] --> B["Disposable review process"]
  B --> C["Openloops Agent and custom loop"]
  C --> D["Allowlisted read-only tools"]
  D --> E["Selected workspace files and Git patches"]
  E --> D
  D --> C
  C --> F["Anthropic via Openloops"]
  C --> G[("Disposable loopback MongoDB")]
  C --> H["Evidence validator and report"]
```

The review sends redacted excerpts, filenames, normalized package metadata and
patches to the selected model. Openloops also records agent and model data in
MongoDB. A review creates a randomly named database and drops it when the worker
can run cleanup. A forced termination can leave that database behind. Remove the
disposable service after the session. Keep confidential repositories and
production credentials out of this environment. Redaction is heuristic.

Review tools enforce path, file, context, tool-call, model-step and Git output
limits outside the model. The model cannot add tools or select outbound
destinations. MCP, automation, external writes, telemetry and shell tools are
absent from LoopReview's execution path. The wrapper launches Git with literal
arguments for diff reads. Git diff support requires a stable standalone checkout
with standard config, without linked worktrees, Git alternates or custom
configuration includes. Linux provides the strongest workspace boundary via
directory file descriptors. See [security](SECURITY.md) and
[architecture](docs/architecture.md).

## Develop

Use Node.js 22.19 or newer and npm 11.21.3. Install and test in a disposable
environment. Offline tests use synthetic projects and deterministic model
responses.

```sh
npm ci --ignore-scripts
npm run lint
npm run typecheck
npm run build
npm test
npm pack --dry-run --ignore-scripts
npm run pack:release -- /tmp/loopreview-release
npm run inspect:pack -- /tmp/loopreview-release/tedy69-loopreview-0.1.0.tgz
```

See [contributing](CONTRIBUTING.md), the [changelog](CHANGELOG.md) and the
[release procedure](docs/release.md). LoopReview is released under [MIT](LICENSE)
and uses [Openloops](https://github.com/jbarcosdev/openloops) by Jose Barcos.
LoopReview is an independent project.
