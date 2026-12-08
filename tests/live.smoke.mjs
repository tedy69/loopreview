import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createReviewer } from '../dist/index.js';

const lines = [
  'export function parsePort(value: string): number {',
  '  const port = Number(value);',
  '  if (port < 1 && port > 65535) throw new RangeError("Invalid port");',
  '  return port;',
  '}',
];

test('approved live Openloops smoke', {
  skip: process.env.LOOPREVIEW_LIVE_SMOKE !== '1',
  timeout: 55_000,
}, async () => {
  assert.ok(process.env.LOOPREVIEW_ANTHROPIC_API_KEY, 'Set the dedicated smoke-test key.');
  const fixture = await mkdtemp(join(tmpdir(), 'loopreview-live-fixture-'));
  try {
    await writeFile(join(fixture, 'port.ts'), `${lines.join('\n')}\n`);
    const reviewer = createReviewer({
      workspace: fixture,
      mongoPort: Number(process.env.LOOPREVIEW_MONGO_PORT ?? 27017),
      limits: {
        maxFiles: 1,
        maxFileBytes: 1_024,
        maxContextBytes: 4_096,
        maxSteps: 4,
        maxToolCalls: 3,
        timeoutMs: 45_000,
      },
    });
    const report = await reviewer.review();
    assert.equal(report.schemaVersion, 1);
    assert.equal(report.status, 'completed');
    assert.ok(report.usage?.totalTokens > 0, 'Expect actual model usage.');
    assert.ok(report.filesInspected.includes('port.ts'), 'Expect an actual file read.');
    assert.ok(
      report.findings.some(
        (finding) =>
          finding.file === 'port.ts' &&
          finding.line > 0 &&
          lines[finding.line - 1]?.includes(finding.evidence),
      ),
      'Expect an evidence-supported finding in the fixture.',
    );
    process.stdout.write(
      `${JSON.stringify({
        model: 'claude-haiku-5-5',
        durationMs: report.durationMs,
        usage: report.usage,
        findings: report.findings.length,
      })}\n`,
    );
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});
