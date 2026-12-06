import * as vscode from 'vscode';
import {
  DEFAULT_DASHBOARD_URL,
  ensureFreshAuthSession,
  fetchDashboardAuthConfig,
  getSupabaseUser,
  mintSyncTokenWithSession,
  resolveEffectiveBearerToken,
  revokeSyncTokenWithSession,
  signInWithSupabasePassword,
  signOutSupabase,
  signUpWithSupabasePassword,
  validateDashboardUrl,
  type StoredAuthSession,
} from '@anti-slop/shared';
import { runBrowserSupabaseAuthFlow } from '@anti-slop/npm-package';

const SUPABASE_SESSION_SECRET_KEY = 'antislop.supabaseSession';
const LEGACY_TOKEN_SECRET_KEY = 'antislop.dashboardToken';

export function getConfiguredDashboardUrl(): string {
  const config = vscode.workspace.getConfiguration('antiSlop');
  const raw = config.get<string>('dashboardUrl') || DEFAULT_DASHBOARD_URL;
  return validateDashboardUrl(raw);
}

export async function getStoredSupabaseSession(
  context: vscode.ExtensionContext
): Promise<StoredAuthSession | null> {
  const raw = await context.secrets.get(SUPABASE_SESSION_SECRET_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredAuthSession>;
    if (!parsed || typeof parsed !== 'object' || !parsed.dashboardUrl || !parsed.supabaseUrl) {
      return null;
    }
    return parsed as StoredAuthSession;
  } catch {
    return null;
  }
}

export async function saveStoredSupabaseSession(
  context: vscode.ExtensionContext,
  session: StoredAuthSession
): Promise<void> {
  await context.secrets.store(SUPABASE_SESSION_SECRET_KEY, JSON.stringify(session));
  if (session.syncToken) {
    await context.secrets.store(LEGACY_TOKEN_SECRET_KEY, session.syncToken);
  }
}

export async function clearStoredSupabaseSession(
  context: vscode.ExtensionContext
): Promise<void> {
  await context.secrets.delete(SUPABASE_SESSION_SECRET_KEY);
  await context.secrets.delete(LEGACY_TOKEN_SECRET_KEY);
}

export async function configureManualSyncToken(
  context: vscode.ExtensionContext
): Promise<string | undefined> {
  let dashboardUrl = DEFAULT_DASHBOARD_URL;
  try {
    dashboardUrl = getConfiguredDashboardUrl();
  } catch {
    // Use default for prompt hint
  }

  const token = await vscode.window.showInputBox({
    prompt: `Enter your Anti-Slop Dashboard sync token from ${dashboardUrl}/dashboard/cli`,
    placeHolder: 'as_live_...',
    password: true,
    ignoreFocusOut: true,
    validateInput: (val) => {
      const trimmedVal = val.trim();
      if (!trimmedVal) return 'Token is required';
      if (!trimmedVal.startsWith('as_live_') || trimmedVal.length < 24) {
        return 'Sync tokens must start with as_live_ (generate one on the dashboard).';
      }
      return null;
    },
  });

  if (!token || !token.trim()) {
    return undefined;
  }

  const trimmed = token.trim();
  await context.secrets.store(LEGACY_TOKEN_SECRET_KEY, trimmed);
  vscode.window.showInformationMessage('Anti-Slop Dashboard sync token saved securely.');
  return trimmed;
}

export async function resolveDashboardBearerToken(
  context: vscode.ExtensionContext
): Promise<string | null> {
  const session = await getStoredSupabaseSession(context);
  const manualToken = await context.secrets.get(LEGACY_TOKEN_SECRET_KEY);
  return resolveEffectiveBearerToken(session, manualToken, async (updated) => {
    await saveStoredSupabaseSession(context, updated);
  });
}

async function signInBrowserFlow(
  context: vscode.ExtensionContext,
  dashboardUrl: string
): Promise<StoredAuthSession | undefined> {
  return vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: 'Waiting for Supabase browser sign-in...',
      cancellable: false,
    },
    async () => {
      const session = await runBrowserSupabaseAuthFlow({
        client: 'vscode',
        dashboardUrl,
        openUrl: async (authUrl) => {
          const opened = await vscode.env.openExternal(vscode.Uri.parse(authUrl));
          if (!opened) {
            throw new Error(`Open ${authUrl} in your browser to complete sign-in.`);
          }
        },
      });
      await saveStoredSupabaseSession(context, session);
      vscode.window.showInformationMessage(
        `Signed in to Anti-Slop via Supabase as ${session.user?.email || session.user?.id || 'authenticated user'}.`
      );
      return session;
    }
  );
}

