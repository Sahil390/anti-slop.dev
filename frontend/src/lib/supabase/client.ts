import { createBrowserClient } from "@supabase/ssr";
import { getSupabasePublicConfig, type SupabasePublicConfig } from "./config";

export function createBrowserSupabaseClient(overrideConfig?: SupabasePublicConfig | null) {
  const config = overrideConfig ?? getSupabasePublicConfig();
  if (!config) {
    return null;
  }

  return createBrowserClient(config.url, config.anonKey);
}
