"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  ClipboardCheck,
  TerminalSquare,
  Settings,
  ShieldAlert,
  LogOut,
  FolderGit2,
  Loader2,
} from "lucide-react";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";

interface DashboardSidebarProps {
  user: {
    email: string;
    fullName: string;
  } | null;
  configured: boolean;
}

function getInitials(name: string, email: string): string {
  const source = name.trim() || email.trim() || "AS";
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export default function DashboardSidebar({ user, configured }: DashboardSidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  const navItems = [
    { name: "Overview", href: "/dashboard", icon: LayoutDashboard },
    { name: "Audit Queue", href: "/dashboard/audit", icon: ClipboardCheck },
    { name: "Scan Reports", href: "/dashboard/reports", icon: ShieldAlert },
    { name: "Projects", href: "/dashboard/projects", icon: FolderGit2 },
    { name: "CLI & VS Code", href: "/dashboard/cli", icon: TerminalSquare },
    { name: "Settings", href: "/dashboard/settings", icon: Settings },
  ];

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      const supabase = createBrowserSupabaseClient();
      if (supabase) {
        await supabase.auth.signOut();
      }
      router.push("/login");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  };

  const displayName = user?.fullName || (configured ? "Developer" : "Local Preview");
  const displayEmail = user?.email || (configured ? "Authenticated" : "Supabase setup pending");
  const initials = getInitials(displayName, displayEmail);

  return (
    <aside className="w-64 border-r border-white/10 bg-[#0f0f13] flex flex-col z-20 shrink-0">
      <div className="h-16 border-b border-white/10 flex items-center px-6">
        <Link href="/" className="flex items-center gap-3">
          <div className="w-6 h-6 rounded-full bg-foreground flex items-center justify-center text-background font-mono text-[10px] font-bold">
            {">_"}
          </div>
          <span className="font-heading font-bold text-lg tracking-tight text-white">AntiSlop</span>
        </Link>
      </div>

      <div className="p-4 flex-1 overflow-y-auto">
        <div className="text-[10px] font-mono text-white/40 uppercase tracking-widest mb-4 px-2">
          Audit Console
        </div>
        <nav className="space-y-1">
          {navItems.map((item) => {
            const isActive =
              pathname === item.href ||
              (item.href !== "/dashboard" && pathname.startsWith(item.href));
            return (
              <Link
                key={item.name}
                href={item.href}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all group ${
                  isActive
                    ? "bg-white/10 text-white"
                    : "text-white/70 hover:text-white hover:bg-white/5"
                }`}
              >
                <item.icon
                  size={18}
                  className={`transition-colors ${
                    isActive
                      ? "text-terminal-green"
                      : "text-white/40 group-hover:text-terminal-green"
                  }`}
                />
                {item.name}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="p-4 border-t border-white/10">
        <div className="flex items-center gap-3 px-3 py-2">
          <div className="w-8 h-8 rounded-full bg-terminal-green/20 border border-terminal-green/50 flex items-center justify-center text-terminal-green font-mono text-xs font-bold shrink-0">
            {initials}
          </div>
          <div className="flex-1 overflow-hidden">
            <div className="text-sm font-medium text-white truncate">{displayName}</div>
            <div className="text-xs text-white/40 truncate font-mono">{displayEmail}</div>
          </div>
        </div>
        {user ? (
          <button
            type="button"
            disabled={signingOut}
            onClick={handleSignOut}
            className="w-full flex items-center gap-3 px-3 py-2 mt-2 rounded-lg text-sm font-medium text-[#ff5f56]/70 hover:text-[#ff5f56] hover:bg-[#ff5f56]/10 transition-all disabled:opacity-50"
          >
            {signingOut ? <Loader2 size={18} className="animate-spin" /> : <LogOut size={18} />}
            Sign Out
          </button>
        ) : (
          <Link
            href="/login"
            className="w-full flex items-center gap-3 px-3 py-2 mt-2 rounded-lg text-sm font-medium text-terminal-green/80 hover:text-terminal-green hover:bg-terminal-green/10 transition-all"
          >
            <LogOut size={18} />
            Sign In
          </Link>
        )}
      </div>
    </aside>
  );
}
