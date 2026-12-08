import type { Dirent } from 'node:fs';
import { constants } from 'node:fs';
import type { FileHandle } from 'node:fs/promises';
import { lstat, open, opendir, realpath, stat } from 'node:fs/promises';
import { basename, extname, isAbsolute, join, relative, sep } from 'node:path';
import ignore from 'ignore';
import { checkpoint, ReviewError } from './errors.js';
import { redact, safePathLabel } from './redaction.js';

const maxEntries = 6_000;
const maxDirectoryDepth = 10;
const folderNames = new Set([
  '.git',
  '.ssh',
  '.aws',
  '.gnupg',
  '.kube',
  '.idea',
  '.next',
  '.nuxt',
  '.output',
  'node_modules',
  'dist',
  'build',
  'out',
  'coverage',
  'vendor',
  'target',
  'credentials',
  'secrets',
  'fixtures-private',
]);
const allowedHidden = new Set([
  '.github',
  '.gitignore',
  '.dockerignore',
  '.eslintrc',
  '.prettierrc',
]);
const configFiles = new Set([
  'Dockerfile',
  'Makefile',
  'LICENSE',
  'Procfile',
  '.gitignore',
  '.dockerignore',
  '.eslintrc',
  '.prettierrc',
]);
const sourceExtensions = new Set([
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.yaml',
  '.yml',
  '.toml',
  '.md',
  '.mdx',
  '.txt',
  '.css',
  '.scss',
  '.html',
  '.py',
  '.go',
  '.rs',
  '.java',
  '.kt',
  '.rb',
  '.php',
  '.sql',
  '.sh',
  '.vue',
  '.svelte',
  '.graphql',
  '.tf',
]);

export function normalizeWorkspacePath(path: string): string | undefined {
  if (
    !path ||
    path.length > 350 ||
    isAbsolute(path) ||
    /[\\:\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(path)
  ) {
    return undefined;
  }
  const parts = path.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..' || /[ .]$/.test(part))) {
    return undefined;
  }
  return safePathLabel(path) ? parts.join('/') : undefined;
}

function allowedSegment(part: string): boolean {
  const lower = part.toLowerCase();
  return (
    !folderNames.has(lower) &&
    (!lower.startsWith('.') || allowedHidden.has(lower)) &&
    !/(?:^|[-_.])(?:credentials?|secrets?|kubeconfig)(?:[-_.]|$)/i.test(part) &&
    !/^(?:id_(?:rsa|dsa|ecdsa|ed25519)(?:\.pub)?|known_hosts|authorized_keys)$/i.test(part)
  );
}

export function isReviewablePath(path: string): boolean {
  if (!normalizeWorkspacePath(path) || !path.split('/').every(allowedSegment)) return false;
  const base = basename(path);
  if (
    /(?:\.min\.|\.bundle\.|\.generated\.|\.d\.[cm]?ts$|\.lock$|(?:^|-)lock\.json$|\.lock\.ya?ml$)/i.test(
      base,
    )
  ) {
    return false;
  }
  return configFiles.has(base) || sourceExtensions.has(extname(base).toLowerCase());
}

function inside(root: string, path: string): boolean {
  const remainder = relative(root, path);
  return remainder !== '..' && !remainder.startsWith(`..${sep}`) && !isAbsolute(remainder);
}

function priority(path: string): number {
  if (/^(package\.json|README(?:\.[^/]+)?|tsconfig(?:\.[^/]+)?\.json)$/i.test(path)) return 0;
  if (path.startsWith('src/')) return 1;
  return 2;
}

