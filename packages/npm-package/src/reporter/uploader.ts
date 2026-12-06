import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { SlopIssue } from '@anti-slop/shared';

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

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

function validateDashboardUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl.trim());
  const isHttps = parsed.protocol === 'https:';
  const isLocalHttp = parsed.protocol === 'http:' && LOCAL_HOSTS.has(parsed.hostname);
  if (!isHttps && !isLocalHttp) {
    throw new Error(
      'Dashboard URL must use HTTPS (http:// is allowed only for localhost/127.0.0.1).'
    );
  }
  return parsed.origin + parsed.pathname.replace(/\/+$/, '');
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

export async function uploadScanToDashboard(
  options: UploadScanOptions
): Promise<UploadScanResponse> {
  const baseUrl = validateDashboardUrl(options.dashboardUrl);
  const projectRoot = resolveProjectRoot(options.targetPath);
  const gitRoot = readGitValue(projectRoot, ['rev-parse', '--show-toplevel']);
  const projectName =
    options.projectName?.trim() ||
    path.basename(gitRoot || projectRoot) ||
    'workspace';
  const branch = readGitValue(projectRoot, ['rev-parse', '--abbrev-ref', 'HEAD']) ?? 'main';
  const commitSha = readGitValue(projectRoot, ['rev-parse', '--short', 'HEAD']);

  const response = await fetch(`${baseUrl}/api/scans/ingest`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${options.token}`,
    },
    body: JSON.stringify({
      source: 'cli',
      projectName,
      branch,
      commitSha,
      totalFiles: options.totalFiles,
      durationMs: options.durationMs,
      ...(options.vibeScore !== undefined ? { vibeScore: options.vibeScore } : {}),
      ...(options.metadata ? { metadata: options.metadata } : {}),
      issues: options.issues,
    }),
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
