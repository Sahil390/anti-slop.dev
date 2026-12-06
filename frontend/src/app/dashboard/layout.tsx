import DashboardSidebar from "@/components/DashboardSidebar";
import { loadDashboardContext } from "@/lib/supabase/dashboard-data";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Audit Dashboard | AntiSlop.dev",
  description: "Audit code changes scanned by the AntiSlop VS Code extension and CLI.",
};

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const ctx = await loadDashboardContext();

  return (
    <div className="flex h-screen bg-[#0a0a0a] selection:bg-terminal-green/20 selection:text-terminal-green overflow-hidden">
      {/* Sidebar Component */}
      <DashboardSidebar user={ctx.user} configured={ctx.configured} />

      {/* Main Content Area */}
      <main className="flex-1 relative flex flex-col h-screen overflow-hidden">
        {/* Subtle Blueprint Grid Background */}
        <div className="absolute inset-0 z-0 pointer-events-none opacity-50 bg-blueprint-grid" />

        {/* Top Header */}
        <header className="h-16 border-b border-white/10 bg-[#0a0a0a] flex items-center justify-between px-8 z-10 shrink-0">
          <div className="font-mono text-xs text-white/50 tracking-widest uppercase">
            ../dashboard/audit-console
          </div>
          <div className="flex items-center gap-4">
            <div className="hidden md:flex items-center gap-2 text-xs font-mono">
              <span
                className={`w-2 h-2 rounded-full ${
                  ctx.configured && ctx.schemaReady
                    ? "bg-terminal-green animate-pulse"
                    : "bg-[#ffbd2e]"
                }`}
              />
              <span className={ctx.configured && ctx.schemaReady ? "text-terminal-green" : "text-[#ffbd2e]"}>
                {ctx.configured && ctx.schemaReady
                  ? "Supabase Connected"
                  : ctx.configured
                    ? "Schema Migration Needed"
                    : "Supabase Setup Pending"}
              </span>
            </div>
          </div>
        </header>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-8 z-10 relative">
          {children}
        </div>
      </main>
    </div>
  );
}
