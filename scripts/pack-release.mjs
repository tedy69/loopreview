import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const cwd = new URL('../', import.meta.url);
const npm = process.env.npm_execpath;
if (!npm) throw new Error('Run through npm run pack:release.');
const output = resolve(process.argv[2] ?? '.');
await mkdir(output, { recursive: true });
const stage = await mkdtemp(join(tmpdir(), 'loopreview-pack-'));
try {
  const pkg = JSON.parse(await readFile(new URL('package.json', cwd), 'utf8'));
  const lock = JSON.parse(await readFile(new URL('package-lock.json', cwd), 'utf8'));
  for (const path of pkg.files)
    await cp(new URL(path, cwd), join(stage, path), { recursive: true });
  pkg.files.push('npm-shrinkwrap.json');
  delete pkg.devDependencies;
  delete pkg.overrides;
  delete pkg.scripts;
  delete pkg.packageManager;
  delete lock.packages[''].devDependencies;
  for (const [key, dependency] of Object.entries(lock.packages)) {
    if (dependency.dev) delete lock.packages[key];
    else if (
      key &&
      (!dependency.resolved?.startsWith('https://registry.npmjs.org/') ||
        !dependency.integrity?.startsWith('sha512-'))
    ) {
      throw new Error('Expected exact registry and SHA-512 entries in the published lock.');
    }
  }
  await writeFile(join(stage, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`);
  await writeFile(join(stage, 'npm-shrinkwrap.json'), `${JSON.stringify(lock, null, 2)}\n`);
  const result = execFileSync(
    process.execPath,
    [npm, 'pack', '--ignore-scripts', '--json', '--pack-destination', output],
    {
      cwd: stage,
      encoding: 'utf8',
      timeout: 30_000,
    },
  );
  process.stdout.write(result);
} finally {
  await rm(stage, { recursive: true, force: true });
}
