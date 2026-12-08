import { resolve } from 'node:path';
import { z } from 'zod';
import { ReviewError } from './errors.js';
import type { DiffOptions, ReviewerOptions } from './types.js';
import { categories, limitSchema } from './types.js';

const optionsSchema = z.strictObject({
  workspace: z
    .string()
    .min(1)
    .max(4_096)
    .refine((path) => !path.includes('\0')),
  rules: z
    .array(z.enum(categories))
    .min(1)
    .max(categories.length)
    .default([...categories]),
  limits: z.preprocess((value) => value ?? {}, limitSchema),
  mongoPort: z.number().int().min(1).max(65_535).default(27_017),
});

export function parseOptions(input: ReviewerOptions) {
  const parsed = optionsSchema.safeParse(input);
  if (!parsed.success) {
    throw new ReviewError('CONFIG', 'Check workspace, review categories, MongoDB port and limits.');
  }
  const value = parsed.data;
  return { ...value, workspace: resolve(value.workspace), rules: [...new Set(value.rules)] };
}
export type Config = ReturnType<typeof parseOptions>;

export function parseGitOptions(options: DiffOptions): { base: string; staged: boolean } {
  const base = options.base ?? 'HEAD';
  const staged = options.staged ?? false;
  if (
    typeof staged !== 'boolean' ||
    (staged && options.base !== undefined) ||
    typeof base !== 'string' ||
    base.length > 120 ||
    !/^[A-Za-z0-9_][A-Za-z0-9_./~-]*(?:\^[0-9]*)?(?:~[0-9]+)?$/.test(base) ||
    /(?:\.\.|\/\/|\/$)/.test(base)
  ) {
    throw new ReviewError('CONFIG', 'Pass a single commit or ref as --base, or use --staged.');
  }
  return { base, staged };
}

export type Scope = { mode: 'repository' } | { mode: 'diff'; base: string; staged: boolean };
