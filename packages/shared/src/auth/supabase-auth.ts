export const DEFAULT_DASHBOARD_URL = 'https://www.anti-slop.online';
export const DEFAULT_SUPABASE_URL = 'https://qyvronlwsumocxfycnie.supabase.co';
export const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_Fi3jqLYN0_Ekx0px2rstOQ_j7Tqe5-B';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export interface SupabaseAuthConfig {
  dashboardUrl: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
}

export interface SupabaseAuthUser {
  id: string;
  email: string;
  fullName?: string;
}

export interface SupabaseAuthSession {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  user: SupabaseAuthUser;
}

export interface StoredAuthSession {
  dashboardUrl: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  syncToken?: string;
  syncTokenId?: string;
  user?: SupabaseAuthUser;
  updatedAt: string;
}

export function normalizeSupabaseUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    const cleanedPath = parsed.pathname
      .replace(/\/+(rest|auth|storage|realtime|functions)\/v1\/?$/i, '')
      .replace(/\/+$/, '');
    return `${parsed.origin}${cleanedPath}`;
  } catch {
    return null;
  }
}

export function validateDashboardUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl.trim());
  const isHttps = parsed.protocol === 'https:';
  const isLocalHttp = parsed.protocol === 'http:' && LOCAL_HOSTS.has(parsed.hostname);
  if (!isHttps && !isLocalHttp) {
    throw new Error(
      'Dashboard URL must use HTTPS (http:// is allowed only for localhost/127.0.0.1).'
    );
  }
  const cleanPath = parsed.pathname
    .replace(/\/+$/, '')
    .replace(/\/api\/scans(?:\/ingest)?$/i, '');
  const canonicalOrigin =
    parsed.origin === 'https://anti-slop.online'
      ? 'https://www.anti-slop.online'
      : parsed.origin;
  return canonicalOrigin + cleanPath;
}

export function resolveSupabaseAuthConfig(options?: {
  dashboardUrl?: string;
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  env?: Record<string, string | undefined>;
}): SupabaseAuthConfig {
  const env = options?.env ?? {};
  const rawDashboardUrl =
    options?.dashboardUrl?.trim() ||
    env.ANTISLOP_DASHBOARD_URL?.trim() ||
    DEFAULT_DASHBOARD_URL;
  const dashboardUrl = validateDashboardUrl(rawDashboardUrl);

  const supabaseUrl =
    normalizeSupabaseUrl(options?.supabaseUrl) ||
    normalizeSupabaseUrl(env.NEXT_PUBLIC_SUPABASE_URL) ||
    normalizeSupabaseUrl(env.SUPABASE_URL) ||
    DEFAULT_SUPABASE_URL;

  const supabaseAnonKey =
    options?.supabaseAnonKey?.trim() ||
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    env.SUPABASE_ANON_KEY?.trim() ||
    env.SUPABASE_PUBLISHABLE_KEY?.trim() ||
    DEFAULT_SUPABASE_ANON_KEY;

  return {
    dashboardUrl,
    supabaseUrl,
    supabaseAnonKey,
  };
}

/**
 * Fetch the webpage's active public Supabase config (/api/auth/config) so CLI & VS Code
 * always stay aligned with the target dashboard environment, with safe defaults as fallback.
 */
export async function fetchDashboardAuthConfig(
  dashboardUrl: string,
  env?: Record<string, string | undefined>
): Promise<SupabaseAuthConfig> {
  const fallback = resolveSupabaseAuthConfig({ dashboardUrl, env });
  try {
    const res = await fetch(`${fallback.dashboardUrl}/api/auth/config`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) return fallback;
    const data = (await res.json().catch(() => null)) as {
      supabaseUrl?: string;
      supabaseAnonKey?: string;
      configured?: boolean;
    } | null;
    if (!data?.configured) return fallback;

    const remoteUrl = normalizeSupabaseUrl(data.supabaseUrl);
    const remoteKey = data.supabaseAnonKey?.trim();
    if (!remoteUrl || !remoteKey) return fallback;

    return {
      dashboardUrl: fallback.dashboardUrl,
      supabaseUrl: remoteUrl,
      supabaseAnonKey: remoteKey,
    };
  } catch {
    return fallback;
  }
}

