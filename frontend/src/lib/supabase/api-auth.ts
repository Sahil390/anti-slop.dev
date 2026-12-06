import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "./server";

export async function requireAuthenticatedUser() {
  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return {
      errorResponse: NextResponse.json(
        {
          error:
            "Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local.",
        },
        { status: 503 }
      ),
    };
  }

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return {
      errorResponse: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }

  return { supabase, user };
}
