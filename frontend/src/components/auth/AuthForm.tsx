"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Terminal, GitBranch, AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import type { SupabasePublicConfig } from "@/lib/supabase/config";
import { sanitizeNextPath } from "@/lib/supabase/validation";

interface AuthFormProps {
  mode: "login" | "signup";
  isConfigured: boolean;
  missingVars?: string[];
  publicConfig?: SupabasePublicConfig | null;
  nextPath?: string;
  initialError?: string | null;
}

export default function AuthForm({
  mode,
  isConfigured,
  missingVars = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"],
  publicConfig = null,
  nextPath = "/dashboard",
  initialError = null,
}: AuthFormProps) {
  const router = useRouter();
  const isSignup = mode === "signup";

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(initialError);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isOAuthLoading, setIsOAuthLoading] = useState(false);

  const safeNext = sanitizeNextPath(nextPath);
  const nextQuery = safeNext !== "/dashboard" ? `?next=${encodeURIComponent(safeNext)}` : "";
  const missingList =
    missingVars.length > 0
      ? missingVars
      : ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"];
  const missingEnvMessage = `${missingList.join(" and ")} ${
    missingList.length === 1 ? "is" : "are"
  } missing in frontend/.env.local.`;

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMessage(null);
    setInfoMessage(null);

    const supabase = createBrowserSupabaseClient(publicConfig);
    if (!supabase) {
      setErrorMessage(missingEnvMessage);
      return;
    }

    if (password.length < 6) {
      setErrorMessage("Password must be at least 6 characters.");
      return;
    }

    setIsSubmitting(true);

    try {
      if (isSignup) {
        const origin = window.location.origin;
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              full_name: fullName.trim() || email.split("@")[0],
            },
            emailRedirectTo: `${origin}/auth/callback?next=${encodeURIComponent(safeNext)}`,
          },
        });

        if (error) {
          setErrorMessage(error.message);
          return;
        }

        if (data.session) {
          router.push(safeNext);
          router.refresh();
        } else {
          setInfoMessage(
            "Registration initialized. Check your inbox for the confirmation link before logging in."
          );
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });

        if (error) {
          setErrorMessage(error.message);
          return;
        }

        router.push(safeNext);
        router.refresh();
      }
    } catch {
      setErrorMessage("Unable to reach Supabase authentication service.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGitHubAuth = async () => {
    setErrorMessage(null);
    setInfoMessage(null);

    const supabase = createBrowserSupabaseClient(publicConfig);
    if (!supabase) {
      setErrorMessage(missingEnvMessage);
      return;
    }

    setIsOAuthLoading(true);
    try {
      const origin = window.location.origin;
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "github",
        options: {
          redirectTo: `${origin}/auth/callback?next=${encodeURIComponent(safeNext)}`,
        },
      });
      if (error) {
        setErrorMessage(error.message);
        setIsOAuthLoading(false);
      }
    } catch {
      setErrorMessage("Failed to initialize GitHub OAuth.");
      setIsOAuthLoading(false);
    }
  };

  return (
    <div className="w-full max-w-md">
      <div className="bg-[#0f0f13] border border-white/10 rounded-2xl shadow-2xl overflow-hidden">
        {/* Terminal Header */}
        <div className="flex items-center justify-between px-4 py-3 bg-[#111] border-b border-white/10">
          <div className="flex gap-2">
            <div className="w-2.5 h-2.5 rounded-full bg-[#ff5f56] border border-black/20" />
            <div className="w-2.5 h-2.5 rounded-full bg-[#ffbd2e] border border-black/20" />
            <div className="w-2.5 h-2.5 rounded-full bg-[#27c93f] border border-black/20" />
          </div>
          <div className="text-[10px] text-white/40 font-mono flex items-center gap-2 select-none uppercase tracking-widest">
            <Terminal size={12} /> {isSignup ? "register_user" : "auth_session"}
          </div>
          <div className="w-12" />
        </div>

        {/* Form Content */}
        <div className="p-8">
          <div className="text-center mb-6">
            <h1 className="text-2xl font-mono font-bold text-white mb-2">
              {isSignup ? "Create Account" : "Welcome Back"}
            </h1>
            <p className="text-sm text-white/50 font-mono">
              {isSignup
                ? "Audit CLI & VS Code scans with Supabase."
                : "Authenticate to access your audit dashboard"}
            </p>
          </div>

          {!isConfigured && (
            <div className="mb-5 p-3.5 rounded-lg border border-[#ffbd2e]/40 bg-[#ffbd2e]/10 text-xs font-mono text-[#ffbd2e] space-y-1">
              <div className="font-bold uppercase tracking-wider">Supabase Env Incomplete</div>
              <p className="text-white/75 leading-relaxed">
                Add{" "}
                {missingList.map((name, idx) => (
                  <span key={name}>
                    {idx > 0 && " and "}
                    <code className="text-white">{name}</code>
                  </span>
                ))}{" "}
                to <code className="text-white">frontend/.env.local</code> to enable live sign-in.
              </p>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="mb-5 p-3 rounded-lg border border-[#ff5f56]/40 bg-[#ff5f56]/10 text-xs font-mono text-[#ff5f56] flex items-start gap-2.5"
            >
              <AlertCircle size={15} className="shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {infoMessage && (
            <div className="mb-5 p-3 rounded-lg border border-terminal-green/40 bg-terminal-green/10 text-xs font-mono text-terminal-green flex items-start gap-2.5">
              <CheckCircle2 size={15} className="shrink-0 mt-0.5" />
              <span>{infoMessage}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            {isSignup && (
              <div className="space-y-2">
                <label
                  htmlFor="auth-fullname"
                  className="text-xs font-mono text-white/70 uppercase tracking-wider block"
                >
                  Developer Name
                </label>
                <input
                  id="auth-fullname"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Jane Doe"
                  className="w-full bg-[#0a0a0a] border border-white/10 rounded-lg px-4 py-3 text-sm text-white font-mono placeholder:text-white/20 focus:outline-none focus:border-terminal-green/50 focus:ring-1 focus:ring-terminal-green/50 transition-all"
                />
              </div>
            )}

            <div className="space-y-2">
              <label
                htmlFor="auth-email"
                className="text-xs font-mono text-white/70 uppercase tracking-wider block"
              >
                Email Address
              </label>
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="dev@example.com"
                className="w-full bg-[#0a0a0a] border border-white/10 rounded-lg px-4 py-3 text-sm text-white font-mono placeholder:text-white/20 focus:outline-none focus:border-terminal-green/50 focus:ring-1 focus:ring-terminal-green/50 transition-all"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="auth-password"
                  className="text-xs font-mono text-white/70 uppercase tracking-wider block"
                >
                  Password
                </label>
                {!isSignup && (
                  <span className="text-[11px] font-mono text-white/40">Min 6 chars</span>
                )}
              </div>
              <input
                id="auth-password"
                type="password"
                required
                minLength={6}
                autoComplete={isSignup ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full bg-[#0a0a0a] border border-white/10 rounded-lg px-4 py-3 text-sm text-white font-mono placeholder:text-white/20 focus:outline-none focus:border-terminal-green/50 focus:ring-1 focus:ring-terminal-green/50 transition-all"
              />
            </div>

            <button
              type="submit"
              disabled={isSubmitting || isOAuthLoading}
              className={`w-full font-mono font-bold text-sm py-3 rounded-lg transition-colors mt-2 flex items-center justify-center gap-2 disabled:opacity-50 ${
                isSignup
                  ? "bg-terminal-green text-black hover:bg-terminal-green/90"
                  : "bg-white text-black hover:bg-white/90"
              }`}
            >
              {isSubmitting && <Loader2 size={16} className="animate-spin" />}
              {isSignup ? "Execute Registration" : "Initialize Session"}
            </button>
          </form>

          <div className="flex items-center gap-4 my-6">
            <div className="h-px bg-white/10 flex-1" />
            <span className="text-xs font-mono text-white/40 uppercase tracking-widest">Or</span>
            <div className="h-px bg-white/10 flex-1" />
          </div>

          <button
            type="button"
            disabled={isSubmitting || isOAuthLoading}
            onClick={handleGitHubAuth}
            className="w-full bg-[#111] hover:bg-[#1a1a1a] border border-white/10 text-white font-mono text-sm py-3 rounded-lg transition-colors flex items-center justify-center gap-3 disabled:opacity-50"
          >
            {isOAuthLoading ? <Loader2 size={18} className="animate-spin" /> : <GitBranch size={18} />}
            {isSignup ? "Sign up with GitHub" : "Continue with GitHub"}
          </button>
        </div>
      </div>

      <div className="mt-8 text-center">
        <p className="text-sm font-mono text-white/50">
          {isSignup ? (
            <>
              Already have an account?{" "}
              <Link
                href={`/login${nextQuery}`}
                className="text-white hover:text-terminal-green transition-colors"
              >
                Log in here
              </Link>
              .
            </>
          ) : (
            <>
              Don&apos;t have an account?{" "}
              <Link
                href={`/signup${nextQuery}`}
                className="text-white hover:text-terminal-green transition-colors"
              >
                Register here
              </Link>
              .
            </>
          )}
        </p>
      </div>
    </div>
  );
}
