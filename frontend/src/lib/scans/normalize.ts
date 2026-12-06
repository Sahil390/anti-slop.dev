import type { IssueSeverity, ScanRunStatus, ScanSource } from "@/lib/supabase/types";

export const MAX_INGEST_ISSUES = 2000;
export const MAX_RAW_REPORT_CHARS = 512_000;

export interface NormalizedIssueInput {
  source: ScanSource;
  rule_id: string;
  category: string;
  severity: IssueSeverity;
  file_path: string;
  line_start: number;
  line_end: number | null;
  column_start: number | null;
  message: string;
  explanation: string | null;
  code_snippet: string | null;
  remediation_suggestion: string | null;
}

export interface NormalizedScanInput {
  source: ScanSource;
  projectName: string;
  repoSlug: string | null;
  branch: string;
  commitSha: string | null;
  totalFiles: number;
  durationMs: number;
  vibeScore: number | null;
  rawReport: string | null;
  metadata: Record<string, unknown>;
  issues: NormalizedIssueInput[];
  summaryOverrides?: {
    issueCount?: number;
    errorCount?: number;
    warningCount?: number;
    infoCount?: number;
    gatePassed?: boolean;
  };
  hasRecognizedStructure: boolean;
}

const VALID_SEVERITIES = new Set<IssueSeverity>([
  "critical",
  "error",
  "high",
  "warning",
  "medium",
  "low",
  "info",
  "hint",
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function clampString(value: unknown, maxLen: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

function toNonNegativeInt(value: unknown, fallback = 0): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.trunc(value));
}

function toPositiveLine(value: unknown, fallback = 1): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(1, Math.trunc(value));
}

function toNullablePositiveLine(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.max(1, Math.trunc(value));
}

function normalizeVibeScore(raw: unknown): number | null {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0) return null;
  const normalized = raw > 1 && raw <= 100 ? raw / 100 : raw;
  const clamped = Math.min(1, Math.max(0, normalized));
  return Number(clamped.toFixed(4));
}

function normalizeSeverity(raw: unknown): IssueSeverity {
  if (typeof raw === "string") {
    const lower = raw.trim().toLowerCase() as IssueSeverity;
    if (VALID_SEVERITIES.has(lower)) {
      return lower;
    }
  }
  return "warning";
}

function unescapeXml(value: string): string {
  return value
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");
}

function inferCategoryFromRuleId(ruleId: string): string {
  const prefix = ruleId.split(/[/-]/)[0]?.toLowerCase() ?? "";
  if (prefix === "logic") return "logic";
  if (prefix === "sec" || prefix === "security") return "security";
  if (prefix === "react" || prefix === "component") return "component";
  if (prefix === "tw" || prefix === "tailwind") return "tailwind-css";
  return "artifact";
}

function parseAttributes(attrText: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex = /([a-zA-Z0-9_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(attrText)) !== null) {
    attrs[match[1]] = unescapeXml(match[2] ?? match[3] ?? "");
  }
  return attrs;
}

function extractTagContent(body: string, tagName: string): string | null {
  const openTag = `<${tagName}>`;
  const closeTag = `</${tagName}>`;
  const startIdx = body.toLowerCase().indexOf(openTag);
  if (startIdx === -1) return null;
  const contentStart = startIdx + openTag.length;
  const endIdx = body.toLowerCase().indexOf(closeTag, contentStart);
  if (endIdx === -1) return null;
  const content = unescapeXml(body.slice(contentStart, endIdx).trim());
  return content || null;
}

