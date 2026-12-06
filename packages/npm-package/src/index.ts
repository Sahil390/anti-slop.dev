import type {
  CodebaseMetrics,
  FileMetrics,
  FunctionFingerprint,
  SlopIssue,
  SlopScoreBreakdown,
} from '@anti-slop/shared';
import { parseSource } from './ast/parser';
import { buildLineMap } from './ast/visitor';
import { executeRules } from './rules';
import { extractFunctionFingerprints, detectCrossFileClones } from './analysis/clone-detector';
import { extractImportsFromAst, auditImports } from './analysis/import-audit';
import {
  computeFileMetrics,
  aggregateCodebaseMetrics,
  computeSlopScore,
} from './analysis/metrics';

export * from './discovery';
export * from './workers';
export * from './orchestrator';
export * from './validation';
export * from './utils/logger';
export * from './ast/parser';
export * from './ast/visitor';
export * from './rules';
export * from './config/loader';
export * from './analysis/clone-detector';
export * from './analysis/import-audit';
export * from './analysis/architecture';
export * from './analysis/git-diff';
export * from './analysis/gate';
export * from './analysis/metrics';
export * from './fixer/autofix';
export { renderTerminalReport } from './reporter/terminal';
export { generateMarkdownReport, writeMarkdownReport } from './reporter/markdown';
export { generateJsonReport, writeJsonReport, type JsonScanReport } from './reporter/json';
export { generateSarifReport, writeSarifReport } from './reporter/sarif';
export {
  generateGithubPrComment,
  upsertGithubPrComment,
  PR_COMMENT_MARKER,
  type PrCommentInput,
} from './reporter/github-pr';
export { uploadScanReport, type UploadScanPayload } from './reporter/upload';
export {
  uploadScanToDashboard,
  type UploadScanOptions,
  type UploadScanResponse,
} from './reporter/uploader';

export interface SingleFileAnalysisResult {
  issues: SlopIssue[];
  fileMetrics: FileMetrics;
  metrics: CodebaseMetrics;
  score: SlopScoreBreakdown;
  fingerprints: FunctionFingerprint[];
  parseError?: string;
}

/**
 * Analyze a single in-memory source string deterministically using SWC AST rules,
 * intra-file clone detection, and Slop Index scoring.
 */
export function analyzeSource(
  source: string,
  filePath: string,
  options?: { absolutePath?: string; auditLocalImports?: boolean }
): SingleFileAnalysisResult {
  const parseResult = parseSource(source, options?.absolutePath || filePath);

  if (!parseResult.ast) {
    const emptyFileMetrics: FileMetrics = {
      totalLines: source.split('\n').length,
      codeLines: 0,
      commentLines: 0,
      functionCount: 0,
      avgCyclomaticComplexity: 1,
      maxCyclomaticComplexity: 0,
      maxNestingDepth: 0,
      narratorCommentCount: 0,
    };
    const emptyMetrics = aggregateCodebaseMetrics([emptyFileMetrics], []);
    return {
      issues: [],
      fileMetrics: emptyFileMetrics,
      metrics: emptyMetrics,
      score: computeSlopScore([], emptyMetrics, 1),
      fingerprints: [],
      parseError: parseResult.error,
    };
  }

  const lineMap = buildLineMap(source);
  const astIssues = executeRules(parseResult.ast, source, filePath, lineMap);
  const fingerprints = extractFunctionFingerprints(parseResult.ast, filePath, lineMap);
  const intraClones = detectCrossFileClones(fingerprints);

  let importIssues: SlopIssue[] = [];
  if (options?.auditLocalImports && options.absolutePath) {
    const extracted = extractImportsFromAst(
      parseResult.ast,
      filePath,
      options.absolutePath,
      lineMap
    );
    importIssues = auditImports(extracted);
  }

  const issues = [...astIssues, ...intraClones, ...importIssues];
  const fileMetrics = computeFileMetrics(parseResult.ast, source, lineMap, issues);
  const metrics = aggregateCodebaseMetrics([fileMetrics], issues);
  const score = computeSlopScore(issues, metrics, 1);

  return {
    issues,
    fileMetrics,
    metrics,
    score,
    fingerprints,
  };
}
