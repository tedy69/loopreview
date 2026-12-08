import type { Scope } from './config.js';
import { parseGitOptions, parseOptions } from './config.js';
import { checkpoint, ReviewError } from './errors.js';
import { runWorker } from './supervisor.js';
import type { DiffOptions, ReviewerOptions, ReviewOptions, ReviewReport } from './types.js';

export type { ReviewErrorCode } from './errors.js';
export { ReviewError } from './errors.js';
export type {
  DiffOptions,
  ReviewCategory,
  ReviewerOptions,
  ReviewFinding,
  ReviewLimits,
  ReviewOptions,
  ReviewReport,
  Severity,
} from './types.js';
export { categories, severities } from './types.js';

export interface Reviewer {
  review(options?: ReviewOptions): Promise<ReviewReport>;
  reviewDiff(options?: DiffOptions): Promise<ReviewReport>;
}

export function createReviewer(options: ReviewerOptions): Reviewer {
  const config = parseOptions(options);
  async function review(
    scope: Scope,
    signal = new AbortController().signal,
  ): Promise<ReviewReport> {
    checkpoint(signal);
    const apiKey = process.env.LOOPREVIEW_ANTHROPIC_API_KEY?.trim();
    if (!apiKey || apiKey.length > 512) {
      throw new ReviewError(
        'CONFIG',
        'Set LOOPREVIEW_ANTHROPIC_API_KEY for the approved model environment.',
      );
    }
    return runWorker(config, scope, signal, apiKey);
  }
  return {
    review: (options = {}) => review({ mode: 'repository' }, options.signal),
    reviewDiff: async (options = {}) =>
      review({ mode: 'diff', ...parseGitOptions(options) }, options.signal),
  };
}