interface GoTrueUserPayload {
  id?: string;
  email?: string;
  user_metadata?: { full_name?: unknown };
}

interface GoTrueTokenPayload {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  expires_at?: number;
  user?: GoTrueUserPayload;
  error?: string;
  error_description?: string;
  msg?: string;
  message?: string;
}

function parseAuthError(payload: GoTrueTokenPayload | null, status: number): string {
  return (
    payload?.error_description ||
    payload?.msg ||
    payload?.message ||
    payload?.error ||
    `Supabase auth request failed (HTTP ${status})`
  );
}

function toAuthUser(raw?: GoTrueUserPayload): SupabaseAuthUser {
  const fullName =
    typeof raw?.user_metadata?.full_name === 'string' && raw.user_metadata.full_name.trim()
      ? raw.user_metadata.full_name.trim()
      : undefined;
  return {
    id: raw?.id || '',
    email: raw?.email || '',
    ...(fullName ? { fullName } : {}),
  };
}

function toAuthSession(payload: GoTrueTokenPayload): SupabaseAuthSession {
  if (!payload.access_token || !payload.refresh_token || !payload.user?.id) {
    throw new Error('Supabase returned an incomplete session payload.');
  }
  const expiresAt =
    typeof payload.expires_at === 'number'
      ? payload.expires_at
      : Math.floor(Date.now() / 1000) + (payload.expires_in ?? 3600);
  return {
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token,
    expiresAt,
    user: toAuthUser(payload.user),
  };
}

export async function signInWithSupabasePassword(
  config: SupabaseAuthConfig,
  email: string,
  password: string
): Promise<SupabaseAuthSession> {
  const response = await fetch(`${config.supabaseUrl}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: config.supabaseAnonKey,
    },
    body: JSON.stringify({
      email: email.trim(),
      password,
    }),
    signal: AbortSignal.timeout(15_000),
  });

  const payload = (await response.json().catch(() => null)) as GoTrueTokenPayload | null;
  if (!response.ok || !payload) {
    throw new Error(parseAuthError(payload, response.status));
  }
  return toAuthSession(payload);
}

export async function signUpWithSupabasePassword(
  config: SupabaseAuthConfig,
  email: string,
  password: string,
  fullName?: string
): Promise<{ session: SupabaseAuthSession | null; confirmationRequired: boolean; email: string }> {
  const trimmedEmail = email.trim();
  const response = await fetch(`${config.supabaseUrl}/auth/v1/signup`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: config.supabaseAnonKey,
    },
    body: JSON.stringify({
      email: trimmedEmail,
      password,
      data: {
        full_name: fullName?.trim() || trimmedEmail.split('@')[0],
      },
      gotrue_meta_security: {},
    }),
    signal: AbortSignal.timeout(15_000),
  });

  const payload = (await response.json().catch(() => null)) as
    | (GoTrueTokenPayload & GoTrueUserPayload)
    | null;
  if (!response.ok || !payload) {
    throw new Error(parseAuthError(payload, response.status));
  }

  if (payload.access_token && payload.refresh_token) {
    return {
      session: toAuthSession(payload),
      confirmationRequired: false,
      email: trimmedEmail,
    };
  }

  return {
    session: null,
    confirmationRequired: true,
    email: payload.email || trimmedEmail,
  };
}

export async function refreshSupabaseSession(
  config: SupabaseAuthConfig,
  refreshToken: string
): Promise<SupabaseAuthSession> {
  const response = await fetch(`${config.supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: config.supabaseAnonKey,
    },
    body: JSON.stringify({ refresh_token: refreshToken }),
    signal: AbortSignal.timeout(15_000),
  });

  const payload = (await response.json().catch(() => null)) as GoTrueTokenPayload | null;
  if (!response.ok || !payload) {
    throw new Error(parseAuthError(payload, response.status));
  }
  return toAuthSession(payload);
}

