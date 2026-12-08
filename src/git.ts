import { execFile } from 'node:child_process';
import { lstat, opendir } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { checkpoint, ReviewError } from './errors.js';
import { redact } from './redaction.js';
import { isReviewablePath } from './workspace.js';

const run = promisify(execFile);
const environment = {
  PATH: '/usr/bin:/bin',
  HOME: '/nonexistent',
  LANG: 'C',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
  GIT_ATTR_NOSYSTEM: '1',
  GIT_PAGER: 'cat',
  GIT_OPTIONAL_LOCKS: '0',
  GIT_TERMINAL_PROMPT: '0',
  GIT_NO_REPLACE_OBJECTS: '1',
  GIT_NO_LAZY_FETCH: '1',
};
const safeConfig =
  /^(?:core\.(?:repositoryformatversion|filemode|bare|logallrefupdates|ignorecase|precomposeunicode|symlinks|autocrlf|eol)|extensions\.objectformat|user\.(?:name|email)|remote\.[^.\r\n]+\.(?:url|pushurl|fetch)|branch\.[^.\r\n]+\.(?:remote|merge|pushremote)|init\.defaultbranch)$/i;

class GitOutputLimit extends Error {}
export type DiffChange = { status: string; path: string; previousPath?: string };
export interface PatchLine {
  file: string;
  side: 'before' | 'after';
  line: number;
  text: string;
}
export interface GitDiff {
  changes: DiffChange[];
  patches: { path: string; text: string }[];
  lines: PatchLine[];
  warnings: string[];
}

async function git(
  root: string,
  args: string[],
  signal: AbortSignal,
  maxBuffer: number,
): Promise<Buffer> {
  checkpoint(signal);
  try {
    const result = await run(
      '/usr/bin/git',
      [
        '--no-pager',
        '--literal-pathspecs',
        '-c',
        'core.hooksPath=/dev/null',
        '-c',
        'core.fsmonitor=false',
        '-c',
        'core.quotePath=false',
        '-c',
        'protocol.allow=never',
        ...args,
      ],
      { cwd: root, env: environment, encoding: 'buffer', signal, timeout: 10_000, maxBuffer },
    );
    return result.stdout;
  } catch (error) {
    checkpoint(signal);
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'
    ) {
      throw new GitOutputLimit();
    }
    throw new ReviewError(
      'GIT',
      'Git could not read this repository or revision. Check the workspace and ref.',
    );
  }
}

async function safeGitMetadata(root: string, signal: AbortSignal): Promise<void> {
  const gitDirectory = join(root, '.git');
  try {
    const directory = await lstat(gitDirectory);
    const config = await lstat(join(gitDirectory, 'config'));
    if (
      !directory.isDirectory() ||
      directory.isSymbolicLink() ||
      !config.isFile() ||
      config.nlink !== 1 ||
      config.size > 24_000
    ) {
      throw new Error();
    }
    const directories = [gitDirectory];
    let entries = 0;
    for (const path of directories) {
      checkpoint(signal);
      for await (const entry of await opendir(path)) {
        entries++;
        if (
          entries > 60_000 ||
          (!entry.isDirectory() && !entry.isFile()) ||
          /^(?:alternates|http-alternates|commondir|gitdir|config\.worktree|worktrees|modules)$/i.test(
            entry.name,
          )
        ) {
          throw new Error();
        }
        if (entry.isDirectory() && entry.name !== 'hooks') directories.push(join(path, entry.name));
      }
    }
    const keys = await git(
      root,
      [
        'config',
        '--file',
        join(gitDirectory, 'config'),
        '--no-includes',
        '--null',
        '--name-only',
        '--list',
      ],
      signal,
      24_000,
    );
    if (
      keys
        .toString('utf8')
        .split('\0')
        .some((key) => key && !safeConfig.test(key))
    ) {
      throw new Error();
    }
  } catch {
    checkpoint(signal);
    throw new ReviewError(
      'GIT',
      'Diff review requires a standalone Git checkout with standard local configuration and no linked metadata.',
    );
  }
}