export function parseMarkdownReport(
  markdown: string,
  sourceOverride: ScanSource = "cli"
): Omit<NormalizedScanInput, "projectName" | "repoSlug" | "branch" | "commitSha"> {
  const boundedMarkdown = markdown.slice(0, MAX_RAW_REPORT_CHARS);
  const hasHeader =
    /#\s*AntiSlop Analysis Report/i.test(boundedMarkdown) ||
    /Scanned\s+\*\*\d+\*\*\s+files?/i.test(boundedMarkdown);

  const filesMatch = boundedMarkdown.match(
    /Scanned\s+\*\*(\d+)\*\*\s+files?\s+in\s+\*\*(\d+)ms\*\*/i
  );
  const totalFiles = filesMatch ? Math.max(0, Number.parseInt(filesMatch[1], 10) || 0) : 0;
  const durationMs = filesMatch ? Math.max(0, Number.parseInt(filesMatch[2], 10) || 0) : 0;

  const issues: NormalizedIssueInput[] = [];
  let cursor = 0;

  while (cursor < boundedMarkdown.length && issues.length < MAX_INGEST_ISSUES) {
    const startIdx = boundedMarkdown.indexOf("<slop-issue", cursor);
    if (startIdx === -1) break;

    const tagCloseIdx = boundedMarkdown.indexOf(">", startIdx);
    if (tagCloseIdx === -1) break;

    const endBlockIdx = boundedMarkdown.indexOf("</slop-issue>", tagCloseIdx + 1);
    if (endBlockIdx === -1) break;

    const attrText = boundedMarkdown.slice(startIdx + "<slop-issue".length, tagCloseIdx);
    const body = boundedMarkdown.slice(tagCloseIdx + 1, endBlockIdx);
    cursor = endBlockIdx + "</slop-issue>".length;

    const attrs = parseAttributes(attrText);
    const ruleId = clampString(attrs.id, 160) ?? "SLOP-001";
    const filePath = clampString(attrs.file, 500) ?? "unknown";
    const parsedLine = Number.parseInt(attrs.line || "1", 10);
    const lineStart = Number.isFinite(parsedLine) ? Math.max(1, parsedLine) : 1;

    const description = extractTagContent(body, "description");
    const suggestedAction = extractTagContent(body, "suggested-action");

    issues.push({
      source: sourceOverride,
      rule_id: ruleId,
      category: inferCategoryFromRuleId(ruleId),
      severity: normalizeSeverity(attrs.severity),
      file_path: filePath,
      line_start: lineStart,
      line_end: null,
      column_start: null,
      message: clampString(description, 2000) ?? `${ruleId} detected`,
      explanation: null,
      code_snippet: null,
      remediation_suggestion: clampString(suggestedAction, 2000),
    });
  }

  return {
    source: sourceOverride,
    totalFiles: totalFiles || new Set(issues.map((i) => i.file_path)).size,
    durationMs,
    vibeScore: null,
    rawReport: boundedMarkdown,
    metadata: { format: "antislop-report-md" },
    issues,
    hasRecognizedStructure: hasHeader || issues.length > 0,
  };
}

function normalizeCliIssue(raw: unknown, source: ScanSource): NormalizedIssueInput | null {
  if (!isPlainObject(raw)) return null;

  const location = isPlainObject(raw.location) ? raw.location : {};
  const filePath =
    clampString(location.file, 500) ??
    clampString(location.filePath, 500) ??
    clampString(raw.file, 500) ??
    clampString(raw.filePath, 500);

  if (!filePath) return null;

  const ruleId =
    clampString(raw.ruleId, 160) ??
    clampString(raw.rule_id, 160) ??
    clampString(raw.pattern, 160) ??
    "SLOP-RULE";

  return {
    source,
    rule_id: ruleId,
    category: clampString(raw.category, 64) ?? inferCategoryFromRuleId(ruleId),
    severity: normalizeSeverity(raw.severity),
    file_path: filePath,
    line_start: toPositiveLine(location.line ?? raw.line, 1),
    line_end: toNullablePositiveLine(location.endLine ?? raw.endLine),
    column_start:
      location.column !== undefined
        ? toNonNegativeInt(location.column)
        : raw.column !== undefined
          ? toNonNegativeInt(raw.column)
          : null,
    message:
      clampString(raw.message, 2000) ??
      clampString(raw.description, 2000) ??
      ruleId,
    explanation: clampString(raw.explanation, 4000),
    code_snippet: clampString(raw.codeSnippet, 4000),
    remediation_suggestion:
      clampString(raw.remediationSuggestion, 2000) ??
      clampString(raw.suggestion, 2000),
  };
}

function computeGradeFromSlopIndex(slopIndex: number): string {
  if (slopIndex <= 10) return "A";
  if (slopIndex <= 25) return "B";
  if (slopIndex <= 45) return "C";
  if (slopIndex <= 70) return "D";
  return "F";
}

