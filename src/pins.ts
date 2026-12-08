import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join } from 'node:path';
import { ReviewError } from './errors.js';

const root = createRequire(import.meta.url);
const expected = {
  openloops: '0.27.0',
  nanosaas: '0.15.0',
  '@earendil-works/pi-ai': '1.7.0',
  '@modelcontextprotocol/sdk': '1.32.2',
  mongodb: '7.9.1',
  pino: '10.4.0',
  croner: '11.0.1',
  'iso-data': '0.1.0',
  bcryptjs: '3.0.3',
  jsonwebtoken: '9.0.3',
  protobufjs: '7.6.6',
} as const;

function checkedEntry(
  name: keyof typeof expected,
  specifier: string,
  resolver: ReturnType<typeof createRequire>,
): string {
  const entry = resolver.resolve(specifier);
  let directory = dirname(entry);
  for (let depth = 0; depth < 10; depth++) {
    const file = join(directory, 'package.json');
    let metadata: unknown;
    try {
      metadata = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      // Package manifests are sometimes above nested export directories.
    }
    if (
      typeof metadata === 'object' &&
      metadata !== null &&
      'name' in metadata &&
      metadata.name === name
    ) {
      if ('version' in metadata && metadata.version === expected[name]) return entry;
      break;
    }
    const parent = dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  throw new ReviewError(
    'CONFIG',
    `Resolved dependency must match its audited version: ${name}@${expected[name]}.`,
  );
}

function checkImportOnly(name: keyof typeof expected, resolver: ReturnType<typeof createRequire>) {
  for (const directory of resolver.resolve.paths(name) ?? []) {
    if (basename(directory) !== 'node_modules') continue;
    const installed = join(directory, name);
    if (!existsSync(installed)) continue;
    const file = join(installed, 'package.json');
    const metadata: unknown = JSON.parse(readFileSync(file, 'utf8'));
    if (
      typeof metadata === 'object' &&
      metadata !== null &&
      'name' in metadata &&
      metadata.name === name &&
      'version' in metadata &&
      metadata.version === expected[name]
    ) {
      return createRequire(file);
    }
    break;
  }
  throw new ReviewError(
    'CONFIG',
    'The installed ESM model SDK does not match the audited version.',
  );
}

export function verifyRuntimePins(): void {
  try {
    const openloops = createRequire(checkedEntry('openloops', 'openloops/core', root));
    const nano = checkedEntry('nanosaas', 'nanosaas/common', openloops);
    if (nano !== checkedEntry('nanosaas', 'nanosaas/common', root)) {
      throw new ReviewError(
        'CONFIG',
        'Openloops and LoopReview must share the same Nanosaas instance.',
      );
    }
    const nanosaas = createRequire(nano);
    const pi = checkImportOnly('@earendil-works/pi-ai', openloops);
    const google = createRequire(pi.resolve('@google/genai'));
    checkedEntry(
      '@modelcontextprotocol/sdk',
      '@modelcontextprotocol/sdk/client/streamableHttp.js',
      openloops,
    );
    checkedEntry('croner', 'croner', openloops);
    checkedEntry('protobufjs', 'protobufjs', google);
    for (const name of ['mongodb', 'pino', 'iso-data', 'bcryptjs', 'jsonwebtoken'] as const) {
      checkedEntry(name, name, nanosaas);
    }
  } catch (error) {
    if (error instanceof ReviewError) throw error;
    throw new ReviewError(
      'CONFIG',
      'Could not verify the installed Openloops dependency pins. Install from the reviewed package and lockfile.',
    );
  }
}