function sorted(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

interface IgnoreRule {
  folder: string;
  matcher: ReturnType<typeof ignore>;
}

export class Workspace {
  private constructor(
    readonly root: string,
    private readonly signal: AbortSignal,
  ) {}

  static async create(path: string, signal: AbortSignal): Promise<Workspace> {
    checkpoint(signal);
    if (process.platform !== 'linux' && process.platform !== 'darwin') {
      throw new ReviewError('CONFIG', 'Workspace reviews require Linux or macOS.');
    }
    try {
      const canonical = await realpath(path);
      if (!(await stat(canonical)).isDirectory()) throw new Error();
      return new Workspace(canonical, signal);
    } catch {
      throw new ReviewError('WORKSPACE', 'Choose an accessible directory as the workspace.');
    }
  }

  private async withHandle<T>(
    path: string,
    directory: boolean,
    fn: (file: FileHandle, anchored: string) => Promise<T>,
  ): Promise<T> {
    const handles: FileHandle[] = [];
    const parts = path ? path.split('/') : [];
    const directoryFlags = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW;
    try {
      if (process.platform === 'linux') {
        let candidate = this.root;
        for (let i = 0; i <= parts.length; i++) {
          const dir = i < parts.length || directory || !path;
          const handle = await open(
            candidate,
            dir ? directoryFlags : constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
          );
          handles.push(handle);
          const anchored = `/proc/self/fd/${handle.fd}`;
          const next = parts[i];
          if (next === undefined) return await fn(handle, anchored);
          candidate = join(anchored, next);
        }
      } else {
        let candidate = this.root;
        for (const part of parts) {
          candidate = join(candidate, part);
          if ((await lstat(candidate)).isSymbolicLink()) throw new Error();
        }
        const before = await lstat(candidate);
        const handle = await open(
          candidate,
          directory
            ? directoryFlags
            : constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
        );
        handles.push(handle);
        const [opened, canonical] = await Promise.all([handle.stat(), realpath(candidate)]);
        if (
          canonical !== candidate ||
          !inside(this.root, canonical) ||
          before.dev !== opened.dev ||
          before.ino !== opened.ino
        ) {
          throw new Error();
        }
        return await fn(handle, candidate);
      }
      throw new Error();
    } finally {
      await Promise.all(handles.map((handle) => handle.close()));
    }
  }

  private async read(path: string, cap: number): Promise<string | undefined> {
    if (!normalizeWorkspacePath(path)) return undefined;
    checkpoint(this.signal);
    try {
      return await this.withHandle(path, false, async (handle) => {
        const info = await handle.stat();
        if (!info.isFile() || info.nlink !== 1 || info.size > cap) return undefined;
        const bytes = Buffer.alloc(cap + 1);
        let size = 0;
        while (size < bytes.length) {
          const { bytesRead } = await handle.read(bytes, size, bytes.length - size, size);
          if (!bytesRead) break;
          size += bytesRead;
        }
        if (size > cap || bytes.subarray(0, size).includes(0)) return undefined;
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size));
      });
    } catch {
      return undefined;
    }
  }

  async readFile(path: string, cap: number): Promise<string | undefined> {
    if (!isReviewablePath(path)) return undefined;
    const text = await this.read(path, cap);
    return text === undefined ? undefined : redact(text.replace(/\r\n?/g, '\n'));
  }

  async listFiles(limit: number): Promise<{ paths: string[]; truncated: boolean }> {
    const paths: string[] = [];
    const directories: { path: string; rules: IgnoreRule[]; depth: number }[] = [
      { path: '', rules: [], depth: 0 },
    ];
    let scanned = 0;
    let truncated = false;
    for (const directory of directories) {
      checkpoint(this.signal);
      const ignorePath = directory.path ? `${directory.path}/.gitignore` : '.gitignore';
      const patterns = await this.read(ignorePath, 16_000);
      const rules = patterns
        ? [...directory.rules, { folder: directory.path, matcher: ignore().add(patterns) }]
        : directory.rules;
      const { entries, tooMany } = await this.readDirectory(directory.path, maxEntries - scanned);
      if (tooMany) {
        truncated = true;
        break;
      }
      scanned += entries.length;
      for (const entry of entries) {
        const path = directory.path ? `${directory.path}/${entry.name}` : entry.name;
        if (!normalizeWorkspacePath(path) || !allowedSegment(entry.name) || entry.isSymbolicLink())
          continue;
        if (this.ignored(path, entry.isDirectory(), rules)) continue;
        if (entry.isDirectory() && directory.depth < maxDirectoryDepth) {
          directories.push({ path, rules, depth: directory.depth + 1 });
        } else if (entry.isFile() && isReviewablePath(path)) {
          paths.push(path);
        }
      }
    }
    paths.sort((a, b) => priority(a) - priority(b) || sorted(a, b));
    return { paths: paths.slice(0, limit), truncated: truncated || paths.length > limit };
  }

  private ignored(path: string, directory: boolean, rules: IgnoreRule[]): boolean {
    let excluded = false;
    const suffix = directory ? '/' : '';
    for (const { folder, matcher } of rules) {
      if (folder && !path.startsWith(`${folder}/`)) continue;
      const localPath = folder ? path.slice(folder.length + 1) : path;
      const result = matcher.test(localPath + suffix);
      if (result.ignored) excluded = true;
      if (result.unignored) excluded = false;
    }
    return excluded;
  }

  private async readDirectory(
    path: string,
    limit: number,
  ): Promise<{ entries: Dirent[]; tooMany: boolean }> {
    try {
      return await this.withHandle(path, true, async (_, anchor) => {
        const entries: Dirent[] = [];
        for await (const entry of await opendir(anchor)) {
          if (entries.length >= limit) return { entries: [], tooMany: true };
          entries.push(entry);
        }
        entries.sort((a, b) => sorted(a.name, b.name));
        return { entries, tooMany: false };
      });
    } catch {
      return { entries: [], tooMany: false };
    }
  }
}
