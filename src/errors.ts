export type ReviewErrorCode =
  | 'CONFIG'
  | 'WORKSPACE'
  | 'GIT'
  | 'MODEL'
  | 'OUTPUT'
  | 'ABORTED'
  | 'TIMEOUT'
  | 'RUNTIME';

export class ReviewError extends Error {
  override name = 'ReviewError';
  constructor(
    public readonly code: ReviewErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export function checkpoint(signal: AbortSignal): void {
  if (signal.aborted) throw new ReviewError('ABORTED', 'Review cancelled.');
}
