import type { Config, Scope } from './config.js';
import { ReviewError } from './errors.js';
import { verifyRuntimePins } from './pins.js';

const abort = new AbortController();
process.on('message', (message) => {
  if (message === 'abort') abort.abort();
});
process.once('message', async (message) => {
  // The private IPC channel is created by the SDK. It never accepts messages from the workspace.
  const { config, scope, apiKey } = message as { config: Config; scope: Scope; apiKey: string };
  try {
    verifyRuntimePins();
    const { runOpenloops } = await import('./openloops.js');
    const report = await runOpenloops(config, scope, apiKey, abort.signal);
    process.send?.({ report });
  } catch (error) {
    const failure =
      error instanceof ReviewError ? error : new ReviewError('RUNTIME', 'Review worker failed.');
    process.send?.({ error: { code: failure.code, message: failure.message } });
  } finally {
    process.disconnect();
  }
});
