import { NextResponse } from "next/server";
import { getSupabasePublicConfig } from "@/lib/supabase/config";

export async function GET() {
  const config = getSupabasePublicConfig();
  if (!config) {
    return NextResponse.json({
      configured: false,
      supabaseUrl: null,
      supabaseAnonKey: null,
    });
  }

  return NextResponse.json({
    configured: true,
    supabaseUrl: config.url,
    supabaseAnonKey: config.anonKey,
  });
}
