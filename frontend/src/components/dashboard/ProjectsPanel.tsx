"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { FolderGit2, Plus, Loader2, AlertCircle, ArrowUpRight } from "lucide-react";
import type { ProjectRecord, ScanIssueRecord, ScanRunRecord } from "@/lib/supabase/types";
import { safeParseJson } from "@/lib/supabase/validation";

interface ProjectsPanelProps {
  initialProjects: ProjectRecord[];
  scans: ScanRunRecord[];
  issues: ScanIssueRecord[];
  disabled?: boolean;
}

export default function ProjectsPanel({
  initialProjects,
  scans,
  issues,
  disabled = false,
}: ProjectsPanelProps) {
  const router = useRouter();
  const [createdProjects, setCreatedProjects] = useState<ProjectRecord[]>([]);
  const [name, setName] = useState("");
  const [repoSlug, setRepoSlug] = useState("");
  const [defaultBranch, setDefaultBranch] = useState("main");
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const projects = useMemo(() => {
    const serverIds = new Set(initialProjects.map((p) => p.id));
    return [...createdProjects.filter((p) => !serverIds.has(p.id)), ...initialProjects];
  }, [initialProjects, createdProjects]);

  const handleCreate = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setIsCreating(true);
    setError(null);

    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          repo_slug: repoSlug || null,
          default_branch: defaultBranch || "main",
        }),
      });
      const data = await safeParseJson<{ error?: string; project?: ProjectRecord }>(res);
      if (!res.ok || !data?.project) {
        setError(data?.error ?? `Failed to create project (HTTP ${res.status}).`);
        return;
      }

      setCreatedProjects((prev) => [data.project!, ...prev]);
      setName("");
      setRepoSlug("");
      router.refresh();
    } catch {
      setError("Network error while creating project.");
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleCreate}
        className="bg-[#0f0f13] border border-white/10 rounded-xl p-6 space-y-4"
      >
        <div className="text-sm font-mono font-bold text-white flex items-center gap-2">
          <FolderGit2 size={16} className="text-terminal-green" />
          Register Audited Repository
        </div>

        {error && (
          <div className="p-3 rounded-lg border border-[#ff5f56]/40 bg-[#ff5f56]/10 text-xs font-mono text-[#ff5f56] flex items-center gap-2">
            <AlertCircle size={14} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-4">
            <label className="text-[10px] font-mono uppercase tracking-widest text-white/40 block mb-1.5">
              Project Name
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="frontend-core"
              className="w-full bg-[#0a0a0a] border border-white/10 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-terminal-green/50"
            />
          </div>

          <div className="md:col-span-4">
            <label className="text-[10px] font-mono uppercase tracking-widest text-white/40 block mb-1.5">
              Repo Slug (Optional)
            </label>
            <input
              type="text"
              value={repoSlug}
              onChange={(e) => setRepoSlug(e.target.value)}
              placeholder="org/frontend-core"
              className="w-full bg-[#0a0a0a] border border-white/10 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-terminal-green/50"
            />
          </div>

          <div className="md:col-span-2">
            <label className="text-[10px] font-mono uppercase tracking-widest text-white/40 block mb-1.5">
              Branch
            </label>
            <input
              type="text"
              value={defaultBranch}
              onChange={(e) => setDefaultBranch(e.target.value)}
              className="w-full bg-[#0a0a0a] border border-white/10 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-terminal-green/50"
            />
          </div>

          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={disabled || isCreating}
              className="w-full px-4 py-2 rounded-lg bg-terminal-green text-black font-mono font-bold text-xs hover:bg-terminal-green/90 flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              {isCreating ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
              Create
            </button>
          </div>
        </div>
      </form>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {projects.length === 0 ? (
          <div className="col-span-full bg-[#0f0f13] border border-white/10 rounded-xl p-10 text-center text-xs font-mono text-white/45">
            No projects registered yet. Projects are also auto-created on first CLI or VS Code sync.
          </div>
        ) : (
          projects.map((project) => {
            const projectScans = scans.filter((s) => s.project_id === project.id);
            const projectIssues = issues.filter((i) => i.project_id === project.id);
            const openIssues = projectIssues.filter((i) => i.audit_status === "open").length;
            const fixedIssues = projectIssues.filter((i) => i.audit_status === "fixed").length;

            return (
              <div
                key={project.id}
                className="bg-[#0f0f13] border border-white/10 rounded-xl p-5 flex flex-col justify-between gap-4 hover:border-white/25 transition-colors"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-mono font-bold text-white">{project.name}</h3>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-white/5 border border-white/10 text-white/60">
                      {project.default_branch}
                    </span>
                  </div>
                  {project.repo_slug && (
                    <p className="text-xs font-mono text-white/40 mt-1">{project.repo_slug}</p>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2 text-center bg-[#0a0a0a] border border-white/5 rounded-lg p-3 font-mono">
                  <div>
                    <div className="text-sm font-bold text-white">{projectScans.length}</div>
                    <div className="text-[10px] text-white/40 uppercase">Scans</div>
                  </div>
                  <div>
                    <div className="text-sm font-bold text-[#ffbd2e]">{openIssues}</div>
                    <div className="text-[10px] text-white/40 uppercase">Open</div>
                  </div>
                  <div>
                    <div className="text-sm font-bold text-terminal-green">{fixedIssues}</div>
                    <div className="text-[10px] text-white/40 uppercase">Fixed</div>
                  </div>
                </div>

                <Link
                  href="/dashboard/audit"
                  className="text-xs font-mono text-terminal-green hover:underline flex items-center gap-1"
                >
                  Open Audit Queue <ArrowUpRight size={13} />
                </Link>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
