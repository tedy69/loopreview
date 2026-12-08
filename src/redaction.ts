const marker = '[REDACTED]';
const control = /[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu;

const patterns = [
  /\b(?:gh[pousr]_[A-Za-z0-9_]{16,}|github_pat_[A-Za-z0-9_]{20,}|npm_[A-Za-z0-9]{16,}|xox[baprs]-[A-Za-z0-9-]{12,}|sk-(?:ant-|proj-)?[A-Za-z0-9_-]{16,}|AIza[A-Za-z0-9_-]{20,}|(?:AKIA|ASIA)[A-Z0-9]{16})\b/gu,
  /\bBearer[ \t]+[A-Za-z0-9._~+/-]{12,}=*/giu,
  /\b[A-Za-z][A-Za-z0-9+.-]*:\/\/[^/\s@]+:[^/\s@]+@/gu,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/gu,
];

const assignments =
  /((?:["']?[\w.-]*(?:pass(?:word|wd)|secret|api[_-]?key|token|private[_-]?key)[\w.-]*["']?)[ \t]*[:=][ \t]*)(?:"[^"\n]+"|'[^'\n]+'|[^\s,;]+)(?=[,;\s}\]]|$)/giu;

export function redact(text: string): string {
  let clean = text
    .replace(control, (char) => (['\n', '\r', '\t'].includes(char) ? char : ''))
    .replace(
      /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/gu,
      (key) =>
        key
          .split('\n')
          .map((line, index) => (index && /^[ +-]/.test(line) ? line[0] + marker : marker))
          .join('\n'),
    )
    .replace(assignments, (match, prefix: string) => {
      const quote = match[prefix.length];
      return prefix + (quote === '"' || quote === "'" ? quote + marker + quote : marker);
    })
    .replace(/^([ +-]?)[A-Za-z0-9+/]{56,}={0,2}$/gm, `$1${marker}`);
  for (const pattern of patterns) clean = clean.replace(pattern, marker);
  return clean;
}

export function safePathLabel(path: string): boolean {
  return redact(path) === path;
}
