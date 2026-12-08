import { randomBytes } from 'node:crypto';
import { configure, runWithConfigs } from 'nanosaas/common';
import { getMongoDBClient } from 'nanosaas/db';
import { LLMClient } from 'openloops/clients';
import type { AgentLoopNode } from 'openloops/core';
import { Agent, AgentLoop, AgentStatus } from 'openloops/core';
import type { Config, Scope } from './config.js';
import { checkpoint, ReviewError } from './errors.js';
import type { ReviewModel } from './review-engine.js';
import { createReviewSession } from './review-engine.js';
import type { ReviewReport } from './types.js';

export const modelName = 'claude-haiku-5-5';

class RepositoryLoop extends AgentLoop {
  override readonly initialNode = 'review';
  override readonly name = 'loopreview';
  override readonly version = '0.1.0';
  override readonly author = {
    name: 'Mochammad Tedy Fazrin',
    email: 'tedy69@users.noreply.github.com',
    website: 'https://tedyfazrin.com',
  };
  override readonly nodes: Record<string, AgentLoopNode>;

  constructor(review: AgentLoopNode) {
    super();
    this.nodes = { review };
  }
}

export async function runOpenloops(
  config: Config,
  scope: Scope,
  apiKey: string,
  signal: AbortSignal,
  testModel?: ReviewModel,
): Promise<ReviewReport> {
  const session = await createReviewSession(config, scope, signal);
  const database = `loopreview_${randomBytes(12).toString('hex')}`;
  configure({
    appName: 'loopreview',
    dbUri: `mongodb://127.0.0.1:${config.mongoPort}/?directConnection=true`,
    dbName: database,
  });
  return runWithConfigs(
    {
      ANTHROPIC_API_KEY: apiKey,
      LLM_CALL_TIMEOUT_MS: String(Math.min(config.limits.timeoutMs, 30_000)),
    },
    async () => {
      const mongo = getMongoDBClient();
      let connected = false;
      let report: ReviewReport | undefined;
      let failure: ReviewError | undefined;
      if (!mongo)
        throw new ReviewError('RUNTIME', 'MongoDB could not be configured for the review.');
      try {
        await mongo.connect();
        connected = true;
        checkpoint(signal);
        const actor = {
          userId: randomBytes(12).toString('hex'),
          profile: {},
          activeRoles: [],
          activePermissions: new Set<string>(),
          can: () => false,
          isAdmin: () => false,
        };
        let nodeError: ReviewError | undefined;
        const loop = new RepositoryLoop(async (ctx, harness) => {
          checkpoint(signal);
          const client = new LLMClient();
          const model: ReviewModel =
            testModel ??
            ((messages, tools) =>
              client.chat({
                origin: 'loopreview',
                sessionId: ctx.baseParams.sessionId,
                answerId: ctx.answerId,
                actor: ctx.actor,
                provider: 'anthropic',
                modelName,
                temperature: 0,
                messages,
                tools,
                toolChoice: tools.length ? 'auto' : 'none',
              }));
          try {
            report = await session.review(model);
          } catch (error) {
            nodeError =
              error instanceof ReviewError
                ? error
                : new ReviewError(
                    'MODEL',
                    'The model could not complete the review. Check its endpoint, key and limits.',
                  );
            throw nodeError;
          }
          checkpoint(signal);
          harness.reply('Review finished.');
          ctx.chat.state?.setStatus(AgentStatus.IDLE);
        });
        const agent = new Agent({ loop, tools: session.tools, strictMode: true, maxIterations: 1 });
        const onAbort = () => agent.stopAgent();
        signal.addEventListener('abort', onAbort, { once: true });
        try {
          const result = await agent.run({
            input: { message: 'Review the selected repository scope.' },
            actor,
            options: { modelProvider: 'anthropic', modelName, executionMode: 'interactive' },
          });
          checkpoint(signal);
          if (nodeError) throw nodeError;
          if (!report || result.error) {
            throw new ReviewError(
              'MODEL',
              'Openloops could not finish the review. Check the local MongoDB server and model credentials.',
            );
          }
        } finally {
          signal.removeEventListener('abort', onAbort);
        }
      } catch (error) {
        failure =
          error instanceof ReviewError
            ? error
            : new ReviewError(
                'RUNTIME',
                'The review could not connect to or finish using the disposable local MongoDB server.',
              );
      }
      try {
        if (connected) await (await mongo.db(database)).dropDatabase();
      } catch {
        failure ??= new ReviewError(
          'RUNTIME',
          'Could not remove the review database. Reset the disposable MongoDB service.',
        );
      } finally {
        await mongo.close(true).catch(() => undefined);
      }
      if (failure) throw failure;
      if (!report) throw new ReviewError('RUNTIME', 'The review produced no report.');
      return report;
    },
  );
}
