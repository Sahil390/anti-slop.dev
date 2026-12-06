"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Copy, Check, Trash2, Plus, Loader2, AlertCircle } from "lucide-react";
import type { ApiTokenRecord, ProjectRecord } from "@/lib/supabase/types";
import { safeParseJson } from "@/lib/supabase/validation";

interface TokensPanelProps {
  initialTokens: ApiTokenRecord[];
  projects: ProjectRecord[];
  disabled?: boolean;
}

export default function TokensPanel({
  initialTokens,
  projects,
  disabled = false,
}: TokensPanelProps) {
  const router = useRouter();
  const [createdTokens, setCreatedTokens] = useState<ApiTokenRecord[]>([]);
  const [revokedOverrides, setRevokedOverrides] = useState<Record<string, string>>({});
  const [name, setName] = useState("Local CLI & VS Code");
  const [projectId, setProjectId] = useState("");
  const [newRawToken, setNewRawToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const tokens = useMemo(() => {
    const serverIds = new Set(initialTokens.map((t) => t.id));
    const merged = [
      ...createdTokens.filter((t) => !serverIds.has(t.id)),
      ...initialTokens,
    ];
    return merged.map((t) =>
      revokedOverrides[t.id] ? { ...t, revoked_at: revokedOverrides[t.id] } : t
    );
  }, [initialTokens, createdTokens, revokedOverrides]);

  const handleCreate = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setIsCreating(true);
    setError(null);
    setNewRawToken(null);

    try {
      const res = await fetch("/api/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          project_id: projectId || null,
        }),
      });
      const data = await safeParseJson<{
        error?: string;
        token?: ApiTokenRecord;
        rawToken?: string;
      }>(res);

      if (!res.ok || !data?.token || !data?.rawToken) {
        setError(data?.error ?? `Failed to generate token (HTTP ${res.status}).`);
        return;
      }

      setCreatedTokens((prev) => [data.token!, ...prev]);
      setNewRawToken(data.rawToken);
      router.refresh();
    } catch {
      setError("Network error while creating token.");
    } finally {
      setIsCreating(false);
    }
  };

  const handleRevoke = async (id: string) => {
    setRevokingId(id);
    setError(null);
    try {
      const res = await fetch(`/api/tokens/${id}`, { method: "DELETE" });
      const data = await safeParseJson<{ error?: string }>(res);
      if (!res.ok) {
        setError(data?.error ?? `Failed to revoke token (HTTP ${res.status}).`);
        return;
      }
      const now = new Date().toISOString();
      setRevokedOverrides((prev) => ({ ...prev, [id]: now }));
      router.refresh();
    } catch {
      setError("Network error while revoking token.");
    } finally {
      setRevokingId(null);
    }
  };

  const handleCopyToken = async () => {
    if (!newRawToken) return;
    try {
      await navigator.clipboard.writeText(newRawToken);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Clipboard copy failed. Copy the token text manually.");
    }
  };

  return (
    <div className="bg-[#0f0f13] border border-white/10 rounded-xl p-6 space-y-5">
      <div className="border-b border-white/10 pb-4">
        <h2 className="text-base font-mono font-bold text-white flex items-center gap-2">
          <KeyRound size={16} className="text-terminal-green" />
          CLI &amp; VS Code Sync Tokens
        </h2>
        <p className="text-xs font-mono text-white/50 mt-1">
          Tokens are SHA-256 hashed at rest in Supabase. Copy a newly generated token immediately.
        </p>
      </div>

      {error && (
        <div className="p-3 rounded-lg border border-[#ff5f56]/40 bg-[#ff5f56]/10 text-xs font-mono text-[#ff5f56] flex items-center gap-2">
          <AlertCircle size={14} className="shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {newRawToken && (
        <div className="p-4 rounded-lg border border-terminal-green/40 bg-terminal-green/10 space-y-2">
          <div className="text-[11px] font-mono font-bold text-terminal-green uppercase tracking-wider">
            Token Created (Shown Once)
          </div>
          <div className="flex items-center justify-between gap-3 bg-[#0a0a0a] border border-white/10 rounded px-3 py-2 font-mono text-xs text-white">
            <span className="truncate select-all">{newRawToken}</span>
            <button
              type="button"
              onClick={handleCopyToken}
              className="shrink-0 text-terminal-green hover:text-white flex items-center gap-1"
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
      )}

      <form onSubmit={handleCreate} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
        <div className="md:col-span-5">
          <label className="text-[10px] font-mono uppercase tracking-widest text-white/40 block mb-1.5">
            Token Label
          </label>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full bg-[#0a0a0a] border border-white/10 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-terminal-green/50"
          />
        </div>

        <div className="md:col-span-4">
          <label className="text-[10px] font-mono uppercase tracking-widest text-white/40 block mb-1.5">
            Bind to Project (Optional)
          </label>
          <select
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            className="w-full bg-[#0a0a0a] border border-white/10 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-terminal-green/50"
          >
            <option value="">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-3">
          <button
            type="submit"
            disabled={disabled || isCreating}
            className="w-full px-4 py-2 rounded-lg bg-white text-black hover:bg-white/90 font-mono font-bold text-xs flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            {isCreating ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
            Generate Token
          </button>
        </div>
      </form>

      <div className="divide-y divide-white/5 border border-white/10 rounded-lg overflow-hidden bg-[#0a0a0a]">
        {tokens.length === 0 ? (
          <div className="p-6 text-center text-xs font-mono text-white/40">
            No API tokens issued yet.
          </div>
        ) : (
          tokens.map((token) => (
            <div key={token.id} className="px-4 py-3 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono font-semibold text-white">
                    {token.name}
                  </span>
                  {token.revoked_at ? (
                    <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-[#ff5f56]/10 text-[#ff5f56]">
                      Revoked
                    </span>
                  ) : (
                    <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-terminal-green/10 text-terminal-green">
                      Active
                    </span>
                  )}
                </div>
                <div className="text-[11px] font-mono text-white/45 mt-1">
                  {token.token_prefix} • Created {new Date(token.created_at).toLocaleDateString()}
                  {token.last_used_at
                    ? ` • Last used ${new Date(token.last_used_at).toLocaleDateString()}`
                    : ""}
                </div>
              </div>

              {!token.revoked_at && (
                <button
                  type="button"
                  disabled={revokingId === token.id}
                  onClick={() => handleRevoke(token.id)}
                  className="px-2.5 py-1.5 rounded border border-[#ff5f56]/30 text-[#ff5f56] hover:bg-[#ff5f56]/10 text-xs font-mono flex items-center gap-1 disabled:opacity-50"
                >
                  {revokingId === token.id ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <Trash2 size={12} />
                  )}
                  Revoke
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
