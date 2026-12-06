import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, AlertCircle } from "lucide-react";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { isUuid } from "@/lib/supabase/validation";
import type { ScanIssueRecord, ScanRunRecord } from "@/lib/supabase/types";
import AuditWorkbench from "@/components/dashboard/AuditWorkbench";
import { RunStatusBadge, SourceBadge } from "@/components/dashboard/Badges";

export default async function ScanReportDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!isUuid(id)) {
    notFound();
  }

  if (!isSupabaseConfigured()) {
    return (
      <div className="max-w-5xl mx-auto p-8 bg-[#0f0f13] border border-white/10 rounded-xl font-mono text-xs text-white/60">
        Configure NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to inspect scan runs.
      </div>
    );
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) notFound();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) notFound();

  const [scanRes, issuesRes] = await Promise.all([
    supabase
      .from("scan_runs")
      .select("*, projects(id, name, repo_slug)")
      .eq("id", id)
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("scan_issues")
      .select("*, projects(id, name), scan_runs(id, branch, commit_sha, source)")
      .eq("scan_run_id", id)
      .eq("user_id", user.id)
      .order("created_at", { ascending: true }),
  ]);

  if (scanRes.error || !scanRes.data) {
    notFound();
  }

  const scan = scanRes.data as ScanRunRecord;
  const issues = (issuesRes.data ?? []) as ScanIssueRecord[];

  return (
    <div className="max-w-7xl mx-auto space-y-8">
      <div className="space-y-4">
        <Link
          href="/dashboard/reports"
          className="inline-flex items-center gap-2 text-xs font-mono text-white/50 hover:text-terminal-green transition-colors"
        >
          <ArrowLeft size={14} /> Back to Scan Reports
        </Link>

        <div className="bg-[#0f0f13] border border-white/10 rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <SourceBadge source={scan.source} />
              <RunStatusBadge status={scan.status} />
              <span className="text-xs font-mono text-white/40">
                Run {scan.id.slice(0, 8)}
              </span>
            </div>
            <h1 className="text-2xl font-heading font-bold text-white">
              {scan.projects?.name ?? "default-workspace"}
            </h1>
            <p className="text-xs font-mono text-white/50">
              Branch <span className="text-white">{scan.branch}</span>
              {scan.commit_sha ? ` · Commit ${scan.commit_sha}` : ""} · Scanned{" "}
              {scan.total_files} file(s) in {scan.duration_ms}ms ·{" "}
              {new Date(scan.created_at).toLocaleString()}
            </p>
          </div>

          <div className="grid grid-cols-3 gap-4 font-mono text-center bg-[#0a0a0a] border border-white/10 rounded-lg p-3">
            <div>
              <div className="text-lg font-bold text-[#ff5f56]">{scan.error_count}</div>
              <div className="text-[10px] text-white/40 uppercase">Errors</div>
            </div>
            <div>
              <div className="text-lg font-bold text-[#ffbd2e]">{scan.warning_count}</div>
              <div className="text-[10px] text-white/40 uppercase">Warnings</div>
            </div>
            <div>
              <div className="text-lg font-bold text-terminal-green">
                {issues.filter((i) => i.audit_status === "fixed").length}
              </div>
              <div className="text-[10px] text-white/40 uppercase">Fixed</div>
            </div>
          </div>
        </div>
      </div>

      {issuesRes.error ? (
        <div className="p-4 rounded-xl border border-[#ff5f56]/40 bg-[#ff5f56]/10 text-xs font-mono text-[#ff5f56] flex items-center gap-2">
          <AlertCircle size={16} className="shrink-0" />
          <span>Failed to load scan issues: {issuesRes.error.message}</span>
        </div>
      ) : (
        <AuditWorkbench initialIssues={issues} showProjectFilter={false} />
      )}

      {scan.raw_report && (
        <div className="bg-[#0f0f13] border border-white/10 rounded-xl overflow-hidden">
          <div className="px-6 py-3 border-b border-white/10 bg-[#111] text-xs font-mono text-white/60 uppercase tracking-wider">
            Raw Imported Report
          </div>
          <pre className="p-6 text-xs font-mono text-white/75 overflow-x-auto max-h-96">
            <code>{scan.raw_report}</code>
          </pre>
        </div>
      )}
    </div>
  );
}
