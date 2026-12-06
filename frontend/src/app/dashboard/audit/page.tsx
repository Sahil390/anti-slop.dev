import { loadDashboardContext } from "@/lib/supabase/dashboard-data";
import SetupBanner from "@/components/dashboard/SetupBanner";
import AuditWorkbench from "@/components/dashboard/AuditWorkbench";
import { AuditStatusBadge } from "@/components/dashboard/Badges";

export default async function AuditQueuePage() {
  const ctx = await loadDashboardContext();

  return (
    <div className="max-w-7xl mx-auto space-y-8">
      <div>
        <h1 className="text-3xl font-heading font-bold text-white mb-2">
          Change Audit Queue
        </h1>
        <p className="text-white/50 font-mono text-sm">
          Inspect, triage, and record audit verdicts on changes scanned by the CLI and VS Code extension.
        </p>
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

      <AuditWorkbench initialIssues={ctx.issues} projects={ctx.projects} />

      {/* Recent Audit Events Trail */}
      <div className="bg-[#0f0f13] border border-white/10 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-white/10 bg-[#111] flex items-center justify-between">
          <h2 className="text-sm font-mono font-bold text-white uppercase tracking-wider">
            Recent Audit Trail ({ctx.auditEvents.length})
          </h2>
        </div>

        {ctx.auditEvents.length === 0 ? (
          <div className="p-8 text-center text-xs font-mono text-white/40">
            Audit status transitions will be recorded here automatically.
          </div>
        ) : (
          <div className="divide-y divide-white/5 max-h-80 overflow-y-auto">
            {ctx.auditEvents.slice(0, 25).map((ev) => (
              <div
                key={ev.id}
                className="px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs font-mono"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <AuditStatusBadge status={ev.from_status} />
                  <span className="text-white/40">-&gt;</span>
                  <AuditStatusBadge status={ev.to_status} />
                  {ev.note && <span className="text-white/75 ml-2">{ev.note}</span>}
                </div>
                <span className="text-[11px] text-white/35">
                  {new Date(ev.created_at).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
