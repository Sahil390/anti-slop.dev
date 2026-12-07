import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_DASHBOARD_URL,
  validateDashboardUrl,
  type SlopIssue,
} from '@anti-slop/shared';

export { DEFAULT_DASHBOARD_URL };
const MAX_UPLOAD_ISSUES = 2000;
const MAX_UPLOAD_BYTES = 900_000;

export interface UploadScanOptions {
  targetPath: string;
  projectName?: string;
  dashboardUrl: string;
  token: string;
  issues: SlopIssue[];
  totalFiles: number;
  durationMs: number;
  vibeScore?: number;
  metadata?: Record<string, unknown>;
}

export interface UploadScanResponse {
  scanRunId: string;
  projectId: string;
  issueCount: number;
  status: string;
}

function resolveProjectRoot(targetPath: string): string {
  const resolved = path.resolve(targetPath || '.');
  try {
    if (fs.statSync(resolved).isFile()) {
      return path.dirname(resolved);
    }
  } catch {
    // fallback to resolved directory
  }
  return resolved;
}

function readGitValue(cwd: string, args: string[]): string | undefined {
  try {
    const out = execFileSync('git', args, {
      cwd,
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return out || undefined;
  } catch {
    return undefined;
  }
}

function parseRepoSlug(remoteUrl: string | undefined): string | undefined {
  if (!remoteUrl) return undefined;
  const trimmed = remoteUrl.trim().replace(/\.git$/i, '');
  const sshMatch = trimmed.match(/^[^@]+@[^:]+:(.+)$/);
  if (sshMatch?.[1]) return sshMatch[1];
  try {
    const parsed = new URL(trimmed);
    const slug = parsed.pathname.replace(/^\/+/, '');
    return slug || undefined;
  } catch {
    return undefined;
  }
}

function normalizeRelativeFile(filePath: string, repoRoot: string): string {
  if (!filePath) return 'unknown';
  const normalized = path.isAbsolute(filePath)
    ? path.relative(repoRoot, filePath) || path.basename(filePath)
    : filePath;
  return normalized.replace(/\\/g, '/');
}

function compactIssue(issue: SlopIssue, repoRoot: string) {
  return {
    ruleId: issue.ruleId,
    category: issue.category,
    severity: issue.severity,
    message: issue.message,
    explanation: issue.explanation,
    location: {
      file: normalizeRelativeFile(issue.location.file, repoRoot),
      line: issue.location.line,
      column: issue.location.column,
      ...(issue.location.endLine !== undefined ? { endLine: issue.location.endLine } : {}),
    },
    ...(issue.codeSnippet ? { codeSnippet: issue.codeSnippet.slice(0, 800) } : {}),
    ...(issue.remediationSuggestion
      ? { remediationSuggestion: issue.remediationSuggestion.slice(0, 1000) }
      : {}),
    ...(issue.introducedInDiff !== undefined ? { introducedInDiff: issue.introducedInDiff } : {}),
    ...(issue.source ? { source: issue.source } : {}),
  };
}

function prioritizeIssues(issues: SlopIssue[]): SlopIssue[] {
  if (issues.length <= MAX_UPLOAD_ISSUES) return issues;
  const severityWeight = (s: string) =>
    s === 'error' ? 0 : s === 'warning' ? 1 : 2;
  return [...issues]
    .sort((a, b) => {
      const diffDelta = Number(Boolean(b.introducedInDiff)) - Number(Boolean(a.introducedInDiff));
      if (diffDelta !== 0) return diffDelta;
      return severityWeight(a.severity) - severityWeight(b.severity);
    })
    .slice(0, MAX_UPLOAD_ISSUES);
}

export async function uploadScanToDashboard(
  options: UploadScanOptions
): Promise<UploadScanResponse> {
  const baseUrl = validateDashboardUrl(options.dashboardUrl);
  const projectRoot = resolveProjectRoot(options.targetPath);
  const gitRoot = readGitValue(projectRoot, ['rev-parse', '--show-toplevel']);
  const repoRoot = gitRoot || projectRoot;
  const projectName =
    options.projectName?.trim() || path.basename(repoRoot) || 'workspace';
  const branch = readGitValue(projectRoot, ['rev-parse', '--abbrev-ref', 'HEAD']) ?? 'main';
  const commitSha = readGitValue(projectRoot, ['rev-parse', '--short', 'HEAD']);
  const repoSlug = parseRepoSlug(
    readGitValue(projectRoot, ['remote', 'get-url', 'origin'])
  );

  const errorCount = options.issues.filter((i) => i.severity === 'error').length;
  const warningCount = options.issues.filter((i) => i.severity === 'warning').length;
  const infoCount = options.issues.filter(
    (i) => i.severity === 'info' || i.severity === 'hint'
  ).length;

  let compactIssues = prioritizeIssues(options.issues).map((issue) =>
    compactIssue(issue, repoRoot)
  );

  const buildPayload = (issuesSlice: typeof compactIssues) =>
    JSON.stringify({
      source: 'cli',
      projectName,
      ...(repoSlug ? { repoSlug } : {}),
      branch,
      commitSha,
      totalFiles: options.totalFiles,
      durationMs: options.durationMs,
      issueCount: options.issues.length,
      errorCount,
      warningCount,
      infoCount,
      ...(options.vibeScore !== undefined ? { vibeScore: options.vibeScore } : {}),
      ...(options.metadata ? { metadata: options.metadata } : {}),
      issues: issuesSlice,
    });

  let serializedBody = buildPayload(compactIssues);
  while (
    Buffer.byteLength(serializedBody, 'utf8') > MAX_UPLOAD_BYTES &&
    compactIssues.length > 0
  ) {
    compactIssues = compactIssues.slice(0, Math.floor(compactIssues.length * 0.75));
    serializedBody = buildPayload(compactIssues);
  }

  const response = await fetch(`${baseUrl}/api/scans/ingest`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${options.token}`,
    },
    body: serializedBody,
    signal: AbortSignal.timeout(15_000),
  });

  const data = (await response.json().catch(() => ({}))) as Partial<UploadScanResponse> & {
    error?: string;
  };

  if (!response.ok || !data.scanRunId) {
    throw new Error(data.error || `Dashboard sync failed with HTTP ${response.status}`);
  }

  return {
    scanRunId: data.scanRunId,
    projectId: data.projectId ?? '',
    issueCount: data.issueCount ?? options.issues.length,
    status: data.status ?? 'warning',
  };
}
