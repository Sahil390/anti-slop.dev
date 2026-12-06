import { loadDashboardContext } from "@/lib/supabase/dashboard-data";
import SetupBanner from "@/components/dashboard/SetupBanner";
import TokensPanel from "@/components/dashboard/TokensPanel";
import ScanIngestPanel from "@/components/dashboard/ScanIngestPanel";

export default async function CliSyncPage() {
  const ctx = await loadDashboardContext();

  return (
    <div className="max-w-6xl mx-auto space-y-8">
      <div>
        <h1 className="text-3xl font-heading font-bold text-white mb-2">
          CLI &amp; VS Code Sync
        </h1>
        <p className="text-white/50 font-mono text-sm">
          Issue API tokens and upload local AST or VS Code scans into Supabase for auditing.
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

      <TokensPanel
        initialTokens={ctx.tokens}
        projects={ctx.projects}
        disabled={!ctx.configured || !ctx.schemaReady || !ctx.user}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-[#0f0f13] border border-white/10 rounded-xl p-6 space-y-3">
          <h3 className="text-sm font-mono font-bold text-white uppercase tracking-wider">
            1. Sync via AntiSlop CLI
          </h3>
          <p className="text-xs font-mono text-white/55 leading-relaxed">
            Run the CLI with <code className="text-white">--upload</code> and your token to push scan findings directly to <code className="text-white">POST /api/scans/ingest</code>.
          </p>
          <pre className="bg-[#0a0a0a] border border-white/10 rounded-lg p-4 text-xs font-mono text-terminal-green overflow-x-auto">
            <code>{`export ANTISLOP_TOKEN="as_live_your_token"
npx antislop scan . --upload --dashboard-url http://localhost:3000`}</code>
          </pre>
        </div>

        <div className="bg-[#0f0f13] border border-white/10 rounded-xl p-6 space-y-3">
          <h3 className="text-sm font-mono font-bold text-white uppercase tracking-wider">
            2. Sync via VS Code Extension
          </h3>
          <p className="text-xs font-mono text-white/55 leading-relaxed">
            Store your token in VS Code SecretStorage and push analyzed file findings straight to the audit queue.
          </p>
          <pre className="bg-[#0a0a0a] border border-white/10 rounded-lg p-4 text-xs font-mono text-white/85 overflow-x-auto">
            <code>{`1. Open Command Palette (Ctrl+Shift+P)
2. Run "Anti-Slop: Configure Dashboard Sync Token"
3. Run "Anti-Slop: Sync Results to Dashboard"`}</code>
          </pre>
        </div>
      </div>

      <ScanIngestPanel
        projects={ctx.projects}
        disabled={!ctx.configured || !ctx.schemaReady || !ctx.user}
      />
    </div>
  );
}
