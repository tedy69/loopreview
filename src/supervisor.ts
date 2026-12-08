import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { Config, Scope } from './config.js';
import type { ReviewErrorCode } from './errors.js';
import { checkpoint, ReviewError } from './errors.js';
import type { ReviewReport } from './types.js';

type Reply = { report: ReviewReport } | { error: { code: ReviewErrorCode; message: string } };

export async function runWorker(
  config: Config,
  scope: Scope,
  signal: AbortSignal,
  apiKey: string,
  moduleURL = new URL('./worker.js', import.meta.url),
): Promise<ReviewReport> {
  checkpoint(signal);
  return new Promise((resolve, reject) => {
    const child = fork(fileURLToPath(moduleURL), [], {
      env: { PATH: '/usr/bin:/bin', HOME: '/nonexistent', NODE_ENV: 'production', TZ: 'UTC' },
      cwd: fileURLToPath(new URL('.', import.meta.url)),
      execArgv: [],
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      detached: process.platform !== 'win32',
    });
    let reply: Reply | undefined;
    let failure: ReviewError | undefined;
    let forceTimer: NodeJS.Timeout | undefined;

    const killGroup = () => {
      if (!child.pid) return;
      try {
        if (process.platform === 'win32') child.kill('SIGKILL');
        else process.kill(-child.pid, 'SIGKILL');
      } catch {
        // The worker may have already exited.
      }
    };
    const stop = (error: ReviewError, graceMs: number) => {
      if (failure) return;
      failure = error;
      if (child.connected) child.send('abort', () => {});
      if (graceMs === 0) killGroup();
      else forceTimer = setTimeout(killGroup, graceMs);
    };
    const cancelled = () => stop(new ReviewError('ABORTED', 'Review cancelled.'), 350);
    const deadline = setTimeout(
      () => stop(new ReviewError('TIMEOUT', 'Review exceeded its time limit.'), 0),
      config.limits.timeoutMs,
    );
    signal.addEventListener('abort', cancelled, { once: true });
    child.on('error', () => stop(new ReviewError('RUNTIME', 'Review worker could not start.'), 0));
    child.once('message', (message) => {
      reply = message as Reply;
    });
    child.once('close', () => {
      clearTimeout(deadline);
      clearTimeout(forceTimer);
      signal.removeEventListener('abort', cancelled);
      if (failure) reject(failure);
      else if (reply && 'report' in reply) resolve(reply.report);
      else if (reply && 'error' in reply)
        reject(new ReviewError(reply.error.code, reply.error.message));
      else reject(new ReviewError('RUNTIME', 'Review worker exited before returning a result.'));
    });
    if (signal.aborted) cancelled();
    else {
      child.send({ config, scope, apiKey }, (error) => {
        if (error)
          stop(new ReviewError('RUNTIME', 'Review worker could not receive its configuration.'), 0);
      });
    }
  });
}
