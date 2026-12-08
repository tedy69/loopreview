#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { Command, CommanderError, InvalidArgumentError, Option } from 'commander';
import { createReviewer, ReviewError, severities } from './index.js';
import type { ReportFormat } from './reporters.js';
import { renderReport } from './reporters.js';
import type { ReviewReport, Severity } from './types.js';

const info: unknown = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const version =
  typeof info === 'object' && info !== null && 'version' in info ? String(info.version) : '';
type Flags = { format?: ReportFormat; output?: string; failOn?: Severity; timeout?: number };
type DiffFlags = Flags & { base?: string; staged?: boolean };

function timeout(value: string): number {
  const ms = Number(value);
  if (!/^\d+$/.test(value) || !Number.isInteger(ms) || ms < 100 || ms > 240_000) {
    throw new InvalidArgumentError('Use a timeout from 100 to 240000 ms.');
  }
  return ms;
}

function flags(command: Command): Command {
  return command
    .addOption(
      new Option('--format <format>', 'report format').choices(['terminal', 'json', 'markdown']),
    )
    .option('--output <path>', 'create a new report file instead of writing to stdout')
    .addOption(
      new Option('--fail-on <severity>', 'exit 1 for findings at or above this severity').choices([
        ...severities,
      ]),
    )
    .option('--timeout <ms>', 'wall-clock review deadline', timeout);
}

async function render(report: ReviewReport, opts: Flags): Promise<void> {
  const format =
    opts.format ??
    (opts.output?.endsWith('.md')
      ? 'markdown'
      : opts.output?.endsWith('.json')
        ? 'json'
        : 'terminal');
  const text = renderReport(
    report,
    format,
    !opts.output && Boolean(process.stdout.isTTY) && process.env.NO_COLOR === undefined,
  );
  if (opts.output) {
    try {
      await writeFile(opts.output, text, { flag: 'wx', encoding: 'utf8', mode: 0o600 });
    } catch {
      throw new ReviewError(
        'OUTPUT',
        'Could not create the report. Check the path and choose a new filename.',
      );
    }
  } else {
    process.stdout.write(text);
  }
  const threshold = opts.failOn;
  // Report a partial result to automation as an execution failure.
  if (report.status === 'partial') process.exitCode = 2;
  else if (
    threshold &&
    report.findings.some((f) => severities.indexOf(f.severity) >= severities.indexOf(threshold))
  )
    process.exitCode = 1;
}

const abort = new AbortController();
const stop = () => abort.abort();
const optsFor = (workspace: string, options: Flags) => ({
  workspace,
  ...(options.timeout ? { limits: { timeoutMs: options.timeout } } : {}),
});

const cli = new Command()
  .name('loopreview')
  .description('Review repository files or tracked Git changes with Openloops.')
  .version(version)
  .showHelpAfterError()
  .exitOverride();

flags(
  cli
    .command('audit [workspace]')
    .description('review selected text files')
    .action(async (workspace: string | undefined, options: Flags) => {
      const reviewer = createReviewer(optsFor(workspace ?? '.', options));
      await render(await reviewer.review({ signal: abort.signal }), options);
    }),
);

flags(
  cli
    .command('diff [workspace]')
    .description('review tracked changes in a standalone Git checkout')
    .option('--base <revision>', 'compare the working tree with a commit or ref (default HEAD)')
    .option('--staged', 'review staged changes only')
    .action(async (workspace: string | undefined, options: DiffFlags) => {
      const reviewer = createReviewer(optsFor(workspace ?? '.', options));
      await render(
        await reviewer.reviewDiff({
          signal: abort.signal,
          ...(options.base === undefined ? {} : { base: options.base }),
          ...(options.staged === undefined ? {} : { staged: options.staged }),
        }),
        options,
      );
    }),
);

process.once('SIGINT', stop);
process.once('SIGTERM', stop);
try {
  await cli.parseAsync();
} catch (error) {
  if (error instanceof CommanderError) {
    process.exitCode = error.exitCode === 0 ? 0 : 2;
  } else {
    process.stderr.write(
      `${error instanceof ReviewError ? error.message : 'LoopReview could not complete the review.'}\n`,
    );
    process.exitCode = 2;
  }
} finally {
  process.removeListener('SIGINT', stop);
  process.removeListener('SIGTERM', stop);
}
