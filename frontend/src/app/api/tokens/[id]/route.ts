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
    return NextResponse.json({ error: "Invalid token ID" }, { status: 400 });
  }

  const { data, error } = await supabase
    .from("api_tokens")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", user.id)
    .is("revoked_at", null)
    .select("id, revoked_at")
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: "Failed to revoke token" }, { status: 500 });
  }
  if (!data) {
    const { data: existing } = await supabase
      .from("api_tokens")
      .select("id, revoked_at")
      .eq("id", id)
      .eq("user_id", user.id)
      .maybeSingle();
    if (!existing) {
      return NextResponse.json({ error: "Token not found" }, { status: 404 });
    }
    return NextResponse.json({ revoked: true, id: existing.id });
  }

  return NextResponse.json({ revoked: true, id: data.id });
}
