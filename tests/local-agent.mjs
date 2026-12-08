import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseOptions } from '../dist/config.js';
import { runOpenloops } from '../dist/openloops.js';

test('real Openloops Agent and Mongo run the four-tool loop with a deterministic model', {
  skip: process.env.LOOPREVIEW_LOCAL_AGENT !== '1',
}, async () => {
  const config = parseOptions({
    workspace: fileURLToPath(new URL('./fixtures/project', import.meta.url)),
  });
  let turn = 0;
  const report = await runOpenloops(
    config,
    { mode: 'repository' },
    '',
    AbortSignal.timeout(15_000),
    async (messages, tools) => {
      if (++turn === 1) {
        assert.equal(tools.length, 4);
        return {
          stopReason: 'tool_use',
          text: '',
          toolCalls: [
            { id: 'fixture_tool', name: 'read_repository_file', arguments: { path: 'src.ts' } },
          ],
        };
      }
      assert.ok(
        messages.some(
          (message) =>
            message.role === 'tool' && message.content.includes('return JSON.parse(body);'),
        ),
      );
      return {
        stopReason: 'stop',
        toolCalls: [],
        text: JSON.stringify({
          findings: [
            {
              category: 'security',
              severity: 'medium',
              confidence: 'medium',
              title: 'Limit input size',
              description: 'The body reaches JSON parsing without a size check.',
              recommendation: 'Reject oversized bodies before parsing.',
              file: 'src.ts',
              line: 2,
              side: 'file',
              evidence: 'return JSON.parse(body);',
            },
          ],
        }),
      };
    },
  );
  assert.equal(report.status, 'completed');
  assert.equal(report.findings[0].file, 'src.ts');
  assert.deepEqual(report.filesInspected, ['src.ts']);
  assert.equal(report.usage, undefined);
});
