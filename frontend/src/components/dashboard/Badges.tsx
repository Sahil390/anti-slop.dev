import {
  AUDIT_STATUS_LABELS,
  SOURCE_LABELS,
  type AuditStatus,
  type IssueSeverity,
  type ScanRunStatus,
  type ScanSource,
} from "@/lib/supabase/types";

export function SourceBadge({ source }: { source: ScanSource }) {
  const styles: Record<ScanSource, string> = {
    cli: "bg-terminal-green/10 text-terminal-green border-terminal-green/30",
    vscode: "bg-blue-500/10 text-blue-400 border-blue-500/30",
    manual: "bg-white/10 text-white/80 border-white/20",
  };

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono uppercase tracking-wider border ${styles[source] ?? styles.manual}`}
    >
      {SOURCE_LABELS[source] ?? source}
    </span>
  );
}

export function SeverityBadge({ severity }: { severity: IssueSeverity }) {
  const isError = severity === "critical" || severity === "error" || severity === "high";
  const isWarn = severity === "warning" || severity === "medium";

  const cls = isError
    ? "bg-[#ff5f56]/10 text-[#ff5f56] border-[#ff5f56]/30"
    : isWarn
      ? "bg-[#ffbd2e]/10 text-[#ffbd2e] border-[#ffbd2e]/30"
      : "bg-white/5 text-white/70 border-white/15";

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono uppercase tracking-wider border ${cls}`}
    >
      {severity}
    </span>
  );
}

export function AuditStatusBadge({ status }: { status: AuditStatus }) {
  const styles: Record<AuditStatus, string> = {
    open: "bg-[#ffbd2e]/10 text-[#ffbd2e] border-[#ffbd2e]/30",
    acknowledged: "bg-blue-500/10 text-blue-400 border-blue-500/30",
    fixed: "bg-terminal-green/10 text-terminal-green border-terminal-green/30",
    false_positive: "bg-white/10 text-white/70 border-white/20",
    ignored: "bg-white/5 text-white/40 border-white/10",
  };

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono uppercase tracking-wider border ${styles[status]}`}
    >
      {AUDIT_STATUS_LABELS[status]}
    </span>
  );
}

export function RunStatusBadge({ status }: { status: ScanRunStatus }) {
  const styles: Record<ScanRunStatus, string> = {
    passed: "bg-[#27c93f]/10 text-[#27c93f] border-[#27c93f]/30",
    warning: "bg-[#ffbd2e]/10 text-[#ffbd2e] border-[#ffbd2e]/30",
    failed: "bg-[#ff5f56]/10 text-[#ff5f56] border-[#ff5f56]/30",
  };

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono uppercase tracking-wider border ${styles[status]}`}
    >
      {status}
    </span>
  );
}
