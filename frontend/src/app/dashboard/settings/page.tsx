import { loadDashboardContext } from "@/lib/supabase/dashboard-data";
import SetupBanner from "@/components/dashboard/SetupBanner";
import SettingsPanel from "@/components/dashboard/SettingsPanel";

export default async function SettingsPage() {
  const ctx = await loadDashboardContext();

  return (
    <div className="max-w-4xl mx-auto space-y-8">
      <div>
        <h1 className="text-3xl font-heading font-bold text-white mb-2">Settings</h1>
        <p className="text-white/50 font-mono text-sm">
          Manage your Supabase profile, verify connection status, and export audit logs.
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

      <SettingsPanel
        email={ctx.user?.email ?? ""}
        initialName={ctx.user?.fullName ?? ""}
        configured={ctx.configured}
        hasUrl={ctx.hasUrl}
        hasAnonKey={ctx.hasAnonKey}
        hasSecretKey={ctx.hasSecretKey}
        schemaReady={ctx.schemaReady}
        issues={ctx.issues}
        auditEvents={ctx.auditEvents}
      />
    </div>
  );
}
