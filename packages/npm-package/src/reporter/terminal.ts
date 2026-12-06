import pc from 'picocolors';
import type {
  CodebaseMetrics,
  SlopIssue,
  SlopCategory,
  SlopSeverity,
  SlopScoreBreakdown,
} from '@anti-slop/shared';
import type { AiScanReport } from '../ai';
import type { CodeValidationReport } from '../validation';
import type { ShadowScanReport } from '../workers/shadow-contracts';

const CATEGORY_LABELS: Record<SlopCategory, string> = {
  artifact: 'Artifact Debris',
  logic: 'Logic Bloat',
  security: 'Security Risk',
  'tailwind-css': 'Tailwind CSS',
  component: 'React Anti-Pattern',
  architecture: 'Architecture Violation',
};

function getCategoryLabel(category: SlopCategory): string {
  return CATEGORY_LABELS[category] || category;
}

function renderIssueBlock(issue: SlopIssue): string {
  const isError = issue.severity === 'error';
  const isInfo = issue.severity === 'info' || issue.severity === 'hint';
  const icon = isError ? pc.red('✖') : isInfo ? pc.cyan('ℹ') : pc.yellow('⚠');
  const colorize = isError ? pc.red : isInfo ? pc.cyan : pc.yellow;
  const label = colorize(pc.bold(`[${issue.ruleId} · ${getCategoryLabel(issue.category)}]`));

  const fileRef = `${issue.location.file}:${issue.location.line}`;
  const coloredFileRef = colorize(fileRef);
  const border = colorize('│');
  const fixBadge = issue.fix ? pc.green(' [auto-fixable]') : '';

  const lines: string[] = [];
  lines.push(`  ${border}  ${icon} ${label} ${coloredFileRef}${fixBadge}`);
  lines.push(`  ${border}  ${pc.dim(issue.message)}`);

  if (issue.remediationSuggestion) {
    lines.push(`  ${border}  ${pc.dim(pc.italic('→ ' + issue.remediationSuggestion))}`);
  }

  return lines.join('\n');
}

function formatGradeBadge(score: SlopScoreBreakdown): string {
  const label = `Slop Index: ${score.slopIndex}/100 (Grade ${score.grade})`;
  if (score.slopIndex <= 10) return pc.green(pc.bold(label));
  if (score.slopIndex <= 45) return pc.yellow(pc.bold(label));
  return pc.red(pc.bold(label));
}

/**
 * Render the full terminal scan report to stdout.
 */
export function renderTerminalReport(
  issues: SlopIssue[],
  totalFiles: number,
  durationMs: number,
  score?: SlopScoreBreakdown,
  metrics?: CodebaseMetrics
): void {
  console.log('');
  console.log(pc.bold(`Scanned ${totalFiles} files in ${durationMs}ms`));

  if (score) {
    console.log(`  ${formatGradeBadge(score)}`);
  }
  if (metrics) {
    console.log(
      pc.dim(
        `  Functions: ${metrics.functionCount} · Avg Complexity: ${metrics.avgCyclomaticComplexity} · Max Depth: ${metrics.maxNestingDepth} · Clones: ${metrics.duplicateBlockCount} · Auto-fixable: ${metrics.fixableIssueCount}`
      )
    );
  }
  console.log('');

  if (issues.length === 0) {
    console.log(pc.green(pc.bold('✔ No issues found — your code looks clean!')));
    console.log('');
    return;
  }

  const sorted = [...issues].sort((a, b) => {
    const severityOrder: Record<SlopSeverity, number> = {
      error: 0,
      warning: 1,
      info: 2,
      hint: 3,
    };
    const severityDiff = severityOrder[a.severity] - severityOrder[b.severity];
    if (severityDiff !== 0) return severityDiff;
    return a.location.file.localeCompare(b.location.file);
  });

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const infoCount = issues.filter((i) => i.severity === 'info' || i.severity === 'hint').length;

  const summaryParts: string[] = [];
  if (errorCount > 0) summaryParts.push(pc.red(pc.bold(`${errorCount} error${errorCount !== 1 ? 's' : ''}`)));
  if (warningCount > 0) summaryParts.push(pc.yellow(pc.bold(`${warningCount} warning${warningCount !== 1 ? 's' : ''}`)));
  if (infoCount > 0) summaryParts.push(pc.cyan(pc.bold(`${infoCount} info`)));

  console.log(
    pc.bold(`Found ${issues.length} issue${issues.length !== 1 ? 's' : ''} requiring attention:`) +
      ` (${summaryParts.join(', ')})`
  );
  console.log('');

  for (const issue of sorted) {
    console.log(renderIssueBlock(issue));
    console.log('');
  }

  console.log(pc.dim('────────────────────────────────────────────────────'));
  console.log('');
  console.log(pc.dim(`Completed in ${durationMs}ms`));

  const fixableCount = issues.filter((i) => Boolean(i.fix)).length;
  if (fixableCount > 0) {
    console.log('');
    console.log(
      `  Run with ${pc.bold(pc.green('--fix'))} to deterministically resolve ${pc.bold(String(fixableCount))} issue${fixableCount !== 1 ? 's' : ''} locally (0 AI calls).`
    );
  }
  console.log('');
}

/**
 * Render experimental declarative shadow-mode results in a separate terminal section.
 */
