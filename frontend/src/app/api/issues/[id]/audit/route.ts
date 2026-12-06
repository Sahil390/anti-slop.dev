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

export async function PATCH(
  request: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuthenticatedUser();
  if (auth.errorResponse) return auth.errorResponse;
  const { supabase, user } = auth;

  const { id } = await ctx.params;
  if (!isUuid(id)) {
    return NextResponse.json({ error: "Invalid issue ID" }, { status: 400 });
  }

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
  const auditStatus = record.audit_status;
  const hasNoteField = Object.prototype.hasOwnProperty.call(record, "audit_note");
  const auditNote =
    hasNoteField && typeof record.audit_note === "string"
      ? record.audit_note.trim().slice(0, MAX_AUDIT_NOTE_LENGTH) || null
      : null;

  if (typeof auditStatus !== "string" || !VALID_AUDIT_STATUSES.has(auditStatus as AuditStatus)) {
    return NextResponse.json({ error: "Invalid audit_status" }, { status: 400 });
  }

  const { data: existing, error: fetchError } = await supabase
    .from("scan_issues")
    .select("*")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (fetchError) {
    return NextResponse.json({ error: "Failed to load issue" }, { status: 500 });
  }
  if (!existing) {
    return NextResponse.json({ error: "Issue not found" }, { status: 404 });
  }

  const nextNote = hasNoteField ? auditNote : existing.audit_note;
  if (existing.audit_status === auditStatus && existing.audit_note === nextNote) {
    return NextResponse.json({ issue: existing });
  }

  const now = new Date().toISOString();
  const updatePayload: Record<string, unknown> = {
    audit_status: auditStatus,
    audited_by: user.id,
    audited_at: now,
  };
  if (hasNoteField) {
    updatePayload.audit_note = auditNote;
  }

  const { data: updated, error: updateError } = await supabase
    .from("scan_issues")
    .update(updatePayload)
    .eq("id", id)
    .eq("user_id", user.id)
    .select("*")
    .single();

  if (updateError || !updated) {
    return NextResponse.json(
      { error: "Failed to update issue audit status" },
      { status: 500 }
    );
  }

  const { error: eventError } = await supabase.from("audit_events").insert({
    issue_id: id,
    scan_run_id: existing.scan_run_id,
    user_id: user.id,
    from_status: existing.audit_status,
    to_status: auditStatus,
    note: nextNote,
  });

  if (eventError) {
    await supabase
      .from("scan_issues")
      .update({
        audit_status: existing.audit_status,
        audit_note: existing.audit_note,
        audited_by: existing.audited_by,
        audited_at: existing.audited_at,
      })
      .eq("id", id)
      .eq("user_id", user.id);

    return NextResponse.json({ error: "Failed to record audit event" }, { status: 500 });
  }

  return NextResponse.json({ issue: updated });
}
