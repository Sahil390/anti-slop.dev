import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  DEFAULT_DASHBOARD_URL,
  DEFAULT_SUPABASE_ANON_KEY,
  DEFAULT_SUPABASE_URL,
  buildBrowserAuthUrl,
  fetchDashboardAuthConfig,
  normalizeSupabaseUrl,
  resolveEffectiveBearerToken,
  resolveSupabaseAuthConfig,
  validateDashboardUrl,
  type StoredAuthSession,
} from '@anti-slop/shared';

describe('Shared Supabase Auth Config & Pipeline', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('normalizes Supabase REST/Auth URLs identically to webpage config', () => {
    expect(
      normalizeSupabaseUrl('https://qyvronlwsumocxfycnie.supabase.co/rest/v1/')
    ).toBe('https://qyvronlwsumocxfycnie.supabase.co');
    expect(
      normalizeSupabaseUrl('https://qyvronlwsumocxfycnie.supabase.co/auth/v1')
    ).toBe('https://qyvronlwsumocxfycnie.supabase.co');
    expect(normalizeSupabaseUrl('ftp://invalid.example.com')).toBeNull();
  });

  it('validates HTTPS dashboard URLs, normalizes apex domain, and allows localhost HTTP only', () => {
    expect(validateDashboardUrl('https://www.anti-slop.online/api/scans/ingest')).toBe(
      'https://www.anti-slop.online'
    );
    expect(validateDashboardUrl('https://anti-slop.online/api/scans/ingest')).toBe(
      'https://www.anti-slop.online'
    );
    expect(validateDashboardUrl('http://localhost:3000/api/scans')).toBe(
      'http://localhost:3000'
    );
    expect(() => validateDashboardUrl('http://example.com')).toThrow();
  });

  it('resolves webpage-compatible env overrides and production defaults', () => {
    const defaults = resolveSupabaseAuthConfig();
    expect(defaults.dashboardUrl).toBe(DEFAULT_DASHBOARD_URL);
    expect(defaults.supabaseUrl).toBe(DEFAULT_SUPABASE_URL);
    expect(defaults.supabaseAnonKey).toBe(DEFAULT_SUPABASE_ANON_KEY);

    const fromWebEnv = resolveSupabaseAuthConfig({
      env: {
        NEXT_PUBLIC_SUPABASE_URL: 'https://custom.supabase.co/rest/v1/',
        NEXT_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_custom_key',
        ANTISLOP_DASHBOARD_URL: 'https://www.anti-slop.online',
      },
    });
    expect(fromWebEnv).toEqual({
      dashboardUrl: 'https://www.anti-slop.online',
      supabaseUrl: 'https://custom.supabase.co',
      supabaseAnonKey: 'sb_publishable_custom_key',
    });
  });

  it('builds safe browser auth URLs for CLI and VS Code clients', () => {
    const cliUrl = new URL(
      buildBrowserAuthUrl(
        'https://www.anti-slop.online',
        'http://127.0.0.1:4444/callback',
        'state123',
        'cli'
      )
    );
    expect(cliUrl.pathname).toBe('/auth/cli');
    expect(cliUrl.searchParams.get('client')).toBe('cli');
    expect(cliUrl.searchParams.get('state')).toBe('state123');
    expect(cliUrl.searchParams.get('redirect_uri')).toBe('http://127.0.0.1:4444/callback');
  });

  it('fetches public auth config from /api/auth/config with fallback', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          configured: true,
          supabaseUrl: 'https://remote.supabase.co/rest/v1',
          supabaseAnonKey: 'sb_publishable_remote',
        }),
        { status: 200 }
      )
    );

    const cfg = await fetchDashboardAuthConfig('https://www.anti-slop.online');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cfg.supabaseUrl).toBe('https://remote.supabase.co');
    expect(cfg.supabaseAnonKey).toBe('sb_publishable_remote');
  });

  it('resolves explicit token, sync token, or refreshes expiring Supabase JWT', async () => {
    const sessionWithSync: StoredAuthSession = {
      dashboardUrl: DEFAULT_DASHBOARD_URL,
      supabaseUrl: DEFAULT_SUPABASE_URL,
      supabaseAnonKey: DEFAULT_SUPABASE_ANON_KEY,
      syncToken: 'as_live_sync_token_123456789012345',
      accessToken: 'jwt_old',
      updatedAt: new Date().toISOString(),
    };

    expect(
      await resolveEffectiveBearerToken(sessionWithSync, 'as_live_override_123456789012345')
    ).toBe('as_live_override_123456789012345');
    expect(await resolveEffectiveBearerToken(sessionWithSync)).toBe(
      'as_live_sync_token_123456789012345'
    );

    const expiringJwtSession: StoredAuthSession = {
      dashboardUrl: DEFAULT_DASHBOARD_URL,
      supabaseUrl: DEFAULT_SUPABASE_URL,
      supabaseAnonKey: DEFAULT_SUPABASE_ANON_KEY,
      accessToken: 'jwt_expired',
      refreshToken: 'refresh_123',
      expiresAt: Math.floor(Date.now() / 1000) - 10,
      updatedAt: new Date().toISOString(),
    };

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          access_token: 'jwt_refreshed',
          refresh_token: 'refresh_456',
          expires_in: 3600,
          user: { id: 'u1', email: 'dev@example.com' },
        }),
        { status: 200 }
      )
    );

    let persisted: StoredAuthSession | undefined;
    const token = await resolveEffectiveBearerToken(expiringJwtSession, undefined, (u) => {
      persisted = u;
    });
    expect(token).toBe('jwt_refreshed');
    expect(persisted?.refreshToken).toBe('refresh_456');
  });
});
