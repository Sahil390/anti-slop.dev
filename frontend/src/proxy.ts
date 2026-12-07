import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabasePublicConfig } from "@/lib/supabase/config";

const CANONICAL_ORIGIN = "https://www.anti-slop.online";
const REDIRECT_FROM_HOSTS = new Set(["anti-slop-dev.vercel.app", "anti-slop.online"]);

function copyCookies(source: NextResponse, target: NextResponse) {
  source.cookies.getAll().forEach((cookie) => {
    target.cookies.set(cookie);
  });
}

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const hostHeader = (
    request.headers.get("x-forwarded-host") ||
    request.headers.get("host") ||
    ""
  )
    .split(":")[0]
    .toLowerCase();

  if (
    REDIRECT_FROM_HOSTS.has(hostHeader) &&
    !pathname.startsWith("/api/") &&
    (request.method === "GET" || request.method === "HEAD")
  ) {
    const targetUrl = new URL(`${pathname}${request.nextUrl.search}`, CANONICAL_ORIGIN);
    return NextResponse.redirect(targetUrl, 308);
  }

  const isAuthOrDashboardRoute =
    pathname.startsWith("/dashboard") ||
    pathname.startsWith("/auth/cli") ||
    pathname === "/login" ||
    pathname === "/signup" ||
    pathname === "/auth/callback";

  if (!isAuthOrDashboardRoute) {
    return NextResponse.next({ request });
  }

  const config = getSupabasePublicConfig();
  if (!config) {
    return NextResponse.next({ request });
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(config.url, config.anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  let user = null;
  try {
    const { data } = await supabase.auth.getUser();
    user = data.user;
  } catch {
    return response;
  }

  if (!user && (pathname.startsWith("/dashboard") || pathname.startsWith("/auth/cli"))) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.searchParams.set("next", `${pathname}${request.nextUrl.search}`);
    const redirectResponse = NextResponse.redirect(loginUrl);
    copyCookies(response, redirectResponse);
    return redirectResponse;
  }

  if (user && (pathname === "/login" || pathname === "/signup")) {
    const dashboardUrl = request.nextUrl.clone();
    dashboardUrl.pathname = "/dashboard";
    dashboardUrl.searchParams.delete("next");
    const redirectResponse = NextResponse.redirect(dashboardUrl);
    copyCookies(response, redirectResponse);
    return redirectResponse;
  }

  return response;
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico).*)"],
};