async function signInPasswordFlow(
  context: vscode.ExtensionContext,
  dashboardUrl: string
): Promise<StoredAuthSession | undefined> {
  const email = await vscode.window.showInputBox({
    prompt: 'Supabase Account Email',
    placeHolder: 'dev@example.com',
    ignoreFocusOut: true,
    validateInput: (val) => (val.includes('@') ? null : 'Enter a valid email address'),
  });
  if (!email) return undefined;

  const password = await vscode.window.showInputBox({
    prompt: 'Supabase Password',
    password: true,
    ignoreFocusOut: true,
    validateInput: (val) => (val.length >= 6 ? null : 'Password must be at least 6 characters'),
  });
  if (!password) return undefined;

  return vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: 'Signing in with Supabase...',
      cancellable: false,
    },
    async () => {
      const config = await fetchDashboardAuthConfig(dashboardUrl);
      const authSession = await signInWithSupabasePassword(config, email, password);
      const minted = await mintSyncTokenWithSession(
        config.dashboardUrl,
        authSession.accessToken,
        'VS Code Extension (Supabase Auth)'
      );
      const stored: StoredAuthSession = {
        dashboardUrl: config.dashboardUrl,
        supabaseUrl: config.supabaseUrl,
        supabaseAnonKey: config.supabaseAnonKey,
        accessToken: authSession.accessToken,
        refreshToken: authSession.refreshToken,
        expiresAt: authSession.expiresAt,
        ...(minted ? { syncToken: minted.rawToken, syncTokenId: minted.tokenId } : {}),
        user: authSession.user,
        updatedAt: new Date().toISOString(),
      };
      await saveStoredSupabaseSession(context, stored);
      vscode.window.showInformationMessage(
        `Signed in to Anti-Slop via Supabase as ${authSession.user.email}.`
      );
      return stored;
    }
  );
}

async function signUpPasswordFlow(
  context: vscode.ExtensionContext,
  dashboardUrl: string
): Promise<StoredAuthSession | undefined> {
  const email = await vscode.window.showInputBox({
    prompt: 'Email for New Anti-Slop Supabase Account',
    placeHolder: 'dev@example.com',
    ignoreFocusOut: true,
    validateInput: (val) => (val.includes('@') ? null : 'Enter a valid email address'),
  });
  if (!email) return undefined;

  const fullName = await vscode.window.showInputBox({
    prompt: 'Developer Name (optional)',
    placeHolder: 'Jane Doe',
    ignoreFocusOut: true,
  });

  const password = await vscode.window.showInputBox({
    prompt: 'Create Password (min 6 characters)',
    password: true,
    ignoreFocusOut: true,
    validateInput: (val) => (val.length >= 6 ? null : 'Password must be at least 6 characters'),
  });
  if (!password) return undefined;

  return vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: 'Creating Supabase account...',
      cancellable: false,
    },
    async () => {
      const config = await fetchDashboardAuthConfig(dashboardUrl);
      const result = await signUpWithSupabasePassword(config, email, password, fullName);
      if (result.confirmationRequired || !result.session) {
        vscode.window.showInformationMessage(
          `Account created for ${result.email}. Check your inbox to confirm your email, then run "Anti-Slop: Sign In with Supabase".`
        );
        return undefined;
      }

      const minted = await mintSyncTokenWithSession(
        config.dashboardUrl,
        result.session.accessToken,
        'VS Code Extension (Supabase Auth)'
      );
      const stored: StoredAuthSession = {
        dashboardUrl: config.dashboardUrl,
        supabaseUrl: config.supabaseUrl,
        supabaseAnonKey: config.supabaseAnonKey,
        accessToken: result.session.accessToken,
        refreshToken: result.session.refreshToken,
        expiresAt: result.session.expiresAt,
        ...(minted ? { syncToken: minted.rawToken, syncTokenId: minted.tokenId } : {}),
        user: result.session.user,
        updatedAt: new Date().toISOString(),
      };
      await saveStoredSupabaseSession(context, stored);
      vscode.window.showInformationMessage(
        `Signed up and connected via Supabase as ${result.session.user.email}.`
      );
      return stored;
    }
  );
}

