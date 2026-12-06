import { NextResponse, type NextRequest } from "next/server";
import { requireAuthenticatedUser } from "@/lib/supabase/api-auth";
import { handleScanIngestPost } from "@/lib/scans/ingest-handler";
import type { ScanRunRecord } from "@/lib/supabase/types";

function readNumberMeta(metadata: Record<string, unknown> | null | undefined, key: string): number {
  const value = metadata?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export async function GET() {
  const auth = await requireAuthenticatedUser();
  if (auth.errorResponse) return auth.errorResponse;
  const { supabase, user } = auth;

  const { data, error } = await supabase
    .from("scan_runs")
    .select(
      "id, user_id, project_id, source, branch, commit_sha, total_files, duration_ms, vibe_score, issue_count, error_count, warning_count, info_count, status, metadata, created_at, projects(id, name, repo_slug)"
    )
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    return NextResponse.json({ error: "Failed to load scan runs" }, { status: 500 });
  }

  const scans = (data ?? []) as unknown as ScanRunRecord[];
  const slopValues = scans.map((s) => {
    const fromMeta = s.metadata?.slopIndex;
    if (typeof fromMeta === "number" && Number.isFinite(fromMeta)) {
      return Math.max(0, Math.min(100, Math.round(fromMeta)));
    }
    return s.vibe_score !== null ? Math.round(Number(s.vibe_score) * 100) : 0;
  });

  const avgSlopIndex =
    slopValues.length > 0
      ? Math.round(slopValues.reduce((sum, val) => sum + val, 0) / slopValues.length)
      : 0;
  const aiDebtValues = scans
    .map((s) => s.metadata?.aiDebtScore)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));

  const gateResults = scans.map((s) =>
    typeof s.metadata?.gatePassed === "boolean"
      ? s.metadata.gatePassed
      : s.status !== "failed"
  );

  const summary = {
    globalHealthScore: Math.max(0, 100 - avgSlopIndex),
    avgSlopIndex,
    unresolvedSlop: scans.reduce((sum, s) => sum + s.issue_count, 0),
    totalFixable: scans.reduce(
      (sum, s) => sum + readNumberMeta(s.metadata, "fixableCount"),
      0
    ),
    totalDebtHours: Number(
      scans
        .reduce((sum, s) => sum + readNumberMeta(s.metadata, "estimatedDebtHours"), 0)
        .toFixed(1)
    ),
    avgAiDebtScore:
      aiDebtValues.length > 0
        ? Math.round(aiDebtValues.reduce((sum, val) => sum + val, 0) / aiDebtValues.length)
        : 0,
    gatePassRate:
      gateResults.length > 0
        ? Math.round((gateResults.filter(Boolean).length / gateResults.length) * 100)
        : 100,
    activeProjects: new Set(scans.map((s) => s.project_id ?? s.projects?.name ?? "default")).size,
    hasLiveUploads: scans.length > 0,
  };

  return NextResponse.json({ summary, scans });
}

export async function POST(request: NextRequest) {
  return handleScanIngestPost(request);
}
