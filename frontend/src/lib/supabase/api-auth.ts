import { headers } from "next/headers";
import { NextResponse } from "next/server";
import {
  createServerSupabaseClient,
  createUserTokenSupabaseClient,
} from "./server";

export async function requireAuthenticatedUser() {
  const reqHeaders = await headers();
  const authHeader = reqHeaders.get("authorization");

  if (authHeader?.startsWith("Bearer ")) {
    const bearer = authHeader.slice("Bearer ".length).trim();
    if (bearer && !bearer.startsWith("as_live_")) {
      const tokenClient = createUserTokenSupabaseClient(bearer);
      if (!tokenClient) {
        return {
          errorResponse: NextResponse.json(
            { error: "Supabase is not configured." },
            { status: 503 }
          ),
        };
      }
      const {
        data: { user },
        error,
      } = await tokenClient.auth.getUser(bearer);
      if (error || !user) {
        return {
          errorResponse: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
        };
      }
      return { supabase: tokenClient, user };
    }
  }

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
