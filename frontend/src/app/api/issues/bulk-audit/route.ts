import { NextResponse, type NextRequest } from "next/server";
import { requireAuthenticatedUser } from "@/lib/supabase/api-auth";
import { isUuid } from "@/lib/supabase/validation";
import type { AuditStatus } from "@/lib/supabase/types";

const VALID_AUDIT_STATUSES = new Set<AuditStatus>([
  "open",
  "acknowledged",
  "fixed",
  "false_positive",
  "ignored",
]);

const MAX_AUDIT_NOTE_LENGTH = 2000;

export async function POST(request: NextRequest) {
  const auth = await requireAuthenticatedUser();
  if (auth.errorResponse) return auth.errorResponse;
  const { supabase, user } = auth;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Payload must be a JSON object" }, { status: 400 });
  }

  const record = body as Record<string, unknown>;
  const rawIds = Array.isArray(record.issueIds) ? record.issueIds : [];
  if (rawIds.length === 0 || rawIds.length > 200) {
    return NextResponse.json(
      { error: "Provide between 1 and 200 issueIds" },
      { status: 400 }
    );
  }

  const issueIds = rawIds.filter((v): v is string => isUuid(v));
  if (issueIds.length !== rawIds.length) {
    return NextResponse.json({ error: "All issueIds must be valid UUIDs" }, { status: 400 });
  }

  const auditStatus = record.audit_status;
  const hasNoteField = Object.prototype.hasOwnProperty.call(record, "audit_note");
  const auditNote =
    hasNoteField && typeof record.audit_note === "string"
      ? record.audit_note.trim().slice(0, MAX_AUDIT_NOTE_LENGTH) || null
      : null;

  if (typeof auditStatus !== "string" || !VALID_AUDIT_STATUSES.has(auditStatus as AuditStatus)) {
    return NextResponse.json({ error: "Invalid audit_status" }, { status: 400 });
  }

  const { data: existingIssues, error: fetchError } = await supabase
    .from("scan_issues")
    .select("id, scan_run_id, audit_status, audit_note, audited_by, audited_at")
    .in("id", issueIds)
    .eq("user_id", user.id);

  if (fetchError) {
    return NextResponse.json({ error: "Failed to load issues" }, { status: 500 });
  }

  if (!existingIssues || existingIssues.length === 0) {
    return NextResponse.json({ error: "No matching issues found" }, { status: 404 });
  }

  const changedIssues = existingIssues.filter(
    (issue) =>
      issue.audit_status !== auditStatus ||
      (hasNoteField && issue.audit_note !== auditNote)
  );

  if (changedIssues.length === 0) {
    return NextResponse.json({
      updatedCount: 0,
      updatedIds: [],
      audit_status: auditStatus,
    });
  }

  const now = new Date().toISOString();
  const changedIds = changedIssues.map((i) => i.id);
  const updatePayload: Record<string, unknown> = {
    audit_status: auditStatus,
    audited_by: user.id,
    audited_at: now,
  };
  if (hasNoteField) {
    updatePayload.audit_note = auditNote;
  }

  const { error: updateError } = await supabase
    .from("scan_issues")
    .update(updatePayload)
    .in("id", changedIds)
    .eq("user_id", user.id);

  if (updateError) {
    return NextResponse.json({ error: "Failed to update issues" }, { status: 500 });
  }

  const events = changedIssues.map((issue) => ({
    issue_id: issue.id,
    scan_run_id: issue.scan_run_id,
    user_id: user.id,
    from_status: issue.audit_status,
    to_status: auditStatus,
    note: hasNoteField ? auditNote : issue.audit_note,
  }));

  const { error: eventError } = await supabase.from("audit_events").insert(events);
  if (eventError) {
    await Promise.all(
      changedIssues.map((issue) =>
        supabase
          .from("scan_issues")
          .update({
            audit_status: issue.audit_status,
            audit_note: issue.audit_note,
            audited_by: issue.audited_by,
            audited_at: issue.audited_at,
          })
          .eq("id", issue.id)
          .eq("user_id", user.id)
      )
    );
    return NextResponse.json({ error: "Failed to record audit events" }, { status: 500 });
  }

  return NextResponse.json({
    updatedCount: changedIds.length,
    updatedIds: changedIds,
    audit_status: auditStatus,
    audit_note: hasNoteField ? auditNote : undefined,
  });
}
