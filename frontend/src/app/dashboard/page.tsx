import Link from "next/link";
import {
  Activity,
  ShieldAlert,
  CheckCircle2,
  FolderGit2,
  ArrowUpRight,
  Terminal,
  Code2,
} from "lucide-react";
import { loadDashboardContext } from "@/lib/supabase/dashboard-data";
import SetupBanner from "@/components/dashboard/SetupBanner";
import ScanIngestPanel from "@/components/dashboard/ScanIngestPanel";
import {
  AuditStatusBadge,
  RunStatusBadge,
  SeverityBadge,
  SourceBadge,
} from "@/components/dashboard/Badges";

function formatScanTelemetry(metadata: Record<string, unknown> | null | undefined): string | null {
  if (!metadata) return null;
  const parts: string[] = [];
  if (typeof metadata.prNumber === "number") {
    parts.push(`PR #${metadata.prNumber}`);
  }
  if (typeof metadata.slopIndex === "number") {
    const grade = typeof metadata.grade === "string" ? ` (${metadata.grade})` : "";
    parts.push(`Index ${metadata.slopIndex}/100${grade}`);
  }
  if (typeof metadata.aiDebtScore === "number") {
    parts.push(`AI ${metadata.aiDebtScore}%`);
  }
  if (typeof metadata.estimatedDebtHours === "number" && metadata.estimatedDebtHours > 0) {
    parts.push(`${metadata.estimatedDebtHours}h debt`);
  }
  if (typeof metadata.gatePassed === "boolean") {
    parts.push(metadata.gatePassed ? "Gate PASSED" : "Gate BLOCKED");
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

export default async function DashboardOverview() {
  const ctx = await loadDashboardContext();

  const {
    totalScans,
    cliScans,
    vscodeScans,
    openIssues,
    auditedIssues,
    totalProjects,
    totalAuditEvents,
  } = ctx.counts;

  const slopScores = ctx.scans
    .map((s) =>
      typeof s.metadata?.slopIndex === "number"
        ? s.metadata.slopIndex
        : s.vibe_score !== null
          ? Math.round(Number(s.vibe_score) * 100)
          : null
    )
    .filter((v): v is number => v !== null);

  const avgSlopIndex =
    slopScores.length > 0
      ? Math.round(slopScores.reduce((sum, val) => sum + val, 0) / slopScores.length)
      : null;

  const metrics = [
    {
      label: "Scanned Runs (CLI / VS Code)",
      value: String(totalScans),
      badge: `${cliScans} CLI · ${vscodeScans} VS Code`,
      icon: Activity,
      color: "text-terminal-green",
    },
    {
      label: "Open Changes to Audit",
      value: String(openIssues),
      badge: openIssues === 0 ? "Clear" : "Needs Review",
      icon: ShieldAlert,
      color: openIssues > 0 ? "text-[#ffbd2e]" : "text-terminal-green",
    },
    {
      label: "Audited / Resolved",
      value: String(auditedIssues),
      badge:
        avgSlopIndex !== null
          ? `${totalAuditEvents} events · Avg Index ${avgSlopIndex}`
          : `${totalAuditEvents} events`,
      icon: CheckCircle2,
      color: "text-[#27c93f]",
    },
    {
      label: "Tracked Projects",
      value: String(totalProjects),
      badge: "RLS Scoped",
      icon: FolderGit2,
      color: "text-white",
    },
  ];

  const recentScans = ctx.scans.slice(0, 6);
  const openQueuePreview = ctx.issues
    .filter((i) => i.audit_status === "open")
    .slice(0, 5);

  return (
    <div className="max-w-6xl mx-auto space-y-8">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-heading font-bold text-white mb-2">
            Scan Audit Dashboard
          </h1>
          <p className="text-white/50 font-mono text-sm">
            Audit code changes flagged by the AntiSlop VS Code extension, CLI scans, and PR gates.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link
            href="/dashboard/audit"
            className="px-4 py-2 rounded-lg bg-terminal-green text-black font-mono font-bold text-xs hover:bg-terminal-green/90 transition-colors"
          >
            Open Audit Queue ({openIssues})
          </Link>
          <Link
            href="/dashboard/cli"
            className="px-4 py-2 rounded-lg border border-white/10 bg-[#0f0f13] text-white/80 hover:border-white/30 font-mono text-xs transition-colors"
          >
            Manage Sync Tokens
          </Link>
        </div>
      </div>

      <SetupBanner
        configured={ctx.configured}
        hasUrl={ctx.hasUrl}
        hasAnonKey={ctx.hasAnonKey}
        missingVars={ctx.missingVars}
        hasSecretKey={ctx.hasSecretKey}
        schemaReady={ctx.schemaReady}
        schemaError={ctx.schemaError}
      />

      {/* Metrics Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {metrics.map((metric) => (
          <div
            key={metric.label}
            className="bg-[#0f0f13] border border-white/10 rounded-xl p-5 shadow-lg hover:border-white/20 transition-colors"
          >
            <div className="flex justify-between items-start mb-4">
              <div className="p-2 bg-white/5 rounded-lg">
                <metric.icon size={20} className={metric.color} />
              </div>
              <div className="text-[11px] font-mono px-2 py-1 rounded bg-white/5 text-white/60">
                {metric.badge}
              </div>
            </div>

            <div>
              <div className="text-3xl font-bold text-white mb-1 font-mono tracking-tight">
                {metric.value}
              </div>
              <div className="text-sm text-white/50">{metric.label}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Recent Scans Table */}
        <div className="lg:col-span-2 bg-[#0f0f13] border border-white/10 rounded-xl shadow-lg overflow-hidden flex flex-col">
          <div className="px-6 py-5 border-b border-white/10 flex justify-between items-center bg-[#111]">
            <h2 className="text-lg font-semibold text-white">Recent CLI &amp; VS Code Scans</h2>
            <Link
              href="/dashboard/reports"
              className="text-xs font-mono text-terminal-green hover:underline flex items-center gap-1"
            >
              View All <ArrowUpRight size={14} />
            </Link>
          </div>

          {recentScans.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <p className="text-sm font-mono text-white/60">No scans synced yet.</p>
              <p className="text-xs font-mono text-white/40">
                Import a scan report below or run <code className="text-white">antislop scan --upload</code>.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/5 text-[10px] font-mono uppercase tracking-widest text-white/40">
                    <th className="px-6 py-4 font-normal">Source / Run</th>
                    <th className="px-6 py-4 font-normal">Project</th>
                    <th className="px-6 py-4 font-normal">Status</th>
                    <th className="px-6 py-4 font-normal text-right">Issues</th>
                  </tr>
                </thead>
                <tbody className="text-sm">
                  {recentScans.map((scan) => {
                    const telemetry = formatScanTelemetry(scan.metadata);
                    return (
                      <tr
                        key={scan.id}
                        className="border-b border-white/5 hover:bg-white/[0.02] transition-colors"
                      >
                        <td className="px-6 py-4 font-mono text-white/80">
                          <div className="flex items-center gap-2">
                            <SourceBadge source={scan.source} />
                            <Link
                              href={`/dashboard/reports/${scan.id}`}
                              className="hover:text-terminal-green hover:underline text-xs"
                            >
                              {scan.id.slice(0, 8)}
                            </Link>
                          </div>
                          <div className="text-[10px] text-white/35 mt-1">
                            {scan.branch} · {new Date(scan.created_at).toLocaleString()}
                          </div>
                          {telemetry && (
                            <div className="text-[10px] text-white/45 mt-0.5">{telemetry}</div>
                          )}
                        </td>
                        <td className="px-6 py-4 font-medium text-white">
                          {scan.projects?.name ?? "default"}
                        </td>
                        <td className="px-6 py-4">
                          <RunStatusBadge status={scan.status} />
                        </td>
                        <td className="px-6 py-4 text-right font-mono text-xs text-white/80">
                          {scan.issue_count}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Sync Quick Card */}
        <div className="bg-[#0f0f13] border border-white/10 rounded-xl shadow-lg p-6 flex flex-col gap-5">
          <div>
            <h2 className="text-lg font-semibold text-white mb-2">Extension &amp; CLI Sync</h2>
            <p className="text-sm text-white/60">
              Stream AST findings and PR quality gates straight into your Supabase audit log.
            </p>
          </div>

          <div className="space-y-3 font-mono text-xs">
            <div className="bg-[#0a0a0a] border border-white/10 rounded-lg p-3.5 space-y-1.5">
              <div className="text-[10px] uppercase tracking-widest text-white/40 flex items-center gap-1.5">
                <Terminal size={12} className="text-terminal-green" /> CLI &amp; PR Gate Sync
              </div>
              <div className="text-white/90 break-all">
                ANTISLOP_TOKEN=&lt;as_live_...&gt; npx antislop scan . --upload
              </div>
            </div>

            <div className="bg-[#0a0a0a] border border-white/10 rounded-lg p-3.5 space-y-1.5">
              <div className="text-[10px] uppercase tracking-widest text-white/40 flex items-center gap-1.5">
                <Code2 size={12} className="text-blue-400" /> VS Code Command
              </div>
              <div className="text-white/90">Anti-Slop: Sync Results to Dashboard</div>
            </div>

            <div className="bg-[#0a0a0a] border border-white/10 rounded-lg p-3.5 flex items-center justify-between">
              <span className="text-white/50">Active Tokens</span>
              <span className="text-terminal-green font-bold">
                {ctx.tokens.filter((t) => !t.revoked_at).length}
              </span>
            </div>
          </div>

          <div className="mt-auto">
            <Link
              href="/dashboard/cli"
              className="w-full bg-white text-black hover:bg-white/90 font-mono font-bold text-sm py-3 rounded-lg transition-colors flex justify-center"
            >
              Generate / Manage Tokens
            </Link>
          </div>
        </div>
      </div>

      {/* Pending Audit Queue Preview */}
      <div className="bg-[#0f0f13] border border-white/10 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-white/10 bg-[#111] flex items-center justify-between">
          <h2 className="text-base font-semibold text-white">Pending Change Audits</h2>
          <Link
            href="/dashboard/audit"
            className="text-xs font-mono text-terminal-green hover:underline flex items-center gap-1"
          >
            Audit All ({openIssues}) <ArrowUpRight size={14} />
          </Link>
        </div>

        {openQueuePreview.length === 0 ? (
          <div className="p-8 text-center text-xs font-mono text-white/45">
            No open findings waiting for audit.
          </div>
        ) : (
          <div className="divide-y divide-white/5">
            {openQueuePreview.map((issue) => (
              <div
                key={issue.id}
                className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <SourceBadge source={issue.source} />
                    <SeverityBadge severity={issue.severity} />
                    <AuditStatusBadge status={issue.audit_status} />
                    <span className="text-xs font-mono font-bold text-white">
                      {issue.rule_id}
                    </span>
                  </div>
                  <p className="text-xs text-white/75 truncate">{issue.message}</p>
                  <p className="text-[11px] font-mono text-white/40 truncate">
                    {issue.file_path}:{issue.line_start}
                  </p>
                </div>
                <Link
                  href="/dashboard/audit"
                  className="shrink-0 text-xs font-mono px-3 py-1.5 rounded-lg border border-white/10 bg-[#141418] text-white/80 hover:border-terminal-green/50 hover:text-terminal-green transition-colors self-start sm:self-center"
                >
                  Review
                </Link>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Direct Report Import */}
      <ScanIngestPanel
        projects={ctx.projects}
        disabled={!ctx.configured || !ctx.schemaReady || !ctx.user}
      />
    </div>
  );
}
