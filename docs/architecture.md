# Architecture

1. The CLI or SDK validates configuration and starts one child process. The child
   receives an explicit model key via private IPC. It receives neither the parent
   environment nor Node preloads.
2. Workspace code selects and authorizes repository-relative paths. Linux file
   reads walk pinned directory descriptors with O_NOFOLLOW. The Git adapter
   accepts only a local standalone checkout, validates metadata and runs bounded
   Git commands with standard configuration. Untracked files are omitted in diff mode.
3. A custom Openloops loop executes a bounded read-only review. A local tool
   registry checks names, arguments, path eligibility, output size and remaining
   context. External content appears as tool data. The model does not issue Git
   arguments or manage MongoDB. Anthropic is the only configured provider.
4. The report validator checks the response schema and confirms excerpts against
   recorded lines. Unsupported findings are discarded. The report identifies
   partial coverage and includes provider usage when available.

## Scope and limits

The SDK exposes conservative configurable limits for files, file bytes, total
collected tool output, patch bytes, model requests, tool invocations, report
JSON size and elapsed time. The defaults are 32 files, 20 KB per file, 32 KB of
collected context, 20 KB of patches, six model requests, ten tool calls, 24 KB
of report JSON and 60 seconds. Replayed message history can count as model
input more than once. The public Openloops client supplies no per-call output
token cap. Use a dedicated provider spending limit. The report JSON cap describes
the canonical report data, before Markdown or terminal formatting.

The workspace walker honors bounded root and nested .gitignore files. Hidden
files are skipped apart from a small set of project configuration files.
Sensitive paths, links, hard-linked files, binary and oversized files,
lockfiles and common generated directories are excluded from file reads.
Previously tracked Git paths can appear in a diff even if added to .gitignore.
Symlink and binary patches are omitted before any model call. Only fresh static
snapshots are suitable for untrusted repositories. On macOS, file identity and
realpath checks reduce symlink races. Review only a stable snapshot there.

Remote or linked Git checkouts, submodules, exotic Git configuration, external
filters and repos above the metadata scan limits may be unsupported. Run from a
standard local checkout. Evidence checks authenticate a citation to the reviewed
content. Human judgment remains necessary to decide whether a finding is correct.
