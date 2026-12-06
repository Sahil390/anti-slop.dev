import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { loadDashboardContext } from "@/lib/supabase/dashboard-data";
import SetupBanner from "@/components/dashboard/SetupBanner";
import DeleteScanButton from "@/components/dashboard/DeleteScanButton";
import { RunStatusBadge, SourceBadge } from "@/components/dashboard/Badges";

export default async function ScanReportsPage() {
  const ctx = await loadDashboardContext();

  return (
    <div className="max-w-6xl mx-auto space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-heading font-bold text-white mb-2">Scan Reports</h1>
          <p className="text-white/50 font-mono text-sm">
            Every CLI scan run and VS Code workspace analysis persisted in Supabase.
          </p>
        </div>
        <Link
          href="/dashboard/cli"
          className="px-4 py-2 rounded-lg bg-terminal-green text-black font-mono font-bold text-xs hover:bg-terminal-green/90 transition-colors self-start"
        >
          Import / Sync New Scan
        </Link>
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

      <div className="bg-[#0f0f13] border border-white/10 rounded-xl overflow-hidden">
        {ctx.scans.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <p className="text-sm font-mono text-white/60">No scan runs recorded yet.</p>
            <p className="text-xs font-mono text-white/40">
              Run <code className="text-white">antislop scan --upload</code> or import a report from{" "}
              <Link href="/dashboard/cli" className="text-terminal-green hover:underline">
                CLI &amp; VS Code Sync
              </Link>
              .
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/10 bg-[#111] text-[10px] font-mono uppercase tracking-widest text-white/40">
                  <th className="px-6 py-4 font-normal">Run ID</th>
                  <th className="px-6 py-4 font-normal">Source</th>
                  <th className="px-6 py-4 font-normal">Project / Branch</th>
                  <th className="px-6 py-4 font-normal">Files / Time</th>
                  <th className="px-6 py-4 font-normal">Status</th>
                  <th className="px-6 py-4 font-normal text-right">Issues</th>
                  <th className="px-6 py-4 font-normal text-right">Action</th>
                </tr>
              </thead>
              <tbody className="text-xs font-mono divide-y divide-white/5">
                {ctx.scans.map((scan) => (
                  <tr key={scan.id} className="hover:bg-white/[0.02] transition-colors">
                    <td className="px-6 py-4 text-white/80">
                      <div>{scan.id.slice(0, 8)}</div>
                      <div className="text-[10px] text-white/35 mt-1">
                        {new Date(scan.created_at).toLocaleString()}
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <SourceBadge source={scan.source} />
                    </td>
                    <td className="px-6 py-4">
                      <div className="text-white font-semibold">
                        {scan.projects?.name ?? "default"}
                      </div>
                      <div className="text-[10px] text-white/40 mt-0.5">
                        {scan.branch}
                        {scan.commit_sha ? ` @ ${scan.commit_sha.slice(0, 7)}` : ""}
                      </div>
                    </td>
                    <td className="px-6 py-4 text-white/65">
                      <div>
                        {scan.total_files} file(s) · {scan.duration_ms}ms
                      </div>
                      {typeof scan.metadata?.slopIndex === "number" && (
                        <div className="text-[10px] text-white/40 mt-0.5">
                          Index {scan.metadata.slopIndex}/100
                          {typeof scan.metadata.grade === "string"
                            ? ` (${scan.metadata.grade})`
                            : ""}
                        </div>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      <RunStatusBadge status={scan.status} />
                    </td>
                    <td className="px-6 py-4 text-right text-white">
                      {scan.issue_count}
                      <span className="text-[10px] text-white/40 block">
                        {scan.error_count}E / {scan.warning_count}W
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="inline-flex items-center gap-3">
                        <Link
                          href={`/dashboard/reports/${scan.id}`}
                          className="inline-flex items-center gap-1 text-terminal-green hover:underline"
                        >
                          Audit <ArrowUpRight size={13} />
                        </Link>
                        <DeleteScanButton scanId={scan.id} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