function changedPaths(bytes: Buffer, limit: number): { changes: DiffChange[]; omitted: boolean } {
  let tokens: string[];
  try {
    tokens = new TextDecoder('utf-8', { fatal: true }).decode(bytes).split('\0');
  } catch {
    throw new ReviewError('GIT', 'Git returned a path that is not valid UTF-8.');
  }
  const changes: DiffChange[] = [];
  let omitted = false;
  for (let i = 0; i < tokens.length - 1; ) {
    const status = tokens[i++];
    const first = tokens[i++];
    if (!status || !first) break;
    const isRename = status.startsWith('R') || status.startsWith('C');
    const path = isRename ? tokens[i++] : first;
    if (
      !path ||
      !isReviewablePath(path) ||
      (isRename && !isReviewablePath(first)) ||
      changes.length >= limit
    ) {
      omitted = true;
      continue;
    }
    changes.push(isRename ? { status, path, previousPath: first } : { status, path });
  }
  return { changes, omitted };
}

function patchLines(patch: string, change: DiffChange): PatchLine[] {
  const lines: PatchLine[] = [];
  let before = 0;
  let after = 0;
  let hunk = false;
  for (const row of patch.split('\n')) {
    const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(row);
    if (header) {
      before = Number(header[1]);
      after = Number(header[2]);
      hunk = true;
    } else if (hunk && row.startsWith('-')) {
      lines.push({
        side: 'before',
        file: change.previousPath ?? change.path,
        line: before++,
        text: row.slice(1),
      });
    } else if (hunk && row.startsWith('+')) {
      lines.push({ side: 'after', file: change.path, line: after++, text: row.slice(1) });
    } else if (hunk && row.startsWith(' ')) {
      before++;
      after++;
    }
  }
  return lines;
}

export async function getDiff(
  root: string,
  options: { base: string; staged: boolean; maxBytes: number; maxFiles: number },
  signal: AbortSignal,
): Promise<GitDiff> {
  await safeGitMetadata(root, signal);
  const base = options.staged
    ? ['--cached']
    : [
        (
          await git(
            root,
            ['rev-parse', '--verify', '--end-of-options', `${options.base}^{commit}`],
            signal,
            1_024,
          )
        )
          .toString('utf8')
          .trim(),
      ];
  if (!options.staged && !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(base[0] ?? '')) {
    throw new ReviewError('GIT', 'The base must resolve to exactly one commit.');
  }
  const mode = [
    'diff',
    '--no-ext-diff',
    '--no-textconv',
    '--no-color',
    '--no-relative',
    '--ignore-submodules=all',
    '--find-renames',
    '-l100',
    ...base,
  ];
  const warnings: string[] = [];
  let list: ReturnType<typeof changedPaths>;
  try {
    list = changedPaths(
      await git(root, [...mode, '--name-status', '-z', '--'], signal, 256_000),
      options.maxFiles,
    );
  } catch (error) {
    if (!(error instanceof GitOutputLimit)) throw error;
    return {
      changes: [],
      patches: [],
      lines: [],
      warnings: ['Changed-file list exceeded the Git output limit.'],
    };
  }
  if (list.omitted) warnings.push('Some changed files were excluded by path or file-count limits.');

  const patches: GitDiff['patches'] = [];
  const lines: PatchLine[] = [];
  let remaining = options.maxBytes;
  let skipped = 0;
  for (const change of list.changes) {
    if (remaining < 128) {
      skipped++;
      continue;
    }
    const paths = change.previousPath ? [change.previousPath, change.path] : [change.path];
    try {
      const bytes = await git(
        root,
        [...mode, '--unified=2', '--patch', '--', ...paths],
        signal,
        remaining,
      );
      const text = redact(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
      if (
        /\b(?:120000|160000)\b/.test(text.split(/^@@ /m, 1)[0] ?? '') ||
        /^(?:Binary files |GIT binary patch)/m.test(text)
      ) {
        skipped++;
        continue;
      }
      const size = Buffer.byteLength(text);
      if (size > remaining) {
        skipped++;
        continue;
      }
      remaining -= size;
      patches.push({ path: change.path, text });
      lines.push(...patchLines(text, change));
    } catch (error) {
      if (!(error instanceof GitOutputLimit) && !(error instanceof TypeError)) throw error;
      skipped++;
    }
  }
  if (skipped)
    warnings.push(
      'Some patches were skipped because they were binary, special, non-UTF-8 or over budget.',
    );
  return { changes: list.changes, patches, lines, warnings };
}
