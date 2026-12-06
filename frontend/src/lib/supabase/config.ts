export interface SupabasePublicConfig {
  url: string;
  anonKey: string;
}

export interface SupabasePublicStatus {
  hasUrl: boolean;
  hasAnonKey: boolean;
  isConfigured: boolean;
  missingVars: string[];
}

export function normalizeSupabaseUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    const cleanedPath = parsed.pathname
      .replace(/\/+(rest|auth|storage|realtime|functions)\/v1\/?$/i, "")
      .replace(/\/+$/, "");
    return `${parsed.origin}${cleanedPath}`;
  } catch {
    return null;
  }
}

export function isValidHttpUrl(value: string | undefined): value is string {
  return normalizeSupabaseUrl(value) !== null;
}

function readPublicEnv(): { url: string | null; anonKey: string | null } {
  const url = normalizeSupabaseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const anonKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    null;

  return { url, anonKey };
}

export function getSupabasePublicStatus(): SupabasePublicStatus {
  const { url, anonKey } = readPublicEnv();
  const hasUrl = Boolean(url);
  const hasAnonKey = Boolean(anonKey);
  const missingVars: string[] = [];
  if (!hasUrl) missingVars.push("NEXT_PUBLIC_SUPABASE_URL");
  if (!hasAnonKey) missingVars.push("NEXT_PUBLIC_SUPABASE_ANON_KEY");

  return {
    hasUrl,
    hasAnonKey,
    isConfigured: hasUrl && hasAnonKey,
    missingVars,
  };
}

export function getSupabasePublicConfig(): SupabasePublicConfig | null {
  const { url, anonKey } = readPublicEnv();
  if (!url || !anonKey) {
    return null;
  }

  return { url, anonKey };
}

export function isSupabaseConfigured(): boolean {
  return getSupabasePublicConfig() !== null;
}