export async function getSupabaseUser(
  config: SupabaseAuthConfig,
  accessToken: string
): Promise<SupabaseAuthUser | null> {
  const response = await fetch(`${config.supabaseUrl}/auth/v1/user`, {
    method: 'GET',
    headers: {
      apikey: config.supabaseAnonKey,
      Authorization: `Bearer ${accessToken}`,
    },
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) return null;
  const payload = (await response.json().catch(() => null)) as GoTrueUserPayload | null;
  if (!payload?.id) return null;
  return toAuthUser(payload);
}

export async function signOutSupabase(
  config: SupabaseAuthConfig,
  accessToken: string
): Promise<void> {
  await fetch(`${config.supabaseUrl}/auth/v1/logout`, {
    method: 'POST',
    headers: {
      apikey: config.supabaseAnonKey,
      Authorization: `Bearer ${accessToken}`,
    },
    signal: AbortSignal.timeout(8_000),
  }).catch(() => {
    // Ignore logout transport errors when clearing local session
  });
}

export async function mintSyncTokenWithSession(
  dashboardUrl: string,
  accessToken: string,
  label: string
): Promise<{ rawToken: string; tokenId: string } | null> {
  const baseUrl = validateDashboardUrl(dashboardUrl);
  try {
    const res = await fetch(`${baseUrl}/api/tokens`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ name: label }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as {
      rawToken?: string;
      token?: { id?: string };
    } | null;
    if (!data?.rawToken || !data.token?.id) return null;
    return { rawToken: data.rawToken, tokenId: data.token.id };
  } catch {
    return null;
  }
}

export async function revokeSyncTokenWithSession(
  dashboardUrl: string,
  accessToken: string,
  tokenId: string
): Promise<void> {
  const baseUrl = validateDashboardUrl(dashboardUrl);
  await fetch(`${baseUrl}/api/tokens/${encodeURIComponent(tokenId)}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
    signal: AbortSignal.timeout(8_000),
  }).catch(() => {
    // Ignore revocation errors during sign-out cleanup
  });
}

export async function ensureFreshAuthSession(
  session: StoredAuthSession,
  persist?: (updated: StoredAuthSession) => Promise<void> | void
): Promise<StoredAuthSession> {
  const nowSec = Math.floor(Date.now() / 1000);
  if (
    session.accessToken &&
    session.refreshToken &&
    (!session.expiresAt || session.expiresAt - nowSec <= 60)
  ) {
    const refreshed = await refreshSupabaseSession(
      {
        dashboardUrl: session.dashboardUrl,
        supabaseUrl: session.supabaseUrl,
        supabaseAnonKey: session.supabaseAnonKey,
      },
      session.refreshToken
    );
    const updated: StoredAuthSession = {
      ...session,
      accessToken: refreshed.accessToken,
      refreshToken: refreshed.refreshToken,
      expiresAt: refreshed.expiresAt,
      user: refreshed.user,
      updatedAt: new Date().toISOString(),
    };
    await persist?.(updated);
    return updated;
  }
  return session;
}

export async function resolveEffectiveBearerToken(
  session: StoredAuthSession | null,
  explicitToken?: string,
  persist?: (updated: StoredAuthSession) => Promise<void> | void
): Promise<string | null> {
  if (explicitToken?.trim()) {
    return explicitToken.trim();
  }
  if (!session) return null;
  if (session.syncToken?.trim()) {
    return session.syncToken.trim();
  }
  if (session.accessToken && session.refreshToken) {
    try {
      const fresh = await ensureFreshAuthSession(session, persist);
      return fresh.accessToken ?? null;
    } catch {
      return session.accessToken ?? null;
    }
  }
  return session.accessToken ?? null;
}

export function buildBrowserAuthUrl(
  dashboardUrl: string,
  redirectUri: string,
  state: string,
  client: 'cli' | 'vscode'
): string {
  const baseUrl = validateDashboardUrl(dashboardUrl);
  const url = new URL(`${baseUrl}/auth/cli`);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('state', state);
  url.searchParams.set('client', client);
  return url.toString();
}
