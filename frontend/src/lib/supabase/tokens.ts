import crypto from "node:crypto";
import { createAdminSupabaseClient } from "./server";

export function hashApiToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken.trim()).digest("hex");
}

export function generateApiToken(): {
  rawToken: string;
  tokenPrefix: string;
  tokenHash: string;
} {
  const randomSecret = crypto.randomBytes(24).toString("hex");
  const rawToken = `as_live_${randomSecret}`;
  const tokenPrefix = `${rawToken.slice(0, 16)}...`;
  const tokenHash = hashApiToken(rawToken);
  return { rawToken, tokenPrefix, tokenHash };
}

export type BearerAuthResult =
  | {
      status: "authenticated";
      userId: string;
      tokenId: string;
      projectId: string | null;
    }
  | { status: "misconfigured" }
  | { status: "unauthorized" };

export async function authenticateBearerToken(
  authHeader: string | null
): Promise<BearerAuthResult> {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return { status: "unauthorized" };
  }

  const rawToken = authHeader.slice("Bearer ".length).trim();
  if (!rawToken.startsWith("as_live_") || rawToken.length < 24) {
    return { status: "unauthorized" };
  }

  const admin = createAdminSupabaseClient();
  if (!admin) {
    return { status: "misconfigured" };
  }

  const tokenHash = hashApiToken(rawToken);
  const { data, error } = await admin
    .from("api_tokens")
    .select("id, user_id, project_id")
    .eq("token_hash", tokenHash)
    .is("revoked_at", null)
    .maybeSingle();

  if (error || !data) {
    return { status: "unauthorized" };
  }

  await admin
    .from("api_tokens")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", data.id);

  return {
    status: "authenticated",
    userId: data.user_id,
    tokenId: data.id,
    projectId: data.project_id,
  };
}
