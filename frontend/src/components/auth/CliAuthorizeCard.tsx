"use client";

import { useState } from "react";
import { Terminal, Code2, ShieldCheck, AlertCircle, Loader2, CheckCircle2 } from "lucide-react";
import { safeParseJson } from "@/lib/supabase/validation";

interface CliAuthorizeCardProps {
  email: string;
  client: "cli" | "vscode";
  redirectUri: string;
  state: string;
}

export default function CliAuthorizeCard({
  email,
  client,
  redirectUri,
  state,
}: CliAuthorizeCardProps) {
  const [isAuthorizing, setIsAuthorizing] = useState(false);
  const [authorized, setAuthorized] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const clientName = client === "vscode" ? "AntiSlop VS Code Extension" : "AntiSlop CLI";

  const handleAuthorize = async () => {
    setIsAuthorizing(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/cli-authorize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          redirectUri,
          state,
          client,
        }),
      });
      const data = await safeParseJson<{ redirectUrl?: string; error?: string }>(res);
      if (!res.ok || !data?.redirectUrl) {
        setError(data?.error ?? `Authorization failed (HTTP ${res.status}).`);
        setIsAuthorizing(false);
        return;
      }

      setAuthorized(true);
      window.location.assign(data.redirectUrl);
    } catch {
      setError("Network error while authorizing client.");
      setIsAuthorizing(false);
    }
  };

  return (
    <div className="w-full max-w-md bg-[#0f0f13] border border-white/10 rounded-2xl shadow-2xl overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 bg-[#111] border-b border-white/10">
        <div className="flex gap-2">
          <div className="w-2.5 h-2.5 rounded-full bg-[#ff5f56]" />
          <div className="w-2.5 h-2.5 rounded-full bg-[#ffbd2e]" />
          <div className="w-2.5 h-2.5 rounded-full bg-[#27c93f]" />
        </div>
        <div className="text-[10px] text-white/40 font-mono uppercase tracking-widest flex items-center gap-1.5">
          {client === "vscode" ? <Code2 size={12} /> : <Terminal size={12} />}
          supabase_client_auth
        </div>
        <div className="w-10" />
      </div>

      <div className="p-7 space-y-5">
        <div className="space-y-2 text-center">
          <div className="w-11 h-11 rounded-xl bg-terminal-green/10 border border-terminal-green/30 text-terminal-green flex items-center justify-center mx-auto">
            <ShieldCheck size={22} />
          </div>
          <h1 className="text-xl font-mono font-bold text-white">Authorize {clientName}</h1>
          <p className="text-xs font-mono text-white/55 leading-relaxed">
            Connect your Supabase session as <span className="text-white">{email}</span> so{" "}
            {clientName} can sync AST scans and audit findings to your dashboard.
          </p>
        </div>

        <div className="bg-[#0a0a0a] border border-white/10 rounded-lg p-3.5 text-[11px] font-mono text-white/60 space-y-1">
          <div>
            <span className="text-white/40">Callback:</span> {redirectUri}
          </div>
          <div>
            <span className="text-white/40">Scope:</span> Scan ingest &amp; project sync (revocable in Dashboard)
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-lg border border-[#ff5f56]/40 bg-[#ff5f56]/10 text-xs font-mono text-[#ff5f56] flex items-center gap-2">
            <AlertCircle size={14} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {authorized ? (
          <div className="p-3 rounded-lg border border-terminal-green/40 bg-terminal-green/10 text-xs font-mono text-terminal-green flex items-center gap-2">
            <CheckCircle2 size={14} className="shrink-0" />
            <span>Redirecting credentials back to {clientName}...</span>
          </div>
        ) : (
          <button
            type="button"
            disabled={isAuthorizing}
            onClick={handleAuthorize}
            className="w-full py-3 rounded-lg bg-terminal-green text-black font-mono font-bold text-sm hover:bg-terminal-green/90 transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {isAuthorizing && <Loader2 size={16} className="animate-spin" />}
            Authorize &amp; Connect
          </button>
        )}
      </div>
    </div>
  );
}
