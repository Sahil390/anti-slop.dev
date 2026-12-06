import type { CodebaseMetrics, SlopScoreBreakdown, TextEdit } from '@anti-slop/shared';
import { analyzeSource, applyEditsToSource } from '@anti-slop/npm-package';

export interface LocalSlopIssue {
  id: string;
  ruleId: string;
  category: 'artifact' | 'logic' | 'security' | 'react' | 'tailwind-css';
  severity: 'error' | 'warning' | 'info';
  message: string;
  explanation: string;
  line: number;
  column: number;
  endLine?: number;
  endColumn?: number;
  codeSnippet?: string;
  remediationSuggestion: string;
  fix?: TextEdit;
}

export interface LocalAnalysisOutput {
  issues: LocalSlopIssue[];
  score: SlopScoreBreakdown;
  metrics: CodebaseMetrics;
  engine: 'swc-ast' | 'regex-fallback';
}

function mapCategory(
  category: string
): LocalSlopIssue['category'] {
  if (category === 'component') return 'react';
  if (
    category === 'artifact' ||
    category === 'logic' ||
    category === 'security' ||
    category === 'tailwind-css'
  ) {
    return category;
  }
  return 'logic';
}

function mapSeverity(severity: string): LocalSlopIssue['severity'] {
  if (severity === 'error' || severity === 'warning') return severity;
  return 'info';
}

/**
 * Run deterministic SWC AST analysis + Slop Index scoring locally with zero API calls.
 * Falls back to lightweight regex checks only for non-JS/TS files or if AST parsing is unavailable.
 */
export function runLocalAnalysis(
  source: string,
  fileName: string,
  absolutePath?: string
): LocalAnalysisOutput {
  const isJsTs = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/i.test(fileName);

  if (isJsTs) {
    try {
      const result = analyzeSource(source, fileName, {
        absolutePath,
        auditLocalImports: Boolean(absolutePath),
      });

      if (!result.parseError) {
        const issues: LocalSlopIssue[] = result.issues.map((issue) => ({
          id: issue.id,
          ruleId: issue.ruleId,
          category: mapCategory(issue.category),
          severity: mapSeverity(issue.severity),
          message: issue.message,
          explanation: issue.explanation,
          line: issue.location.line,
          column: issue.location.column,
          endLine: issue.location.endLine,
          endColumn: issue.location.endColumn,
          codeSnippet: issue.codeSnippet,
          remediationSuggestion:
            issue.remediationSuggestion || 'Address this static analysis finding.',
          fix: issue.fix,
        }));

        return {
          issues,
          score: result.score,
          metrics: result.metrics,
          engine: 'swc-ast',
        };
      }
    } catch {
      // Fall back to regex heuristics if native SWC fails to load in an isolated host
    }
  }

  const fallbackIssues = runRegexFallback(source);
  const penalty = Math.min(100, fallbackIssues.length * 12);
  return {
    issues: fallbackIssues,
    score: {
      slopIndex: penalty,
      grade: penalty <= 10 ? 'A' : penalty <= 25 ? 'B' : penalty <= 45 ? 'C' : 'D',
      penalties: {
        artifact: penalty,
        logic: 0,
        security: 0,
        tailwind: 0,
        component: 0,
        clones: 0,
        complexity: 0,
      },
    },
    metrics: {
      totalLines: source.split('\n').length,
      codeLines: source.split('\n').filter((l) => l.trim().length > 0).length,
      commentLines: 0,
      functionCount: 0,
      avgCyclomaticComplexity: 1,
      maxCyclomaticComplexity: 0,
      maxNestingDepth: 0,
      duplicateBlockCount: 0,
      narratorCommentCount: 0,
      fixableIssueCount: 0,
    },
    engine: 'regex-fallback',
  };
}

/**
 * Backwards-compatible helper returning only the issue array.
 */
export function runLocalRules(
  source: string,
  fileName: string,
  absolutePath?: string
): LocalSlopIssue[] {
  return runLocalAnalysis(source, fileName, absolutePath).issues;
}

/**
 * Apply deterministic TextEdits to source code in-memory.
 */
export function applyDeterministicFixes(
  source: string,
  issues: LocalSlopIssue[]
): { updatedSource: string; appliedCount: number } {
  const edits = issues.flatMap((i) => (i.fix ? [i.fix] : []));
  return applyEditsToSource(source, edits);
}

function runRegexFallback(source: string): LocalSlopIssue[] {
  const issues: LocalSlopIssue[] = [];
  const lines = source.split('\n');

  lines.forEach((lineText, index) => {
    const lineNum = index + 1;
    const trimmed = lineText.trim();
    if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;

    const consoleMatch = lineText.match(/\bconsole\.(log|warn|error|debug|info|trace)\s*\(/);
    if (consoleMatch) {
      const col = (consoleMatch.index ?? 0) + 1;
      issues.push({
        id: `local-artifact-001-${lineNum}`,
        ruleId: 'ARTIFACT-001',
        category: 'artifact',
        severity: 'warning',
        message: `console.${consoleMatch[1]}() left in code`,
        explanation: 'Leftover debugging statements should be removed or replaced with a logger.',
        line: lineNum,
        column: col,
        endLine: lineNum,
        endColumn: col + consoleMatch[0].length,
        remediationSuggestion: `Remove console.${consoleMatch[1]}() before shipping.`,
      });
    }

    const placeholderMatch = lineText.match(
      /(YOUR_API_KEY_HERE|YOUR_SECRET_KEY|INSERT_API_KEY|TODO:\s*Implement)/i
    );
    if (placeholderMatch) {
      const col = (placeholderMatch.index ?? 0) + 1;
      issues.push({
        id: `local-artifact-003-${lineNum}`,
        ruleId: 'ARTIFACT-003',
        category: 'artifact',
        severity: 'warning',
        message: `Unresolved AI placeholder "${placeholderMatch[0]}"`,
        explanation: 'AI models often leave template placeholders in generated files.',
        line: lineNum,
        column: col,
        endLine: lineNum,
        endColumn: col + placeholderMatch[0].length,
        remediationSuggestion: 'Replace placeholder with real implementation or env var.',
      });
    }
  });

  return issues;
}
