import { NextResponse, type NextRequest } from "next/server";
import { requireAuthenticatedUser } from "@/lib/supabase/api-auth";
import { generateApiToken } from "@/lib/supabase/tokens";
import { isUuid } from "@/lib/supabase/validation";

export async function GET() {
  const auth = await requireAuthenticatedUser();
  if (auth.errorResponse) return auth.errorResponse;
  const { supabase, user } = auth;

  const { data, error } = await supabase
    .from("api_tokens")
    .select("id, name, token_prefix, project_id, last_used_at, revoked_at, created_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: "Failed to load API tokens" }, { status: 500 });
  }

  return NextResponse.json({ tokens: data ?? [] });
}

export async function POST(request: NextRequest) {
  const auth = await requireAuthenticatedUser();
  if (auth.errorResponse) return auth.errorResponse;
  const { supabase, user } = auth;

  let body: unknown = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const record =
    body && typeof body === "object" && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {};

  const name =
    typeof record.name === "string" && record.name.trim()
      ? record.name.trim().slice(0, 80)
      : "CLI & VS Code Sync Token";

  let projectId: string | null = null;
  if (typeof record.project_id === "string" && record.project_id.trim()) {
    const trimmedProjectId = record.project_id.trim();
    if (!isUuid(trimmedProjectId)) {
      return NextResponse.json({ error: "Invalid project_id UUID" }, { status: 400 });
    }

    const { data: ownedProject, error: projectErr } = await supabase
      .from("projects")
      .select("id")
      .eq("id", trimmedProjectId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (projectErr) {
      return NextResponse.json({ error: "Failed to verify project" }, { status: 500 });
    }
    if (!ownedProject) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }
    projectId = ownedProject.id;
  }

  const { rawToken, tokenPrefix, tokenHash } = generateApiToken();

  const { data, error } = await supabase
    .from("api_tokens")
    .insert({
      user_id: user.id,
      project_id: projectId,
      name,
      token_prefix: tokenPrefix,
      token_hash: tokenHash,
    })
    .select("id, name, token_prefix, project_id, last_used_at, revoked_at, created_at")
    .single();

  if (error || !data) {
    return NextResponse.json({ error: "Failed to create API token" }, { status: 500 });
  }

  return NextResponse.json({ token: data, rawToken }, { status: 201 });
}
