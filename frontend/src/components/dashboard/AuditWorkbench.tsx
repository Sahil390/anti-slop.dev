"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Eye,
  Flag,
  Ban,
  RotateCcw,
  Search,
  Loader2,
  AlertCircle,
  FileCode,
} from "lucide-react";
import {
  AUDIT_STATUS_LABELS,
  type AuditStatus,
  type ProjectRecord,
  type ScanIssueRecord,
  type ScanSource,
} from "@/lib/supabase/types";
import { safeParseJson } from "@/lib/supabase/validation";
import { AuditStatusBadge, SeverityBadge, SourceBadge } from "./Badges";

interface AuditWorkbenchProps {
  initialIssues: ScanIssueRecord[];
  projects?: ProjectRecord[];
  showProjectFilter?: boolean;
}

export default function AuditWorkbench({
  initialIssues,
  projects = [],
  showProjectFilter = true,
}: AuditWorkbenchProps) {
  const router = useRouter();
  const [optimisticPatches, setOptimisticPatches] = useState<
    Record<string, Partial<ScanIssueRecord>>
  >({});
  const [selectedId, setSelectedId] = useState<string | null>(initialIssues[0]?.id ?? null);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());

  const [sourceFilter, setSourceFilter] = useState<"all" | ScanSource>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | AuditStatus>("all");
  const [severityFilter, setSeverityFilter] = useState<"all" | "error" | "warning" | "info">("all");
  const [projectFilter, setProjectFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");

  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [isUpdating, setIsUpdating] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);

  const issues = useMemo(
    () =>
      initialIssues.map((item) =>
        optimisticPatches[item.id] ? { ...item, ...optimisticPatches[item.id] } : item
      ),
    [initialIssues, optimisticPatches]
  );

  const filteredIssues = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return issues.filter((issue) => {
      if (sourceFilter !== "all" && issue.source !== sourceFilter) return false;
      if (statusFilter !== "all" && issue.audit_status !== statusFilter) return false;
      if (projectFilter !== "all" && issue.project_id !== projectFilter) return false;

      if (severityFilter !== "all") {
        const isErr =
          issue.severity === "critical" ||
          issue.severity === "error" ||
          issue.severity === "high";
        const isWarn = issue.severity === "warning" || issue.severity === "medium";
        if (severityFilter === "error" && !isErr) return false;
        if (severityFilter === "warning" && !isWarn) return false;
        if (severityFilter === "info" && (isErr || isWarn)) return false;
      }

      if (q) {
        const hay = `${issue.file_path} ${issue.rule_id} ${issue.message} ${issue.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [issues, sourceFilter, statusFilter, severityFilter, projectFilter, searchQuery]);

  const activeIssue =
    filteredIssues.find((i) => i.id === selectedId) ?? filteredIssues[0] ?? null;

  const currentAuditNote = activeIssue ? (notesById[activeIssue.id] ?? "") : "";

  const toggleChecked = (id: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAllVisible = () => {
    if (filteredIssues.length === 0) return;
    const allSelected = filteredIssues.every((i) => checkedIds.has(i.id));
    if (allSelected) {
      setCheckedIds(new Set());
    } else {
      setCheckedIds(new Set(filteredIssues.map((i) => i.id)));
    }
  };

  const applySingleAudit = async (issueId: string, nextStatus: AuditStatus) => {
    setIsUpdating(true);
    setFeedbackError(null);
    try {
      const payload: Record<string, unknown> = { audit_status: nextStatus };
      const trimmedNote = (notesById[issueId] ?? "").trim();
      if (trimmedNote) {
        payload.audit_note = trimmedNote;
      }

      const res = await fetch(`/api/issues/${issueId}/audit`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await safeParseJson<{ error?: string; issue?: ScanIssueRecord }>(res);
      if (!res.ok || !data?.issue) {
        setFeedbackError(data?.error ?? `Failed to update issue (HTTP ${res.status}).`);
        return;
      }

      setOptimisticPatches((prev) => ({
        ...prev,
        [issueId]: {
          audit_status: data.issue!.audit_status,
          audit_note: data.issue!.audit_note,
          audited_at: data.issue!.audited_at,
        },
      }));
      setNotesById((prev) => {
        const next = { ...prev };
        delete next[issueId];
        return next;
      });
      router.refresh();
    } catch {
      setFeedbackError("Network error while saving audit decision.");
    } finally {
      setIsUpdating(false);
    }
  };

  const applyBulkAudit = async (nextStatus: AuditStatus) => {
    const ids = Array.from(checkedIds);
    if (ids.length === 0) return;

    setIsUpdating(true);
    setFeedbackError(null);
    try {
      const res = await fetch("/api/issues/bulk-audit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          issueIds: ids,
          audit_status: nextStatus,
        }),
      });
      const data = await safeParseJson<{
        error?: string;
        updatedIds?: string[];
      }>(res);
      if (!res.ok) {
        setFeedbackError(data?.error ?? `Bulk audit update failed (HTTP ${res.status}).`);
        return;
      }

      const updatedIds = data?.updatedIds ?? [];
      const now = new Date().toISOString();
      if (updatedIds.length > 0) {
        setOptimisticPatches((prev) => {
          const next = { ...prev };
          for (const id of updatedIds) {
            next[id] = { audit_status: nextStatus, audited_at: now };
          }
          return next;
        });
      }
      setCheckedIds(new Set());
      router.refresh();
    } catch {
      setFeedbackError("Network error during bulk audit.");
    } finally {
      setIsUpdating(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Filter Controls */}
      <div className="bg-[#0f0f13] border border-white/10 rounded-xl p-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-3">
          <div className="relative flex-1">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/35" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by file path, rule ID, category, or message..."
              className="w-full bg-[#0a0a0a] border border-white/10 rounded-lg pl-9 pr-3 py-2 text-xs font-mono text-white placeholder:text-white/30 focus:outline-none focus:border-terminal-green/50"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Filter by source"
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value as "all" | ScanSource)}
              className="bg-[#0a0a0a] border border-white/10 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-terminal-green/50"
            >
              <option value="all">Source: All</option>
              <option value="cli">Source: CLI</option>
              <option value="vscode">Source: VS Code</option>
              <option value="manual">Source: Import</option>
            </select>

            <select
              aria-label="Filter by audit status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as "all" | AuditStatus)}
              className="bg-[#0a0a0a] border border-white/10 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-terminal-green/50"
            >
              <option value="all">Status: All</option>
              <option value="open">Status: Open</option>
              <option value="acknowledged">Status: Acknowledged</option>
              <option value="fixed">Status: Fixed</option>
              <option value="false_positive">Status: False Positive</option>
              <option value="ignored">Status: Ignored</option>
            </select>

            <select
              aria-label="Filter by severity"
              value={severityFilter}
              onChange={(e) =>
                setSeverityFilter(e.target.value as "all" | "error" | "warning" | "info")
              }
              className="bg-[#0a0a0a] border border-white/10 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-terminal-green/50"
            >
              <option value="all">Severity: All</option>
              <option value="error">Critical / Error / High</option>
              <option value="warning">Warning / Medium</option>
              <option value="info">Info / Low / Hint</option>
            </select>

            {showProjectFilter && projects.length > 0 && (
              <select
                aria-label="Filter by project"
                value={projectFilter}
                onChange={(e) => setProjectFilter(e.target.value)}
                className="bg-[#0a0a0a] border border-white/10 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-terminal-green/50"
              >
                <option value="all">Project: All</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Bulk Audit Bar */}
        {checkedIds.size > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-white/10">
            <span className="text-xs font-mono text-terminal-green">
              {checkedIds.size} finding(s) selected
            </span>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={isUpdating}
                onClick={() => applyBulkAudit("fixed")}
                className="px-3 py-1.5 rounded-lg bg-terminal-green text-black font-mono font-bold text-xs hover:bg-terminal-green/90 disabled:opacity-50"
              >
                Mark Fixed
              </button>
              <button
                type="button"
                disabled={isUpdating}
                onClick={() => applyBulkAudit("acknowledged")}
                className="px-3 py-1.5 rounded-lg border border-blue-500/40 bg-blue-500/10 text-blue-400 font-mono text-xs hover:bg-blue-500/20 disabled:opacity-50"
              >
                Acknowledge
              </button>
              <button
                type="button"
                disabled={isUpdating}
                onClick={() => applyBulkAudit("false_positive")}
                className="px-3 py-1.5 rounded-lg border border-white/15 bg-white/5 text-white/80 font-mono text-xs hover:bg-white/10 disabled:opacity-50"
              >
                False Positive
              </button>
              <button
                type="button"
                disabled={isUpdating}
                onClick={() => applyBulkAudit("ignored")}
                className="px-3 py-1.5 rounded-lg border border-white/10 bg-[#141418] text-white/50 font-mono text-xs hover:text-white disabled:opacity-50"
              >
                Ignore
              </button>
            </div>
          </div>
        )}
      </div>

      {feedbackError && (
        <div className="p-3 rounded-lg border border-[#ff5f56]/40 bg-[#ff5f56]/10 text-xs font-mono text-[#ff5f56] flex items-center gap-2">
          <AlertCircle size={14} className="shrink-0" />
          <span>{feedbackError}</span>
        </div>
      )}

      {/* Split Table + Audit Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Findings List */}
        <div className="xl:col-span-7 bg-[#0f0f13] border border-white/10 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-white/10 bg-[#111] flex items-center justify-between">
            <label className="flex items-center gap-2 text-xs font-mono text-white/70 cursor-pointer">
              <input
                type="checkbox"
                checked={
                  filteredIssues.length > 0 &&
                  filteredIssues.every((i) => checkedIds.has(i.id))
                }
                onChange={toggleAllVisible}
                className="rounded border-white/20 bg-[#0a0a0a]"
              />
              <span>
                Scanned Changes ({filteredIssues.length})
              </span>
            </label>
            <span className="text-[11px] font-mono text-white/40">
              Click a row to inspect &amp; audit
            </span>
          </div>

          {filteredIssues.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <p className="text-sm font-mono text-white/60">No matching scanned changes found.</p>
              <p className="text-xs font-mono text-white/35">
                Sync a CLI or VS Code scan or adjust your filters above.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-white/5 max-h-[640px] overflow-y-auto">
              {filteredIssues.map((issue) => {
                const isSelected = activeIssue?.id === issue.id;
                return (
                  <div
                    key={issue.id}
                    onClick={() => setSelectedId(issue.id)}
                    className={`p-4 cursor-pointer transition-colors flex items-start gap-3 ${
                      isSelected ? "bg-white/[0.05]" : "hover:bg-white/[0.02]"
                    }`}
                  >
                    <input
                      type="checkbox"
                      aria-label={`Select ${issue.rule_id} in ${issue.file_path}`}
                      checked={checkedIds.has(issue.id)}
                      onClick={(e) => e.stopPropagation()}
                      onChange={() => toggleChecked(issue.id)}
                      className="mt-1 rounded border-white/20 bg-[#0a0a0a]"
                    />
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <SourceBadge source={issue.source} />
                        <SeverityBadge severity={issue.severity} />
                        <AuditStatusBadge status={issue.audit_status} />
                        <span className="text-xs font-mono text-white/90 font-semibold truncate">
                          {issue.rule_id}
                        </span>
                      </div>
                      <p className="text-xs text-white/80 line-clamp-2">{issue.message}</p>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-white/45">
                        <span className="truncate">
                          {issue.file_path}:{issue.line_start}
                        </span>
                        {issue.projects?.name && (
                          <span className="text-white/30">[{issue.projects.name}]</span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Audit Inspector */}
        <div className="xl:col-span-5 bg-[#0f0f13] border border-white/10 rounded-xl p-6 h-fit">
          {!activeIssue ? (
            <div className="py-16 text-center text-xs font-mono text-white/40">
              Select a scanned finding to inspect details and record an audit verdict.
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-4">
                <div className="flex flex-wrap items-center gap-2">
                  <SourceBadge source={activeIssue.source} />
                  <SeverityBadge severity={activeIssue.severity} />
                  <AuditStatusBadge status={activeIssue.audit_status} />
                </div>
                <span className="text-[11px] font-mono text-white/40 uppercase">
                  {activeIssue.category}
                </span>
              </div>

              <div className="space-y-2">
                <h3 className="text-base font-mono font-bold text-white break-words">
                  {activeIssue.rule_id}
                </h3>
                <div className="flex items-center gap-2 text-xs font-mono text-terminal-green bg-[#0a0a0a] border border-white/10 rounded-lg px-3 py-2 break-all">
                  <FileCode size={14} className="shrink-0" />
                  <span>
                    {activeIssue.file_path}:{activeIssue.line_start}
                    {activeIssue.line_end && activeIssue.line_end !== activeIssue.line_start
                      ? `-${activeIssue.line_end}`
                      : ""}
                  </span>
                </div>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <div className="text-[10px] font-mono uppercase tracking-widest text-white/40 mb-1">
                    Finding Description
                  </div>
                  <p className="text-white/85 leading-relaxed">{activeIssue.message}</p>
                </div>

                {activeIssue.explanation && (
                  <div>
                    <div className="text-[10px] font-mono uppercase tracking-widest text-white/40 mb-1">
                      Why Flagged
                    </div>
                    <p className="text-white/65 leading-relaxed">{activeIssue.explanation}</p>
                  </div>
                )}

                {activeIssue.code_snippet && (
                  <div>
                    <div className="text-[10px] font-mono uppercase tracking-widest text-white/40 mb-1">
                      Offending Snippet
                    </div>
                    <pre className="bg-[#0a0a0a] border border-white/10 rounded-lg p-3 font-mono text-[11px] text-white/80 overflow-x-auto">
                      <code>{activeIssue.code_snippet}</code>
                    </pre>
                  </div>
                )}

                {activeIssue.remediation_suggestion && (
                  <div className="bg-terminal-green/5 border border-terminal-green/20 rounded-lg p-3">
                    <div className="text-[10px] font-mono uppercase tracking-widest text-terminal-green mb-1">
                      Suggested Remediation
                    </div>
                    <p className="text-white/85 leading-relaxed">
                      {activeIssue.remediation_suggestion}
                    </p>
                  </div>
                )}

                {activeIssue.audit_note && (
                  <div className="bg-[#0a0a0a] border border-white/10 rounded-lg p-3">
                    <div className="text-[10px] font-mono uppercase tracking-widest text-white/40 mb-1">
                      Last Audit Note ({AUDIT_STATUS_LABELS[activeIssue.audit_status]})
                    </div>
                    <p className="text-white/75 font-mono">{activeIssue.audit_note}</p>
                  </div>
                )}
              </div>

              <div className="space-y-2 pt-2 border-t border-white/10">
                <label
                  htmlFor="audit-note-input"
                  className="text-[10px] font-mono uppercase tracking-widest text-white/40 block"
                >
                  Audit Note (Optional)
                </label>
                <textarea
                  id="audit-note-input"
                  rows={2}
                  value={currentAuditNote}
                  onChange={(e) =>
                    setNotesById((prev) => ({
                      ...prev,
                      [activeIssue.id]: e.target.value,
                    }))
                  }
                  placeholder="Document why this change was verified, fixed, or exempted..."
                  className="w-full bg-[#0a0a0a] border border-white/10 rounded-lg p-2.5 text-xs font-mono text-white placeholder:text-white/25 focus:outline-none focus:border-terminal-green/50"
                />

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    disabled={isUpdating}
                    onClick={() => applySingleAudit(activeIssue.id, "fixed")}
                    className="px-3 py-2 rounded-lg bg-terminal-green text-black font-mono font-bold text-xs hover:bg-terminal-green/90 flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    {isUpdating ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : (
                      <CheckCircle2 size={13} />
                    )}
                    Mark Fixed
                  </button>
                  <button
                    type="button"
                    disabled={isUpdating}
                    onClick={() => applySingleAudit(activeIssue.id, "acknowledged")}
                    className="px-3 py-2 rounded-lg border border-blue-500/40 bg-blue-500/10 text-blue-400 font-mono text-xs hover:bg-blue-500/20 flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <Eye size={13} />
                    Acknowledge
                  </button>
                  <button
                    type="button"
                    disabled={isUpdating}
                    onClick={() => applySingleAudit(activeIssue.id, "false_positive")}
                    className="px-3 py-2 rounded-lg border border-white/15 bg-white/5 text-white/80 font-mono text-xs hover:bg-white/10 flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <Flag size={13} />
                    False Positive
                  </button>
                  <button
                    type="button"
                    disabled={isUpdating}
                    onClick={() => applySingleAudit(activeIssue.id, "ignored")}
                    className="px-3 py-2 rounded-lg border border-white/10 bg-[#141418] text-white/60 font-mono text-xs hover:text-white flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <Ban size={13} />
                    Ignore
                  </button>
                </div>

                {activeIssue.audit_status !== "open" && (
                  <button
                    type="button"
                    disabled={isUpdating}
                    onClick={() => applySingleAudit(activeIssue.id, "open")}
                    className="w-full mt-1 px-3 py-2 rounded-lg border border-white/10 bg-transparent text-white/50 hover:text-white font-mono text-xs flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <RotateCcw size={13} />
                    Reopen Issue
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