export function renderShadowTerminalReport(shadow: ShadowScanReport): void {
  console.log(pc.dim('────────────────────────────────────────────────────'));
  console.log(
    pc.magenta(
      pc.bold(
        `Shadow Mode (${shadow.packId}@${shadow.packVersion}) [experimental · excluded from score/gates]`
      )
    )
  );
  console.log(
    pc.dim(
      `  Evaluated: ${shadow.evaluatedFilesCount} · Findings: ${shadow.findings.length} · Suppressed: ${shadow.suppressedFindings.length} · Skipped: ${shadow.skippedFiles.length} · Complete: ${shadow.complete ? 'yes' : 'no'}`
    )
  );
  console.log('');

  if (!shadow.complete || shadow.incompleteFiles.length > 0) {
    console.log(
      pc.yellow(
        pc.bold(
          `⚠ Incomplete shadow analysis (${shadow.incompleteFiles.length} file${shadow.incompleteFiles.length === 1 ? '' : 's'}) — do not treat as clean:`
        )
      )
    );
    for (const inc of shadow.incompleteFiles) {
      console.log(pc.yellow(`  • ${inc.file} [${inc.reason}]: ${inc.message}`));
    }
    console.log('');
  }

  if (shadow.findings.length === 0) {
    if (shadow.complete) {
      console.log(pc.dim('  No experimental shadow findings.'));
      console.log('');
    }
    return;
  }

  for (const finding of shadow.findings) {
    console.log(renderIssueBlock(finding));
    console.log('');
  }
}

/**
 * Render pre-scan project validation results in a separate terminal section with
 * plain-English explanations, preserved original errors, and actionable suggestions.
 */
export function renderValidationTerminalReport(validation: CodeValidationReport): void {
  console.log(pc.dim('────────────────────────────────────────────────────'));
  const badge = validation.passed ? pc.green(pc.bold('PASSED')) : pc.red(pc.bold('FAILED'));
  console.log(
    pc.bold(`Code Validation: ${badge}`) +
      pc.dim(
        ` (${validation.passedCommands}/${validation.totalCommands} commands passed · ${validation.durationMs}ms${
          validation.timedOutCommands > 0 ? ` · ${validation.timedOutCommands} timed out` : ''
        })`
      )
  );
  console.log('');

  if (validation.totalCommands === 0) {
    console.log(pc.dim('  No project-local compiler, build, or test commands were detected.'));
    console.log('');
    return;
  }

  for (const cmdRes of validation.results) {
    const icon = cmdRes.passed ? pc.green('✔') : pc.red('✖');
    const meta = cmdRes.timedOut
      ? `TIMED OUT after ${cmdRes.durationMs}ms`
      : `exit ${cmdRes.exitCode ?? 'null'} · ${cmdRes.durationMs}ms`;
    console.log(`  ${icon} ${pc.bold(cmdRes.command)} ${pc.dim(`(${meta})`)}`);

    for (const diag of cmdRes.diagnostics) {
      const loc = diag.file
        ? `${diag.file}${diag.line !== undefined ? `:${diag.line}` : ''}${
            diag.column !== undefined ? `:${diag.column}` : ''
          }`
        : undefined;
      const prefix = loc ? pc.cyan(loc) + ' ' : '';
      const codeTag = diag.code ? pc.yellow(`[${diag.code}] `) : '';
      console.log(`    ${codeTag}${prefix}${diag.plainEnglish}`);
      console.log(`      ${pc.dim(`Original: ${diag.originalMessage}`)}`);
      console.log(`      ${pc.dim(pc.italic(`→ ${diag.suggestion}`))}`);
    }
  }
  console.log('');
}

/**
 * Render optional AI hotspot audit results in a separate terminal section, preserving
 * deterministic offline scoring and gate separation.
 */
export function renderAiTerminalReport(ai: AiScanReport): void {
  console.log(pc.dim('────────────────────────────────────────────────────'));
  console.log(
    pc.cyan(
      pc.bold(
        `AI Slop Audit (${ai.model} · ${ai.mode} · excluded from deterministic score)`
      )
    )
  );
  console.log(
    pc.dim(
      `  Hotspots selected: ${ai.hotspotFiles.length} · Analyzed: ${ai.analyzedFiles.length} · Findings: ${ai.findings.length} · Skills: ${ai.selectedSkills.join(', ')} · ${ai.durationMs}ms`
    )
  );
  console.log('');

  if (ai.hotspotFiles.length === 0) {
    console.log(pc.dim('  No AST hotspots exceeded the threshold — 0 Gemini calls made.'));
    console.log('');
    return;
  }

  for (const err of ai.errors) {
    console.log(pc.yellow(`  ⚠ ${err.file}: ${err.error}`));
  }
  if (ai.errors.length > 0) {
    console.log('');
  }

  if (ai.findings.length === 0) {
    console.log(pc.dim('  No AI slop findings reported across inspected hotspots.'));
    console.log('');
    return;
  }

  for (const finding of ai.findings) {
    const loc = finding.lineRange
      ? `${finding.file}:${finding.lineRange.start}${
          finding.lineRange.end && finding.lineRange.end !== finding.lineRange.start
            ? `-${finding.lineRange.end}`
            : ''
        }`
      : finding.file;
    const sevColor =
      finding.severity === 'critical' || finding.severity === 'high'
        ? pc.red
        : finding.severity === 'medium'
          ? pc.yellow
          : pc.cyan;
    console.log(
      `  ${sevColor(`[${finding.severity.toUpperCase()}]`)} ${pc.bold(finding.pattern)} ${pc.dim(`(${finding.skillName})`)}`
    );
    console.log(`    ${pc.cyan(loc)}`);
    if (finding.description) {
      console.log(`    ${finding.description}`);
    }
    if (finding.suggestion) {
      console.log(`    ${pc.dim(pc.italic(`→ ${finding.suggestion}`))}`);
    }
    console.log('');
  }
}
