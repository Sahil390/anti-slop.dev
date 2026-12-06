import { redirect } from "next/navigation";
import Navbar from "@/components/Navbar";
import CliAuthorizeCard from "@/components/auth/CliAuthorizeCard";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Authorize Client | AntiSlop.dev",
  description: "Connect AntiSlop CLI or VS Code extension with your Supabase account.",
};

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function isValidLoopbackUri(rawUri: string | undefined): rawUri is string {
  if (!rawUri) return false;
  try {
    const parsed = new URL(rawUri.trim());
    return (
      parsed.protocol === "http:" &&
      LOOPBACK_HOSTS.has(parsed.hostname) &&
      Boolean(parsed.port) &&
      !parsed.username &&
      !parsed.password
    );
  } catch {
    return false;
  }
}

export default async function CliAuthPage({
  searchParams,
}: {
  searchParams: Promise<{
    redirect_uri?: string;
    state?: string;
    client?: string;
  }>;
}) {
  const params = await searchParams;
  const redirectUri = params.redirect_uri;
  const state = params.state?.trim() ?? "";
  const client = params.client === "vscode" ? "vscode" : "cli";

  const supabase = await createServerSupabaseClient();
  const userResult = supabase ? await supabase.auth.getUser() : null;
  const user = userResult?.data.user ?? null;

  if (!user) {
    const currentParams = new URLSearchParams();
    if (redirectUri) currentParams.set("redirect_uri", redirectUri);
    if (state) currentParams.set("state", state);
    currentParams.set("client", client);
    const nextPath = `/auth/cli?${currentParams.toString()}`;
    redirect(`/login?next=${encodeURIComponent(nextPath)}`);
  }

  const validRequest = isValidLoopbackUri(redirectUri) && Boolean(state) && state.length <= 128;

  return (
    <div className="relative flex min-h-screen flex-col bg-[#0a0a0a] selection:bg-terminal-green/20 selection:text-terminal-green">
      <div className="absolute inset-0 z-0 pointer-events-none bg-blueprint-grid" />
      <div className="z-10 relative flex flex-col min-h-screen">
        <Navbar />
        <main className="flex-1 flex items-center justify-center pt-28 pb-20 px-6">
          {!validRequest ? (
            <div className="max-w-md w-full bg-[#0f0f13] border border-[#ff5f56]/40 rounded-xl p-6 font-mono text-xs text-[#ff5f56]">
              Invalid client authorization request. Restart sign-in from the AntiSlop CLI or VS Code extension.
            </div>
          ) : (
            <CliAuthorizeCard
              email={user.email ?? user.id}
              client={client}
              redirectUri={redirectUri}
              state={state}
            />
          )}
        </main>
      </div>
    </div>
  );
}
