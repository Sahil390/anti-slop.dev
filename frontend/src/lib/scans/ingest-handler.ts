import { NextResponse, type NextRequest } from "next/server";
import {
  createAdminSupabaseClient,
  createServerSupabaseClient,
  createUserTokenSupabaseClient,
} from "@/lib/supabase/server";
import { authenticateBearerToken } from "@/lib/supabase/tokens";
import {
  normalizeIngestPayload,
  summarizeScanIssues,
} from "@/lib/scans/normalize";

const MAX_BODY_BYTES = 1_048_576; // 1 MB
const ISSUE_BATCH_SIZE = 250;

export async function handleScanIngestPost(request: NextRequest) {
  let rawBodyText: string;
  try {
    rawBodyText = await request.text();
  } catch {
    return NextResponse.json({ error: "Unable to read request body" }, { status: 400 });
  }

  if (Buffer.byteLength(rawBodyText, "utf8") > MAX_BODY_BYTES) {
    return NextResponse.json(
      { error: "Payload exceeds 1 MB limit" },
      { status: 413 }
    );
  }

  let body: unknown;
  try {
    body = JSON.parse(rawBodyText);
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Payload must be a JSON object" }, { status: 400 });
  }

  const payload = body as Record<string, unknown>;
  const authHeader = request.headers.get("authorization");

  let userId: string;
  let boundProjectId: string | null = null;
  let dbClient;

  if (authHeader) {
    if (!authHeader.startsWith("Bearer ")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const rawBearer = authHeader.slice("Bearer ".length).trim();
    if (rawBearer.startsWith("as_live_")) {
      const tokenAuth = await authenticateBearerToken(authHeader);
      if (tokenAuth.status === "misconfigured") {
        return NextResponse.json(
          { error: "Server Supabase configuration is incomplete" },
          { status: 503 }
        );
      }
      if (tokenAuth.status === "unauthorized") {
        return NextResponse.json(
          { error: "Invalid or revoked API token" },
          { status: 401 }
        );
      }

      const admin = createAdminSupabaseClient();
      if (!admin) {
        return NextResponse.json(
          { error: "Server Supabase configuration is incomplete" },
          { status: 503 }
        );
      }

      userId = tokenAuth.userId;
      boundProjectId = tokenAuth.projectId;
      dbClient = admin;
    } else {
      const tokenClient = createUserTokenSupabaseClient(rawBearer);
      if (!tokenClient) {
        return NextResponse.json(
          { error: "Supabase is not configured" },
          { status: 503 }
        );
      }
      const {
        data: { user },
        error,
      } = await tokenClient.auth.getUser(rawBearer);
      if (error || !user) {
        return NextResponse.json(
          { error: "Invalid or expired Supabase session token" },
          { status: 401 }
        );
      }
      userId = user.id;
      dbClient = tokenClient;
    }
  } else {
    const supabase = await createServerSupabaseClient();
    if (!supabase) {
      return NextResponse.json(
        { error: "Supabase is not configured" },
        { status: 503 }
      );
    }
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();
    if (error || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    userId = user.id;
    dbClient = supabase;
  }

  const normalized = normalizeIngestPayload(payload);
  if (!normalized.hasRecognizedStructure) {
    return NextResponse.json(
      {
        error:
          "Unrecognized scan format. Provide reportMarkdown (antislop-report.md), issues[], results[], or CLI scan summary payload.",
      },
      { status: 400 }
    );
  }

  const summary = summarizeScanIssues(normalized.issues, normalized.summaryOverrides);

  let projectId: string | null = null;

  if (boundProjectId) {
    const { data: ownedProject } = await dbClient
      .from("projects")
      .select("id")
      .eq("id", boundProjectId)
      .eq("user_id", userId)
      .maybeSingle();

    if (!ownedProject) {
      return NextResponse.json(
        { error: "Token project binding is invalid or no longer accessible" },
        { status: 403 }
      );
    }
    projectId = ownedProject.id;
  } else {
    const { data: existingProject } = await dbClient
      .from("projects")
      .select("id, repo_slug")
      .eq("user_id", userId)
      .eq("name", normalized.projectName)
      .maybeSingle();

    if (existingProject) {
      projectId = existingProject.id;
      if (!existingProject.repo_slug && normalized.repoSlug) {
        await dbClient
          .from("projects")
          .update({ repo_slug: normalized.repoSlug })
          .eq("id", existingProject.id)
          .eq("user_id", userId);
      }
    } else {
      const { data: createdProject, error: projectError } = await dbClient
        .from("projects")
        .insert({
          user_id: userId,
          name: normalized.projectName,
          repo_slug: normalized.repoSlug,
          default_branch: normalized.branch,
        })
        .select("id")
        .single();

      if (projectError?.code === "23505") {
        const { data: conflictProject } = await dbClient
          .from("projects")
          .select("id")
          .eq("user_id", userId)
          .eq("name", normalized.projectName)
          .maybeSingle();
        projectId = conflictProject?.id ?? null;
      } else if (projectError || !createdProject) {
        return NextResponse.json(
          { error: "Failed to resolve project record" },
          { status: 500 }
        );
      } else {
        projectId = createdProject.id;
      }
    }
  }

  if (!projectId) {
    return NextResponse.json({ error: "Failed to resolve project record" }, { status: 500 });
  }

  const { data: scanRun, error: scanError } = await dbClient
    .from("scan_runs")
    .insert({
      user_id: userId,
      project_id: projectId,
      source: normalized.source,
      branch: normalized.branch,
      commit_sha: normalized.commitSha,
      total_files: normalized.totalFiles,
      duration_ms: normalized.durationMs,
      vibe_score: normalized.vibeScore,
      issue_count: summary.issueCount,
      error_count: summary.errorCount,
      warning_count: summary.warningCount,
      info_count: summary.infoCount,
      status: summary.status,
      raw_report: normalized.rawReport,
      metadata: normalized.metadata,
    })
    .select("id, status, issue_count, created_at")
    .single();

  if (scanError || !scanRun) {
    return NextResponse.json({ error: "Failed to persist scan run" }, { status: 500 });
  }

  if (normalized.issues.length > 0) {
    const issueRows = normalized.issues.map((issue) => ({
      scan_run_id: scanRun.id,
      user_id: userId,
      project_id: projectId,
      source: issue.source,
      rule_id: issue.rule_id,
      category: issue.category,
      severity: issue.severity,
      file_path: issue.file_path,
      line_start: issue.line_start,
      line_end: issue.line_end,
      column_start: issue.column_start,
      message: issue.message,
      explanation: issue.explanation,
      code_snippet: issue.code_snippet,
      remediation_suggestion: issue.remediation_suggestion,
      audit_status: "open",
    }));

    for (let i = 0; i < issueRows.length; i += ISSUE_BATCH_SIZE) {
      const batch = issueRows.slice(i, i + ISSUE_BATCH_SIZE);
      const { error: issuesError } = await dbClient.from("scan_issues").insert(batch);
      if (issuesError) {
        // Compensate so no orphaned partial scan_runs row remains
        await dbClient.from("scan_runs").delete().eq("id", scanRun.id).eq("user_id", userId);
        return NextResponse.json(
          { error: "Failed to persist scanned issues" },
          { status: 500 }
        );
      }
    }
  }

  return NextResponse.json(
    {
      id: scanRun.id,
      scanRunId: scanRun.id,
      projectId,
      source: normalized.source,
      status: scanRun.status,
      issueCount: scanRun.issue_count,
      createdAt: scanRun.created_at,
    },
    { status: 201 }
  );
}
