import { loadDashboardContext } from "@/lib/supabase/dashboard-data";
import SetupBanner from "@/components/dashboard/SetupBanner";
import ProjectsPanel from "@/components/dashboard/ProjectsPanel";

export default async function ProjectsPage() {
  const ctx = await loadDashboardContext();

  return (
    <div className="max-w-6xl mx-auto space-y-8">
      <div>
        <h1 className="text-3xl font-heading font-bold text-white mb-2">Projects</h1>
        <p className="text-white/50 font-mono text-sm">
          Track repositories scanned by the CLI and VS Code extension.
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

      <ProjectsPanel
        initialProjects={ctx.projects}
        scans={ctx.scans}
        issues={ctx.issues}
        disabled={!ctx.configured || !ctx.schemaReady || !ctx.user}
      />
    </div>
  );
}
