import { createReviewer } from '@tedy69/loopreview';

const reviewer = createReviewer({
  workspace: process.cwd(),
  rules: ['security', 'architecture'],
  limits: { maxFiles: 12, timeoutMs: 45_000 },
});

const signal = AbortSignal.timeout(45_000);
const result = await reviewer.review({ signal });
process.stdout.write(`${JSON.stringify(result)}\n`);
