export type ScanSource = "cli" | "vscode" | "manual";

export type IssueSeverity =
  | "critical"
  | "error"
  | "high"
  | "warning"
  | "medium"
  | "low"
  | "info"
  | "hint";

export type AuditStatus =
  | "open"
  | "acknowledged"
  | "fixed"
  | "false_positive"
  | "ignored";

export type ScanRunStatus = "passed" | "warning" | "failed";

export interface ProjectRecord {
  id: string;
  user_id: string;
  name: string;
  repo_slug: string | null;
  default_branch: string;
  created_at: string;
  updated_at: string;
}

export interface ApiTokenRecord {
  id: string;
  project_id: string | null;
  name: string;
  token_prefix: string;
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface ScanRunRecord {
  id: string;
  user_id: string;
  project_id: string | null;
  source: ScanSource;
  branch: string;
  commit_sha: string | null;
  total_files: number;
  duration_ms: number;
  vibe_score: number | null;
  issue_count: number;
  error_count: number;
  warning_count: number;
  info_count: number;
  status: ScanRunStatus;
  raw_report?: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  projects?: {
    id: string;
    name: string;
    repo_slug: string | null;
  } | null;
}

export interface ScanIssueRecord {
  id: string;
  scan_run_id: string;
  user_id: string;
  project_id: string | null;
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
  audit_status: AuditStatus;
  audit_note: string | null;
  audited_by: string | null;
  audited_at: string | null;
  created_at: string;
  projects?: {
    id: string;
    name: string;
  } | null;
  scan_runs?: {
    id: string;
    branch: string;
    commit_sha: string | null;
    source: ScanSource;
  } | null;
}

export interface AuditEventRecord {
  id: string;
  issue_id: string;
  scan_run_id: string;
  user_id: string;
  from_status: AuditStatus;
  to_status: AuditStatus;
  note: string | null;
  created_at: string;
}

export const AUDIT_STATUS_LABELS: Record<AuditStatus, string> = {
  open: "Open",
  acknowledged: "Acknowledged",
  fixed: "Fixed",
  false_positive: "False Positive",
  ignored: "Ignored",
};

export const SOURCE_LABELS: Record<ScanSource, string> = {
  cli: "CLI",
  vscode: "VS Code",
  manual: "Import",
};
