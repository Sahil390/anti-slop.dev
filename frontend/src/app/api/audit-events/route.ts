import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/supabase/api-auth";

export async function GET() {
  const auth = await requireAuthenticatedUser();
  if (auth.errorResponse) return auth.errorResponse;
  const { supabase, user } = auth;

  const { data, error } = await supabase
    .from("audit_events")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(200);

  if (error) {
    return NextResponse.json({ error: "Failed to load audit events" }, { status: 500 });
  }

  return NextResponse.json({ events: data ?? [] });
}
