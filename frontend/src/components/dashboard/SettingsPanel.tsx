"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { User, Download, CheckCircle2, AlertCircle, Loader2 } from "lucide-react";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import type { AuditEventRecord, ScanIssueRecord } from "@/lib/supabase/types";

interface SettingsPanelProps {
  email: string;
  initialName: string;
  configured: boolean;
  hasUrl?: boolean;
  hasAnonKey?: boolean;
  hasSecretKey: boolean;
  schemaReady: boolean;
  issues: ScanIssueRecord[];
  auditEvents: AuditEventRecord[];
}

export default function SettingsPanel({
  email,
  initialName,
  configured,
  hasUrl = false,
  hasAnonKey = false,
  hasSecretKey,
  schemaReady,
  issues,
  auditEvents,
}: SettingsPanelProps) {
  const router = useRouter();
  const [draftName, setDraftName] = useState<string | null>(null);
  const fullName = draftName ?? initialName;
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSaveProfile = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setMessage(null);
    setError(null);

    const supabase = createBrowserSupabaseClient();
    if (!supabase) {
      setError("Supabase browser client is not configured yet.");
      return;
    }

    setIsSaving(true);
    try {
      const { error: updateErr } = await supabase.auth.updateUser({
        data: { full_name: fullName.trim() },
      });
      if (updateErr) {
        setError(updateErr.message);
        return;
      }
      setMessage("Profile display name updated.");
      router.refresh();
    } catch {
      setError("Failed to update profile.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleExportAuditJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      issueCount: issues.length,
      auditEventCount: auditEvents.length,
      issues,
      auditEvents,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `antislop-audit-export-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#0f0f13] border border-white/10 rounded-xl p-6 space-y-5">
        <div className="border-b border-white/10 pb-4">
          <h2 className="text-base font-mono font-bold text-white flex items-center gap-2">
            <User size={16} className="text-terminal-green" />
            Supabase Account Profile
          </h2>
        </div>

        {error && (
          <div className="p-3 rounded-lg border border-[#ff5f56]/40 bg-[#ff5f56]/10 text-xs font-mono text-[#ff5f56] flex items-center gap-2">
            <AlertCircle size={14} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {message && (
          <div className="p-3 rounded-lg border border-terminal-green/40 bg-terminal-green/10 text-xs font-mono text-terminal-green flex items-center gap-2">
            <CheckCircle2 size={14} className="shrink-0" />
            <span>{message}</span>
          </div>
        )}

        <form onSubmit={handleSaveProfile} className="space-y-4 max-w-md">
          <div>
            <label className="text-[10px] font-mono uppercase tracking-widest text-white/40 block mb-1.5">
              Account Email
            </label>
            <input
              type="email"
              disabled
              value={email || "Not signed in"}
              className="w-full bg-[#0a0a0a] border border-white/10 rounded-lg px-3 py-2 text-xs font-mono text-white/50"
            />
          </div>

          <div>
            <label className="text-[10px] font-mono uppercase tracking-widest text-white/40 block mb-1.5">
              Display Name
            </label>
            <input
              type="text"
              value={fullName}
              onChange={(e) => setDraftName(e.target.value)}
              className="w-full bg-[#0a0a0a] border border-white/10 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-terminal-green/50"
            />
          </div>

          <button
            type="submit"
            disabled={!configured || isSaving}
            className="px-4 py-2 rounded-lg bg-white text-black hover:bg-white/90 font-mono font-bold text-xs flex items-center gap-2 disabled:opacity-50"
          >
            {isSaving && <Loader2 size={14} className="animate-spin" />}
            Save Profile
          </button>
        </form>
      </div>

      <div className="bg-[#0f0f13] border border-white/10 rounded-xl p-6 space-y-4">
        <h2 className="text-base font-mono font-bold text-white">Supabase Environment Checklist</h2>
        <div className="space-y-2 font-mono text-xs">
          <div className="flex items-center justify-between p-3 rounded-lg bg-[#0a0a0a] border border-white/5">
            <span className="text-white/75">SUPABASE_SECRET_KEY (server-only in .env.local)</span>
            <span className={hasSecretKey ? "text-terminal-green" : "text-[#ff5f56]"}>
              {hasSecretKey ? "CONFIGURED" : "MISSING"}
            </span>
          </div>
          <div className="flex items-center justify-between p-3 rounded-lg bg-[#0a0a0a] border border-white/5">
            <span className="text-white/75">NEXT_PUBLIC_SUPABASE_ANON_KEY (Publishable key)</span>
            <span className={hasAnonKey ? "text-terminal-green" : "text-[#ffbd2e]"}>
              {hasAnonKey ? "CONFIGURED" : "REQUIRED IN .env.local"}
            </span>
          </div>
          <div className="flex items-center justify-between p-3 rounded-lg bg-[#0a0a0a] border border-white/5">
            <span className="text-white/75">NEXT_PUBLIC_SUPABASE_URL (Project URL)</span>
            <span className={hasUrl ? "text-terminal-green" : "text-[#ffbd2e]"}>
              {hasUrl ? "CONFIGURED" : "REQUIRED IN .env.local"}
            </span>
          </div>
          <div className="flex items-center justify-between p-3 rounded-lg bg-[#0a0a0a] border border-white/5">
            <span className="text-white/75">Migration (supabase/migrations/001_audit_schema.sql)</span>
            <span className={schemaReady && configured ? "text-terminal-green" : "text-[#ffbd2e]"}>
              {schemaReady && configured ? "READY" : "PENDING"}
            </span>
          </div>
        </div>
      </div>

      <div className="bg-[#0f0f13] border border-white/10 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-mono font-bold text-white">Export Audit Trail</h2>
          <p className="text-xs font-mono text-white/50 mt-1">
            Download all audited issues and event history as JSON.
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportAuditJson}
          className="px-4 py-2 rounded-lg border border-white/15 bg-[#141418] text-white hover:border-terminal-green/50 hover:text-terminal-green font-mono text-xs flex items-center gap-2 self-start sm:self-auto"
        >
          <Download size={14} />
          Export JSON
        </button>
      </div>
    </div>
  );
}