function normalizeVscodeResults(
  results: unknown[],
  source: ScanSource
): {
  issues: NormalizedIssueInput[];
  avgScore: number | null;
  fixableCount: number;
  totalLines: number;
  maxCyclomaticComplexity: number;
} {
  const issues: NormalizedIssueInput[] = [];
  const scores: number[] = [];
  let fixableCount = 0;
  let totalLines = 0;
  let maxCyclomaticComplexity = 0;

  for (const rawEntry of results) {
    if (!isPlainObject(rawEntry)) continue;
    if (issues.length >= MAX_INGEST_ISSUES) break;

    const filePath =
      clampString(rawEntry.filePath, 500) ??
      clampString(rawEntry.file, 500) ??
      "unknown";

    const score = normalizeVibeScore(rawEntry.score);
    if (score !== null) {
      scores.push(score);
    }

    const localAnalysis = isPlainObject(rawEntry.localAnalysis) ? rawEntry.localAnalysis : null;
    const localMetrics = localAnalysis && isPlainObject(localAnalysis.metrics)
      ? localAnalysis.metrics
      : null;
    if (localMetrics) {
      fixableCount += toNonNegativeInt(localMetrics.fixableIssueCount, 0);
      totalLines += toNonNegativeInt(localMetrics.totalLines, 0);
      maxCyclomaticComplexity = Math.max(
        maxCyclomaticComplexity,
        toNonNegativeInt(localMetrics.maxCyclomaticComplexity, 0)
      );
    }

    const localIssues = Array.isArray(rawEntry.localIssues) ? rawEntry.localIssues : [];
    for (const local of localIssues) {
      if (!isPlainObject(local) || issues.length >= MAX_INGEST_ISSUES) continue;
      if (!localMetrics && local.fix) {
        fixableCount += 1;
      }
      issues.push({
        source,
        rule_id: clampString(local.ruleId, 160) ?? "LOCAL-RULE",
        category: clampString(local.category, 64) ?? "artifact",
        severity: normalizeSeverity(local.severity),
        file_path: filePath,
        line_start: toPositiveLine(local.line, 1),
        line_end: toNullablePositiveLine(local.endLine),
        column_start: local.column !== undefined ? toNonNegativeInt(local.column) : null,
        message: clampString(local.message, 2000) ?? "Local heuristic finding",
        explanation: clampString(local.explanation, 4000),
        code_snippet: clampString(local.codeSnippet, 4000),
        remediation_suggestion: clampString(local.remediationSuggestion, 2000),
      });
    }

    const skillResults = isPlainObject(rawEntry.skillResults)
      ? rawEntry.skillResults
      : null;
    const skillResultEntries =
      skillResults && Array.isArray(skillResults.results) ? skillResults.results : [];

    // extension.ts mirrors skill findings into entry.findings, so prefer skillResults when present
    if (skillResultEntries.length > 0) {
      for (const sr of skillResultEntries) {
        if (!isPlainObject(sr) || issues.length >= MAX_INGEST_ISSUES) continue;
        const skillName = clampString(sr.skillName, 100) ?? "Skill";
        const category = (clampString(sr.category, 64) ?? "ai-slop").toLowerCase();
        const srFindings = Array.isArray(sr.findings) ? sr.findings : [];

        for (const sf of srFindings) {
          if (!isPlainObject(sf) || issues.length >= MAX_INGEST_ISSUES) continue;
          const lineRange = isPlainObject(sf.lineRange) ? sf.lineRange : null;
          const pattern = clampString(sf.pattern, 120);
          issues.push({
            source,
            rule_id: pattern ? `${skillName}: ${pattern}` : skillName,
            category,
            severity: normalizeSeverity(sf.severity),
            file_path: filePath,
            line_start: toPositiveLine(lineRange?.start, 1),
            line_end: toNullablePositiveLine(lineRange?.end),
            column_start: null,
            message: clampString(sf.description, 2000) ?? pattern ?? skillName,
            explanation: null,
            code_snippet: null,
            remediation_suggestion: clampString(sf.suggestion, 2000),
          });
        }
      }
    } else if (Array.isArray(rawEntry.findings)) {
      for (const finding of rawEntry.findings) {
        if (!isPlainObject(finding) || issues.length >= MAX_INGEST_ISSUES) continue;
        const lineRange = isPlainObject(finding.lineRange) ? finding.lineRange : null;
        const pattern = clampString(finding.pattern, 160) ?? "AI-VIBE";
        issues.push({
          source,
          rule_id: pattern,
          category: "ai-slop",
          severity: normalizeSeverity(finding.severity),
          file_path: filePath,
          line_start: toPositiveLine(lineRange?.start, 1),
          line_end: toNullablePositiveLine(lineRange?.end),
          column_start: null,
          message: clampString(finding.description, 2000) ?? pattern,
          explanation: null,
          code_snippet: null,
          remediation_suggestion: clampString(finding.suggestion, 2000),
        });
      }
    }
  }

  const avgScore =
    scores.length > 0
      ? Number((scores.reduce((sum, s) => sum + s, 0) / scores.length).toFixed(4))
      : null;

  return {
    issues,
    avgScore,
    fixableCount,
    totalLines,
    maxCyclomaticComplexity,
  };
}

