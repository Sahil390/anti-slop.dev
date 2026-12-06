"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Upload, CheckCircle2, AlertCircle, Loader2, FileCode2 } from "lucide-react";
import type { ProjectRecord, ScanSource } from "@/lib/supabase/types";
import { safeParseJson } from "@/lib/supabase/validation";

interface ScanIngestPanelProps {
  projects: ProjectRecord[];
  disabled?: boolean;
}

const SAMPLE_CLI_REPORT = `# AntiSlop Analysis Report

> Scanned **14** files in **128ms**
> Found **2** issues

<slop-issue id="ARTIFACT-001" file="src/components/UserCard.tsx" line="10" severity="warning">
  <description>console.log() left in code</description>
  <suggested-action>Remove console.log() before shipping.</suggested-action>
</slop-issue>

<slop-issue id="LOGIC-002" file="src/lib/auth.ts" line="27" severity="error">
  <description>Empty catch block silently swallows errors</description>
  <suggested-action>Handle or log the caught exception explicitly.</suggested-action>
</slop-issue>`;

export default function ScanIngestPanel({ projects, disabled = false }: ScanIngestPanelProps) {
  const router = useRouter();
  const [source, setSource] = useState<"auto" | ScanSource>("auto");
  const [customProjectName, setCustomProjectName] = useState<string | null>(null);
  const projectName = customProjectName ?? projects[0]?.name ?? "anti-slop-workspace";
  const [branch, setBranch] = useState("main");
  const [commitSha, setCommitSha] = useState("");
  const [rawContent, setRawContent] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;

    setErrorMessage(null);
    try {
      const text = await file.text();
      setRawContent(text);
    } catch {
      setErrorMessage("Failed to read selected file.");
    } finally {
      input.value = "";
    }
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const trimmed = rawContent.trim();
    if (!trimmed) {
      setErrorMessage("Paste an antislop-report.md, CLI JSON, or VS Code analysis JSON payload.");
      return;
    }

    let requestBody: Record<string, unknown>;
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          setErrorMessage("JSON payload must be an object containing issues[] or results[].");
          return;
        }
        const record = parsed as Record<string, unknown>;
        requestBody = {
          ...record,
          source: source !== "auto" ? source : record.source,
          projectName: (record.projectName as string | undefined) ?? projectName,
          branch: (record.branch as string | undefined) ?? branch,
          commitSha: (record.commitSha as string | undefined) ?? (commitSha || undefined),
        };
      } catch {
        setErrorMessage("Invalid JSON format in scan payload.");
        return;
      }
    } else {
      requestBody = {
        source: source === "auto" ? "cli" : source,
        projectName,
        branch,
        commitSha: commitSha || undefined,
        reportMarkdown: trimmed,
      };
    }

    setIsSubmitting(true);
    try {
      const response = await fetch("/api/scans/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestBody),
      });

      const data = await safeParseJson<{
        error?: string;
        scanRunId?: string;
        issueCount?: number;
      }>(response);

      if (!response.ok) {
        setErrorMessage(data?.error ?? `Failed to ingest scan report (HTTP ${response.status}).`);
        return;
      }

      setSuccessMessage(
        `Ingested scan ${data?.scanRunId?.slice(0, 8) ?? ""} with ${data?.issueCount ?? 0} issue(s) queued for audit.`
      );
      setRawContent("");
      router.refresh();
    } catch {
      setErrorMessage("Network error while uploading scan report.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="bg-[#0f0f13] border border-white/10 rounded-xl p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div>
          <h2 className="text-base font-mono font-bold text-white flex items-center gap-2">
            <FileCode2 size={16} className="text-terminal-green" />
            Import CLI / VS Code Scan Report
          </h2>
          <p className="text-xs font-mono text-white/50 mt-1">
            Upload <code className="text-white/80">antislop-report.md</code> or JSON output directly into your audit queue.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setRawContent(SAMPLE_CLI_REPORT)}
          className="text-xs font-mono px-3 py-1.5 rounded-lg border border-white/10 bg-[#141418] text-white/70 hover:text-terminal-green hover:border-terminal-green/40 transition-colors self-start"
        >
          Load Sample Report
        </button>
      </div>

      {errorMessage && (
        <div className="p-3 rounded-lg border border-[#ff5f56]/40 bg-[#ff5f56]/10 text-xs font-mono text-[#ff5f56] flex items-center gap-2">
          <AlertCircle size={14} className="shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {successMessage && (
        <div className="p-3 rounded-lg border border-terminal-green/40 bg-terminal-green/10 text-xs font-mono text-terminal-green flex items-center gap-2">
          <CheckCircle2 size={14} className="shrink-0" />
          <span>{successMessage}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <div>
            <label className="text-[10px] font-mono uppercase tracking-widest text-white/40 block mb-1.5">
              Source
            </label>
            <select
              value={source}
              onChange={(e) => setSource(e.target.value as "auto" | ScanSource)}
              className="w-full bg-[#0a0a0a] border border-white/10 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-terminal-green/50"
            >
              <option value="auto">Auto-detect</option>
              <option value="cli">CLI Scanner</option>
              <option value="vscode">VS Code Extension</option>
              <option value="manual">Manual Import</option>
            </select>
          </div>

          <div>
            <label className="text-[10px] font-mono uppercase tracking-widest text-white/40 block mb-1.5">
              Project
            </label>
            <input
              type="text"
              required
              value={projectName}
              onChange={(e) => setCustomProjectName(e.target.value)}
              placeholder="my-app"
              className="w-full bg-[#0a0a0a] border border-white/10 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-terminal-green/50"
            />
          </div>

          <div>
            <label className="text-[10px] font-mono uppercase tracking-widest text-white/40 block mb-1.5">
              Branch
            </label>
            <input
              type="text"
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              placeholder="main"
              className="w-full bg-[#0a0a0a] border border-white/10 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-terminal-green/50"
            />
          </div>

          <div>
            <label className="text-[10px] font-mono uppercase tracking-widest text-white/40 block mb-1.5">
              Commit SHA
            </label>
            <input
              type="text"
              value={commitSha}
              onChange={(e) => setCommitSha(e.target.value)}
              placeholder="optional (e.g. a1b2c3d)"
              className="w-full bg-[#0a0a0a] border border-white/10 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-terminal-green/50"
            />
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-[10px] font-mono uppercase tracking-widest text-white/40">
              antislop-report.md or Scan JSON
            </label>
            <label className="text-xs font-mono text-terminal-green hover:underline cursor-pointer">
              Choose File (.md / .json)
              <input
                type="file"
                accept=".md,.markdown,.json,.txt"
                onChange={handleFileChange}
                className="sr-only"
              />
            </label>
          </div>
          <textarea
            rows={6}
            value={rawContent}
            onChange={(e) => setRawContent(e.target.value)}
            placeholder="Paste antislop-report.md XML output or JSON scan results..."
            className="w-full bg-[#0a0a0a] border border-white/10 rounded-lg p-3 text-xs font-mono text-white/90 placeholder:text-white/25 focus:outline-none focus:border-terminal-green/50"
          />
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={disabled || isSubmitting}
            className="px-4 py-2.5 rounded-lg bg-terminal-green text-black hover:bg-terminal-green/90 font-mono font-bold text-xs flex items-center gap-2 transition-colors disabled:opacity-50"
          >
            {isSubmitting ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
            Ingest into Audit Queue
          </button>
        </div>
      </form>
    </div>
  );
}
