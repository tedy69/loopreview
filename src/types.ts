import { z } from 'zod';

export const categories = ['security', 'maintainability', 'architecture'] as const;
export const severities = ['info', 'low', 'medium', 'high', 'critical'] as const;
export type ReviewCategory = (typeof categories)[number];
export type Severity = (typeof severities)[number];

export const findingSchema = z.strictObject({
  category: z.enum(categories),
  severity: z.enum(severities),
  confidence: z.enum(['low', 'medium', 'high']),
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(700),
  file: z.string().min(1).max(350),
  line: z.number().int().min(1).max(10_000_000),
  side: z.enum(['file', 'before', 'after']).default('file'),
  evidence: z
    .string()
    .trim()
    .min(1)
    .max(240)
    .refine((value) => !/[\r\n]/.test(value)),
  recommendation: z.string().trim().min(1).max(500),
});

export interface ReviewFinding extends z.output<typeof findingSchema> {
  id: string;
}

export interface ReviewReport {
  schemaVersion: 1;
  mode: 'repository' | 'diff';
  timestamp: string;
  status: 'completed' | 'partial';
  findings: ReviewFinding[];
  severitySummary: Record<Severity, number>;
  filesInspected: string[];
  durationMs: number;
  warnings: string[];
  limitations: string[];
  usage?: { input: number; output: number; totalTokens: number };
}

export const limitSchema = z.strictObject({
  maxFiles: z.number().int().min(1).max(150).default(32),
  maxFileBytes: z.number().int().min(256).max(256_000).default(20_000),
  maxContextBytes: z.number().int().min(1_024).max(256_000).default(32_000),
  maxDiffBytes: z.number().int().min(512).max(256_000).default(20_000),
  maxSteps: z.number().int().min(1).max(12).default(6),
  maxToolCalls: z.number().int().min(1).max(40).default(10),
  timeoutMs: z.number().int().min(100).max(240_000).default(60_000),
  maxReportBytes: z.number().int().min(2_048).max(96_000).default(24_000),
});
export type ReviewLimits = z.output<typeof limitSchema>;

export interface ReviewerOptions {
  workspace: string;
  rules?: readonly ReviewCategory[];
  limits?: Partial<ReviewLimits>;
  /** Port of a disposable MongoDB server bound to 127.0.0.1. */
  mongoPort?: number;
}

export interface ReviewOptions {
  signal?: AbortSignal;
}

export interface DiffOptions extends ReviewOptions {
  base?: string;
  staged?: boolean;
}