export function normalizeIngestPayload(payload: Record<string, unknown>): NormalizedScanInput {
  const rawSource = payload.source;
  const source: ScanSource =
    rawSource === "cli" || rawSource === "vscode" || rawSource === "manual"
      ? rawSource
      : Array.isArray(payload.results)
        ? "vscode"
        : "cli";

  const projectName =
    clampString(payload.projectName, 120) ??
    clampString(payload.project, 120) ??
    "default-workspace";

  const repoSlug = clampString(payload.repoSlug, 160);
  const branch = clampString(payload.branch, 120) ?? "main";
  const commitSha = clampString(payload.commitSha, 64);

  if (typeof payload.reportMarkdown === "string" && payload.reportMarkdown.trim()) {
    const parsed = parseMarkdownReport(payload.reportMarkdown, source);
    return {
      ...parsed,
      projectName,
      repoSlug,
      branch,
      commitSha,
    };
  }

  if (Array.isArray(payload.results)) {
    const rawMeta = isPlainObject(payload.metadata) ? payload.metadata : {};
    const {
      issues,
      avgScore,
      fixableCount,
      totalLines,
      maxCyclomaticComplexity,
    } = normalizeVscodeResults(payload.results, source);
    const vibeScore = normalizeVibeScore(payload.vibeScore) ?? avgScore;
    const computedSlopIndex =
      typeof rawMeta.slopIndex === "number" && Number.isFinite(rawMeta.slopIndex)
        ? Math.max(0, Math.min(100, Math.round(rawMeta.slopIndex)))
        : vibeScore !== null
          ? Math.max(0, Math.min(100, Math.round(vibeScore * 100)))
          : 0;
    const grade =
      typeof rawMeta.grade === "string" && rawMeta.grade.trim()
        ? rawMeta.grade.trim().slice(0, 4)
        : computeGradeFromSlopIndex(computedSlopIndex);

    return {
      source,
      projectName,
      repoSlug,
      branch,
      commitSha,
      totalFiles: toNonNegativeInt(payload.totalFiles, payload.results.length),
      durationMs: toNonNegativeInt(payload.durationMs, 0),
      vibeScore,
      rawReport: null,
      metadata: {
        ...rawMeta,
        format: "vscode-results",
        slopIndex: computedSlopIndex,
        grade,
        fixableCount:
          typeof rawMeta.fixableCount === "number" && Number.isFinite(rawMeta.fixableCount)
            ? toNonNegativeInt(rawMeta.fixableCount, fixableCount)
            : fixableCount,
        ...(totalLines > 0 ? { totalLines } : {}),
        ...(maxCyclomaticComplexity > 0 ? { maxCyclomaticComplexity } : {}),
      },
      issues,
      hasRecognizedStructure: true,
    };
  }

  const rawMetadata = isPlainObject(payload.metadata) ? payload.metadata : {};
  const hasIssuesArray = Array.isArray(payload.issues);
  const hasSummaryUpload =
    typeof payload.project === "string" && typeof payload.slopIndex === "number";

  const rawIssues = hasIssuesArray
    ? (payload.issues as unknown[])
    : Array.isArray(payload.topIssues)
      ? (payload.topIssues as unknown[])
      : [];

  const issues = rawIssues
    .slice(0, MAX_INGEST_ISSUES)
    .map((issue) => normalizeCliIssue(issue, source))
    .filter((issue): issue is NormalizedIssueInput => issue !== null);

  const prMetadata: Record<string, unknown> = { ...rawMetadata };
  if (typeof payload.slopIndex === "number" && Number.isFinite(payload.slopIndex)) {
    prMetadata.slopIndex = Math.max(0, Math.min(100, Math.round(payload.slopIndex)));
  }
  if (typeof payload.grade === "string" && payload.grade.trim()) {
    prMetadata.grade = payload.grade.trim().slice(0, 4);
  }
  if (typeof payload.gatePassed === "boolean") {
    prMetadata.gatePassed = payload.gatePassed;
  }
  if (typeof payload.aiDebtScore === "number" && Number.isFinite(payload.aiDebtScore)) {
    prMetadata.aiDebtScore = Math.max(0, Math.min(100, Math.round(payload.aiDebtScore)));
  }
  if (typeof payload.estimatedDebtHours === "number" && Number.isFinite(payload.estimatedDebtHours)) {
    prMetadata.estimatedDebtHours = Number(Math.max(0, payload.estimatedDebtHours).toFixed(2));
  }
  if (
    typeof payload.annualMaintenanceHours === "number" &&
    Number.isFinite(payload.annualMaintenanceHours)
  ) {
    prMetadata.annualMaintenanceHours = Number(
      Math.max(0, payload.annualMaintenanceHours).toFixed(2)
    );
  }
  if (
    typeof payload.architectureViolations === "number" &&
    Number.isFinite(payload.architectureViolations)
  ) {
    prMetadata.architectureViolations = toNonNegativeInt(payload.architectureViolations, 0);
  }
  if (typeof payload.fixableCount === "number" && Number.isFinite(payload.fixableCount)) {
    prMetadata.fixableCount = toNonNegativeInt(payload.fixableCount, 0);
  }
  if (typeof payload.newIssuesCount === "number" && Number.isFinite(payload.newIssuesCount)) {
    prMetadata.newIssuesCount = toNonNegativeInt(payload.newIssuesCount, 0);
  }
  if (typeof payload.prNumber === "number" && Number.isFinite(payload.prNumber)) {
    prMetadata.prNumber = toPositiveLine(payload.prNumber, 1);
  }

  const hasCountOverrides =
    hasSummaryUpload ||
    typeof payload.issueCount === "number" ||
    typeof payload.errorCount === "number" ||
    typeof payload.warningCount === "number" ||
    typeof payload.infoCount === "number";

  return {
    source,
    projectName,
    repoSlug,
    branch,
    commitSha,
    totalFiles: toNonNegativeInt(
      payload.totalFiles ?? payload.totalProcessedFiles,
      new Set(issues.map((i) => i.file_path)).size
    ),
    durationMs: toNonNegativeInt(payload.durationMs ?? payload.totalDurationMs, 0),
    vibeScore: normalizeVibeScore(payload.vibeScore ?? payload.slopIndex),
    rawReport: null,
    metadata: {
      format: hasSummaryUpload && !hasIssuesArray ? "cli-summary" : "cli-json",
      ...prMetadata,
    },
    issues,
    summaryOverrides: hasCountOverrides
      ? {
          issueCount:
            typeof payload.issueCount === "number"
              ? toNonNegativeInt(payload.issueCount, issues.length)
              : undefined,
          errorCount:
            typeof payload.errorCount === "number"
              ? toNonNegativeInt(payload.errorCount, 0)
              : undefined,
          warningCount:
            typeof payload.warningCount === "number"
              ? toNonNegativeInt(payload.warningCount, 0)
              : undefined,
          infoCount:
            typeof payload.infoCount === "number"
              ? toNonNegativeInt(payload.infoCount, 0)
              : undefined,
          gatePassed:
            typeof prMetadata.gatePassed === "boolean" ? prMetadata.gatePassed : undefined,
        }
      : typeof prMetadata.gatePassed === "boolean"
        ? { gatePassed: prMetadata.gatePassed }
        : undefined,
    hasRecognizedStructure: hasIssuesArray || hasSummaryUpload,
  };
}

