import Link from "next/link";
import { AlertTriangle, Database, CheckCircle2 } from "lucide-react";

interface SetupBannerProps {
  configured: boolean;
  hasUrl?: boolean;
  hasAnonKey?: boolean;
  missingVars?: string[];
  hasSecretKey: boolean;
  schemaReady: boolean;
  schemaError: string | null;
}

export default function SetupBanner({
  configured,
  hasUrl = false,
  hasAnonKey = false,
  missingVars = [],
  hasSecretKey,
  schemaReady,
  schemaError,
}: SetupBannerProps) {
  if (configured && schemaReady) {
    return null;
  }

  const missingList =
    missingVars.length > 0
      ? missingVars
      : [
          ...(!hasUrl ? ["NEXT_PUBLIC_SUPABASE_URL"] : []),
          ...(!hasAnonKey ? ["NEXT_PUBLIC_SUPABASE_ANON_KEY"] : []),
        ];

  return (
    <div className="bg-[#0f0f13] border border-[#ffbd2e]/40 rounded-xl p-5 space-y-3">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-lg bg-[#ffbd2e]/10 text-[#ffbd2e] shrink-0">
            {configured ? <Database size={18} /> : <AlertTriangle size={18} />}
          </div>
          <div>
            <h2 className="text-sm font-mono font-bold text-white">
              {!configured
                ? "Finish Supabase Project Connection"
                : "Run Audit Schema Migration in Supabase"}
            </h2>
            <p className="text-xs font-mono text-white/60 mt-1 leading-relaxed">
              {!configured
                ? `Add ${missingList.join(" and ")} in frontend/.env.local from Supabase Dashboard -> Project Settings -> Data API / API Keys to activate Auth and live queries.`
                : `Database query reported: ${schemaError ?? "missing tables"}. Execute supabase/migrations/001_audit_schema.sql in your Supabase SQL Editor.`}
            </p>
          </div>
        </div>
        <Link
          href="/dashboard/settings"
          className="shrink-0 text-xs font-mono px-3 py-1.5 rounded-lg border border-white/10 bg-[#141418] text-white/80 hover:border-terminal-green/50 hover:text-terminal-green transition-colors"
        >
          Setup Details
        </Link>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-2 text-[11px] font-mono pt-1">
        <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#0a0a0a] border border-white/5">
          <CheckCircle2
            size={14}
            className={hasSecretKey ? "text-terminal-green" : "text-white/30"}
          />
          <span className="text-white/75">
            Secret Key: {hasSecretKey ? "Configured" : "Missing"}
          </span>
        </div>
        <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#0a0a0a] border border-white/5">
          <CheckCircle2
            size={14}
            className={hasAnonKey ? "text-terminal-green" : "text-[#ffbd2e]"}
          />
          <span className="text-white/75">
            Publishable Key: {hasAnonKey ? "Configured" : "Missing"}
          </span>
        </div>
        <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#0a0a0a] border border-white/5">
          <CheckCircle2
            size={14}
            className={hasUrl ? "text-terminal-green" : "text-[#ffbd2e]"}
          />
          <span className="text-white/75">
            Project URL: {hasUrl ? "Configured" : "Pending"}
          </span>
        </div>
        <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#0a0a0a] border border-white/5">
          <CheckCircle2
            size={14}
            className={schemaReady && configured ? "text-terminal-green" : "text-[#ffbd2e]"}
          />
          <span className="text-white/75">
            SQL Schema: {schemaReady && configured ? "Ready" : "Run 001_audit_schema.sql"}
          </span>
        </div>
      </div>
    </div>
  );
}