export async function signInWithSupabaseInteractive(
  context: vscode.ExtensionContext
): Promise<string | undefined> {
  let dashboardUrl: string;
  try {
    dashboardUrl = getConfiguredDashboardUrl();
  } catch (err: unknown) {
    vscode.window.showErrorMessage(err instanceof Error ? err.message : String(err));
    return undefined;
  }

  const pick = await vscode.window.showQuickPick(
    [
      {
        label: '$(globe) Sign in via Browser (Dashboard)',
        description: dashboardUrl,
        detail: 'Authorize in browser using your webpage Supabase session',
        mode: 'browser' as const,
      },
      {
        label: '$(mail) Sign in with Email & Password',
        description: 'Direct Supabase Auth',
        detail: 'Authenticate with your Supabase email and password inside VS Code',
        mode: 'password' as const,
      },
      {
        label: '$(person-add) Create Account (Sign Up)',
        description: 'Register via Supabase',
        detail: 'Create a new Anti-Slop Supabase account',
        mode: 'signup' as const,
      },
      {
        label: '$(key) Paste Sync Token (as_live_...)',
        description: 'Manual token',
        detail: 'Use a pre-generated sync token from Dashboard -> CLI & VS Code',
        mode: 'token' as const,
      },
    ],
    { placeHolder: 'Anti-Slop: Connect with Supabase Auth' }
  );

  if (!pick) return undefined;

  try {
    if (pick.mode === 'browser') {
      const session = await signInBrowserFlow(context, dashboardUrl);
      return session?.syncToken ?? session?.accessToken;
    }
    if (pick.mode === 'password') {
      const session = await signInPasswordFlow(context, dashboardUrl);
      return session?.syncToken ?? session?.accessToken;
    }
    if (pick.mode === 'signup') {
      const session = await signUpPasswordFlow(context, dashboardUrl);
      return session?.syncToken ?? session?.accessToken;
    }
    return await configureManualSyncToken(context);
  } catch (err: unknown) {
    vscode.window.showErrorMessage(
      `Supabase sign-in failed: ${err instanceof Error ? err.message : String(err)}`
    );
    return undefined;
  }
}

export async function showSupabaseAuthStatus(
  context: vscode.ExtensionContext
): Promise<void> {
  const session = await getStoredSupabaseSession(context);
  const manualToken = await context.secrets.get(LEGACY_TOKEN_SECRET_KEY);

  if (!session && !manualToken) {
    const choice = await vscode.window.showInformationMessage(
      'Anti-Slop is not signed in to Supabase.',
      'Sign In with Supabase'
    );
    if (choice === 'Sign In with Supabase') {
      await signInWithSupabaseInteractive(context);
    }
    return;
  }

  let active = session;
  if (active?.accessToken && active.refreshToken) {
    try {
      active = await ensureFreshAuthSession(active, async (updated) => {
        await saveStoredSupabaseSession(context, updated);
      });
      if (active.accessToken) {
        const user = await getSupabaseUser(
          {
            dashboardUrl: active.dashboardUrl,
            supabaseUrl: active.supabaseUrl,
            supabaseAnonKey: active.supabaseAnonKey,
          },
          active.accessToken
        );
        if (user) {
          active = { ...active, user };
          await saveStoredSupabaseSession(context, active);
        }
      }
    } catch {
      // Keep stored metadata if offline
    }
  }

  const label = active
    ? `Connected via Supabase as ${active.user?.email || active.user?.id || 'authenticated user'} (${active.dashboardUrl})`
    : 'Connected using manual as_live_... sync token.';

  const action = await vscode.window.showInformationMessage(
    label,
    'Open Dashboard',
    'Sign Out'
  );

  if (action === 'Open Dashboard') {
    const url = active?.dashboardUrl || getConfiguredDashboardUrl();
    await vscode.env.openExternal(vscode.Uri.parse(`${url}/dashboard`));
  } else if (action === 'Sign Out') {
    await signOutSupabaseExtension(context);
  }
}

export async function signOutSupabaseExtension(
  context: vscode.ExtensionContext
): Promise<void> {
  const session = await getStoredSupabaseSession(context);
  if (session?.accessToken) {
    const fresh = await ensureFreshAuthSession(session).catch(() => session);
    const token = fresh.accessToken ?? session.accessToken;
    if (session.syncTokenId) {
      await revokeSyncTokenWithSession(session.dashboardUrl, token, session.syncTokenId);
    }
    await signOutSupabase(
      {
        dashboardUrl: session.dashboardUrl,
        supabaseUrl: session.supabaseUrl,
        supabaseAnonKey: session.supabaseAnonKey,
      },
      token
    );
  }

  await clearStoredSupabaseSession(context);
  vscode.window.showInformationMessage('Signed out of Anti-Slop Supabase session.');
}