export function summarizeScanIssues(
  issues: NormalizedIssueInput[],
  overrides?: NormalizedScanInput["summaryOverrides"]
): {
  issueCount: number;
  errorCount: number;
  warningCount: number;
  infoCount: number;
  status: ScanRunStatus;
} {
  let errorCount = 0;
  let warningCount = 0;
  let infoCount = 0;

  for (const issue of issues) {
    if (issue.severity === "error" || issue.severity === "critical" || issue.severity === "high") {
      errorCount += 1;
    } else if (issue.severity === "warning" || issue.severity === "medium") {
      warningCount += 1;
    } else {
      infoCount += 1;
    }
  }

  const finalErrorCount =
    (issues.length === 0 || (overrides?.issueCount !== undefined && overrides.issueCount > issues.length)) &&
    overrides?.errorCount !== undefined
      ? Math.max(errorCount, overrides.errorCount)
      : errorCount;
  const finalWarningCount =
    (issues.length === 0 || (overrides?.issueCount !== undefined && overrides.issueCount > issues.length)) &&
    overrides?.warningCount !== undefined
      ? Math.max(warningCount, overrides.warningCount)
      : warningCount;
  const finalInfoCount =
    (issues.length === 0 || (overrides?.issueCount !== undefined && overrides.issueCount > issues.length)) &&
    overrides?.infoCount !== undefined
      ? Math.max(infoCount, overrides.infoCount)
      : infoCount;
  const finalIssueCount =
    overrides?.issueCount !== undefined
      ? Math.max(issues.length, overrides.issueCount)
      : issues.length;

  const status: ScanRunStatus =
    overrides?.gatePassed === false || finalErrorCount > 0
      ? "failed"
      : finalWarningCount > 0 || finalIssueCount > 0
        ? "warning"
        : "passed";

  return {
    issueCount: finalIssueCount,
    errorCount: finalErrorCount,
    warningCount: finalWarningCount,
    infoCount: finalInfoCount,
    status,
  };
}
