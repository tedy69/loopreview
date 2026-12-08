import type { ReviewFinding, ReviewReport } from './types.js';

export type ReportFormat = 'terminal' | 'json' | 'markdown';

function markup(text: string): string {
  return text
    .replace(/[&<>]/g, (char) => {
      if (char === '&') return '&amp;';
      if (char === '<') return '&lt;';
      return '&gt;';
    })
    .replace(/[\\[\]*_!|#]/g, '\\$&')
    .replace(/[\r\n]+/g, ' ');
}

function location(finding: ReviewFinding): string {
  return `${finding.file}:${finding.line}${finding.side === 'file' ? '' : ` (${finding.side})`}`;
}

export function renderReport(report: ReviewReport, format: ReportFormat, color = false): string {
  if (format === 'json') return `${JSON.stringify(report)}\n`;
  const headline = report.mode === 'repository' ? 'Repository review' : 'Git diff review';
  const summary = Object.entries(report.severitySummary)
    .filter(([, count]) => count)
    .map(([severity, count]) => `${severity} ${count}`)
    .join(' · ');
  const statistics = `${report.filesInspected.length} files inspected · ${report.durationMs} ms`;
  if (format === 'markdown') {
    const lines = [
      `# ${headline}`,
      '',
      `Status: ${report.status} · ${statistics}`,
      '',
      summary || 'No findings with verifiable evidence.',
      '',
    ];
    for (const finding of report.findings)
      lines.push(
        `## ${markup(finding.title)}`,
        '',
        `**${finding.severity}** · ${finding.category} · ${finding.confidence} confidence`,
        '',
        `Location: ${markup(location(finding))}`,
        '',
        `> ${markup(finding.evidence)}`,
        '',
        markup(finding.description),
        '',
        `**Recommendation:** ${markup(finding.recommendation)}`,
        '',
      );
    for (const warning of report.warnings) lines.push(`- ${markup(warning)}`);
    lines.push('', '## Limits', '', ...report.limitations.map((line) => `- ${markup(line)}`));
    return `${lines.join('\n')}\n`;
  }
  const lines: string[] = [
    `${headline} (${report.status})`,
    statistics,
    summary || 'No findings with verifiable evidence.',
  ];
  for (const finding of report.findings) {
    const label = finding.severity.toUpperCase();
    const isElevated = finding.severity === 'critical' || finding.severity === 'high';
    const badge = color && isElevated ? `\u001b[31m${label}\u001b[0m` : label;
    lines.push(
      '',
      `${badge} · ${finding.title}`,
      location(finding),
      `  ${finding.description}`,
      `  Evidence: ${finding.evidence}`,
      `  Recommendation: ${finding.recommendation}`,
    );
  }
  for (const warning of report.warnings) lines.push('', `Warning: ${warning}`);
  return `${lines.join('\n')}\n`;
}
