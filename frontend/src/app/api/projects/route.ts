import { NextResponse, type NextRequest } from "next/server";
import { requireAuthenticatedUser } from "@/lib/supabase/api-auth";

export async function GET() {
  const auth = await requireAuthenticatedUser();
  if (auth.errorResponse) return auth.errorResponse;
  const { supabase, user } = auth;

  const { data, error } = await supabase
    .from("projects")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: "Failed to load projects" }, { status: 500 });
  }

  return NextResponse.json({ projects: data ?? [] });
}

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
  const name = typeof record.name === "string" ? record.name.trim() : "";
  if (!name) {
    return NextResponse.json({ error: "Project name is required" }, { status: 400 });
  }

  const repoSlug =
    typeof record.repo_slug === "string" && record.repo_slug.trim()
      ? record.repo_slug.trim().slice(0, 160)
      : null;
  const defaultBranch =
    typeof record.default_branch === "string" && record.default_branch.trim()
      ? record.default_branch.trim().slice(0, 120)
      : "main";

  const { data, error } = await supabase
    .from("projects")
    .insert({
      user_id: user.id,
      name: name.slice(0, 120),
      repo_slug: repoSlug,
      default_branch: defaultBranch,
    })
    .select("*")
    .single();

  if (error?.code === "23505") {
    return NextResponse.json(
      { error: "A project with this name already exists." },
      { status: 409 }
    );
  }

  if (error || !data) {
    return NextResponse.json({ error: "Failed to create project" }, { status: 500 });
  }

  return NextResponse.json({ project: data }, { status: 201 });
}
