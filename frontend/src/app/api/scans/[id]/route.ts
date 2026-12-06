import { NextResponse, type NextRequest } from "next/server";
import { requireAuthenticatedUser } from "@/lib/supabase/api-auth";
import { isUuid } from "@/lib/supabase/validation";

export async function DELETE(
  _request: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuthenticatedUser();
  if (auth.errorResponse) return auth.errorResponse;
  const { supabase, user } = auth;

  const { id } = await ctx.params;
  if (!isUuid(id)) {
    return NextResponse.json({ error: "Invalid scan ID" }, { status: 400 });
  }

  const { data, error } = await supabase
    .from("scan_runs")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id)
    .select("id")
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: "Failed to delete scan run" }, { status: 500 });
  }

  if (!data) {
    return NextResponse.json({ error: "Scan run not found" }, { status: 404 });
  }

  return NextResponse.json({ deleted: true, id: data.id });
}
