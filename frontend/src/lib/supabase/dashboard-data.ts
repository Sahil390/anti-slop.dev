import { cache } from "react";
import { getSupabasePublicStatus } from "./config";
import { hasSupabaseSecretKey } from "./admin-config";
import { createServerSupabaseClient } from "./server";
import type {
  ApiTokenRecord,
  AuditEventRecord,
  ProjectRecord,
  ScanIssueRecord,
  ScanRunRecord,
} from "./types";

export interface DashboardCounts {
  totalScans: number;
  cliScans: number;
  vscodeScans: number;
  openIssues: number;
  auditedIssues: number;
  totalProjects: number;
  totalAuditEvents: number;
}

export interface DashboardContextData {
  configured: boolean;
  hasUrl: boolean;
  hasAnonKey: boolean;
  missingVars: string[];
  hasSecretKey: boolean;
  schemaReady: boolean;
  schemaError: string | null;
  user: {
    id: string;
    email: string;
    fullName: string;
  } | null;
  counts: DashboardCounts;
  projects: ProjectRecord[];
  scans: ScanRunRecord[];
  issues: ScanIssueRecord[];
  tokens: ApiTokenRecord[];
  auditEvents: AuditEventRecord[];
}

export const loadDashboardContext = cache(async function loadDashboardContext(): Promise<DashboardContextData> {
  const publicStatus = getSupabasePublicStatus();
  const configured = publicStatus.isConfigured;
  const hasSecretKey = hasSupabaseSecretKey();

  const emptyCounts: DashboardCounts = {
    totalScans: 0,
    cliScans: 0,
    vscodeScans: 0,
    openIssues: 0,
    auditedIssues: 0,
    totalProjects: 0,
    totalAuditEvents: 0,
  };

  const empty: DashboardContextData = {
    configured,
    hasUrl: publicStatus.hasUrl,
    hasAnonKey: publicStatus.hasAnonKey,
    missingVars: publicStatus.missingVars,
    hasSecretKey,
    schemaReady: true,
    schemaError: null,
    user: null,
    counts: emptyCounts,
    projects: [],
    scans: [],
    issues: [],
    tokens: [],
    auditEvents: [],
  };

  if (!configured) {
    return {
      ...empty,
      schemaReady: false,
    };
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return empty;
  }

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return empty;
  }

  const fullName =
    (typeof user.user_metadata?.full_name === "string" && user.user_metadata.full_name) ||
    user.email?.split("@")[0] ||
    "Developer";

  const [
    projectsRes,
    scansRes,
    issuesRes,
    tokensRes,
    eventsRes,
    totalScansCountRes,
    cliScansCountRes,
    vscodeScansCountRes,
    openIssuesCountRes,
    auditedIssuesCountRes,
    eventsCountRes,
  ] = await Promise.all([
    supabase
      .from("projects")
      .select("*", { count: "exact" })
      .eq("user_id", user.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("scan_runs")
      .select(
        "id, user_id, project_id, source, branch, commit_sha, total_files, duration_ms, vibe_score, issue_count, error_count, warning_count, info_count, status, metadata, created_at, projects(id, name, repo_slug)"
      )
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("scan_issues")
      .select("*, projects(id, name), scan_runs(id, branch, commit_sha, source)")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(300),
    supabase
      .from("api_tokens")
      .select("id, name, token_prefix, project_id, last_used_at, revoked_at, created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("audit_events")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("scan_runs")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id),
    supabase
      .from("scan_runs")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .eq("source", "cli"),
    supabase
      .from("scan_runs")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .eq("source", "vscode"),
    supabase
      .from("scan_issues")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .eq("audit_status", "open"),
    supabase
      .from("scan_issues")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .neq("audit_status", "open"),
    supabase
      .from("audit_events")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id),
  ]);

  const firstError =
    projectsRes.error ??
    scansRes.error ??
    issuesRes.error ??
    tokensRes.error ??
    eventsRes.error ??
    totalScansCountRes.error;

  if (firstError) {
    return {
      ...empty,
      schemaReady: false,
      schemaError: firstError.message,
      user: {
        id: user.id,
        email: user.email ?? "",
        fullName,
      },
    };
  }

  const projects = (projectsRes.data ?? []) as ProjectRecord[];
  const scans = (scansRes.data ?? []) as unknown as ScanRunRecord[];
  const issues = (issuesRes.data ?? []) as ScanIssueRecord[];

  return {
    configured: true,
    hasUrl: true,
    hasAnonKey: true,
    missingVars: [],
    hasSecretKey,
    schemaReady: true,
    schemaError: null,
    user: {
      id: user.id,
      email: user.email ?? "",
      fullName,
    },
    counts: {
      totalScans: totalScansCountRes.count ?? scans.length,
      cliScans: cliScansCountRes.count ?? 0,
      vscodeScans: vscodeScansCountRes.count ?? 0,
      openIssues: openIssuesCountRes.count ?? 0,
      auditedIssues: auditedIssuesCountRes.count ?? 0,
      totalProjects: projectsRes.count ?? projects.length,
      totalAuditEvents: eventsCountRes.count ?? 0,
    },
    projects,
    scans,
    issues,
    tokens: (tokensRes.data ?? []) as ApiTokenRecord[],
    auditEvents: (eventsRes.data ?? []) as AuditEventRecord[],
  };
});
