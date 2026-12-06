import Navbar from "@/components/Navbar";
import AuthForm from "@/components/auth/AuthForm";
import { getSupabasePublicConfig, getSupabasePublicStatus } from "@/lib/supabase/config";
import { sanitizeNextPath } from "@/lib/supabase/validation";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Sign Up | AntiSlop.dev",
  description: "Create an account to audit VS Code and CLI Anti-Slop scans.",
};

const ERROR_MESSAGES: Record<string, string> = {
  missing_auth_code: "Authentication callback did not receive a verification code.",
  supabase_not_configured: "Supabase URL and Publishable/Anon key are not configured.",
  auth_callback_failed: "Authentication failed or session expired. Please try again.",
};

function firstQueryValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[]; error?: string | string[] }>;
}) {
  const params = await searchParams;
  const supabaseStatus = getSupabasePublicStatus();
  const supabaseConfig = getSupabasePublicConfig();
  const nextPath = sanitizeNextPath(firstQueryValue(params.next));
  const rawError = firstQueryValue(params.error);
  const initialError = rawError ? (ERROR_MESSAGES[rawError] ?? "Authentication failed.") : null;

  return (
    <div className="relative flex min-h-screen flex-col bg-[#0a0a0a] selection:bg-terminal-green/20 selection:text-terminal-green">
      {/* Subtle Blueprint Grid Background */}
      <div className="absolute inset-0 z-0 pointer-events-none bg-blueprint-grid" />

      <div className="z-10 relative flex flex-col min-h-screen">
        <Navbar />

        <main className="flex-1 relative flex items-center justify-center pt-32 pb-24 px-6">
          <AuthForm
            mode="signup"
            isConfigured={supabaseStatus.isConfigured}
            missingVars={supabaseStatus.missingVars}
            publicConfig={supabaseConfig}
            nextPath={nextPath}
            initialError={initialError}
          />
        </main>
      </div>
    </div>
  );
}
