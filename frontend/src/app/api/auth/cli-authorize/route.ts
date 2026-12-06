import { NextResponse, type NextRequest } from "next/server";
import { requireAuthenticatedUser } from "@/lib/supabase/api-auth";
import { generateApiToken } from "@/lib/supabase/tokens";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function validateLoopbackRedirectUri(rawUri: unknown): URL | null {
  if (typeof rawUri !== "string" || !rawUri.trim()) return null;
  try {
    const parsed = new URL(rawUri.trim());
    if (parsed.protocol !== "http:") return null;
    if (!LOOPBACK_HOSTS.has(parsed.hostname)) return null;
    if (!parsed.port) return null;
    if (parsed.username || parsed.password) return null;
    return parsed;
  } catch {
    return null;
  }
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
  const redirectUrl = validateLoopbackRedirectUri(record.redirectUri);
  if (!redirectUrl) {
    return NextResponse.json(
      { error: "Invalid loopback redirectUri (must be http://127.0.0.1:<port>/... or http://localhost:<port>/...)" },
      { status: 400 }
    );
  }

  const state = typeof record.state === "string" ? record.state.trim() : "";
  if (!state || state.length > 128) {
    return NextResponse.json({ error: "Missing or invalid state parameter" }, { status: 400 });
  }

  const clientType = record.client === "vscode" ? "vscode" : "cli";
  const label =
    clientType === "vscode"
      ? "VS Code Extension (Supabase Auth)"
      : "AntiSlop CLI (Supabase Auth)";

  const { rawToken, tokenPrefix, tokenHash } = generateApiToken();

  const { data, error } = await supabase
    .from("api_tokens")
    .insert({
      user_id: user.id,
      project_id: null,
      name: label,
      token_prefix: tokenPrefix,
      token_hash: tokenHash,
    })
    .select("id")
    .single();

  if (error || !data) {
    return NextResponse.json(
      { error: "Failed to provision sync token for client" },
      { status: 500 }
    );
  }

  const fullName =
    typeof user.user_metadata?.full_name === "string"
      ? user.user_metadata.full_name.trim()
      : "";

  redirectUrl.searchParams.set("token", rawToken);
  redirectUrl.searchParams.set("token_id", data.id);
  redirectUrl.searchParams.set("state", state);
  redirectUrl.searchParams.set("user_id", user.id);
  if (user.email) redirectUrl.searchParams.set("email", user.email);
  if (fullName) redirectUrl.searchParams.set("full_name", fullName);

  return NextResponse.json({
    redirectUrl: redirectUrl.toString(),
  });
}
