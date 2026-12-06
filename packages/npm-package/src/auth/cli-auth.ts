import { spawn } from 'node:child_process';
import readline from 'node:readline';
import {
  DEFAULT_DASHBOARD_URL,
  ensureFreshAuthSession,
  fetchDashboardAuthConfig,
  getSupabaseUser,
  mintSyncTokenWithSession,
  revokeSyncTokenWithSession,
  signInWithSupabasePassword,
  signOutSupabase,
  signUpWithSupabasePassword,
  validateDashboardUrl,
  type StoredAuthSession,
} from '@anti-slop/shared';
import { runBrowserSupabaseAuthFlow } from './browser-auth';
import {
  clearStoredAuthSession,
  getAuthFilePath,
  loadStoredAuthSession,
  saveStoredAuthSession,
} from './store';
import { logger } from '../utils/logger';

function openBrowserUrl(url: string): void {
  const platform = process.platform;
  const cmd =
    platform === 'darwin' ? 'open' : platform === 'win32' ? 'cmd' : 'xdg-open';
  const args = platform === 'win32' ? ['/c', 'start', '', url] : [url];
  try {
    const child = spawn(cmd, args, {
      detached: true,
      stdio: 'ignore',
    });
    child.on('error', () => {
      // Terminal already prints the fallback URL
    });
    child.unref();
  } catch {
    // Terminal already prints the fallback URL
  }
}

async function promptLine(question: string, silent = false): Promise<string> {
  if (!process.stdin.isTTY) {
    throw new Error(`Interactive prompt unavailable for "${question}". Pass flags instead.`);
  }
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise<string>((resolve) => {
    if (silent) {
      const mutableOut = process.stdout;
      let muted = false;
      const origWrite = mutableOut.write.bind(mutableOut);
      const patchedWrite = (
        chunk: string | Uint8Array,
        encoding?: BufferEncoding | ((err?: Error | null) => void),
        cb?: (err?: Error | null) => void
      ): boolean => {
        if (muted) return true;
        return origWrite(chunk, encoding as BufferEncoding, cb);
      };
      mutableOut.write = patchedWrite as typeof mutableOut.write;
      rl.question(question, (answer) => {
        muted = false;
        mutableOut.write = origWrite;
        origWrite('\n');
        rl.close();
        resolve(answer.trim());
      });
      muted = true;
    } else {
      rl.question(question, (answer) => {
        rl.close();
        resolve(answer.trim());
      });
    }
  });
}

export async function runCliAuthLogin(options: {
  email?: string;
  password?: string;
  dashboardUrl?: string;
  browser?: boolean;
}): Promise<void> {
  const rawDashboardUrl =
    options.dashboardUrl || process.env.ANTISLOP_DASHBOARD_URL || DEFAULT_DASHBOARD_URL;
  const dashboardUrl = validateDashboardUrl(rawDashboardUrl);

  if (!options.email && options.browser !== false) {
    logger.info(`Starting Supabase browser sign-in via ${dashboardUrl}...`);
    const session = await runBrowserSupabaseAuthFlow({
      client: 'cli',
      dashboardUrl,
      env: process.env,
      openUrl: (authUrl) => {
        console.log(`\n  Open this URL if your browser does not launch automatically:\n  ${authUrl}\n`);
        openBrowserUrl(authUrl);
      },
    });
    saveStoredAuthSession(session);
    logger.success(
      `Signed in via Supabase as ${session.user?.email || session.user?.id || 'authenticated user'}. Saved credentials to ${getAuthFilePath()}`
    );
    return;
  }

  const email = options.email?.trim() || (await promptLine('Supabase Email: '));
  const password = options.password || (await promptLine('Password: ', true));
  if (!email || !password) {
    throw new Error('Email and password are required.');
  }

  const config = await fetchDashboardAuthConfig(dashboardUrl, process.env);
  const authSession = await signInWithSupabasePassword(config, email, password);
  const minted = await mintSyncTokenWithSession(
    config.dashboardUrl,
    authSession.accessToken,
    'AntiSlop CLI (Supabase Auth)'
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
  saveStoredAuthSession(stored);

  logger.success(
    `Signed in with Supabase as ${authSession.user.email} (${minted ? 'sync token provisioned' : 'JWT session active'}).`
  );
  console.log(`  Credentials saved to ${getAuthFilePath()}`);
}

export async function runCliAuthSignup(options: {
  email?: string;
  password?: string;
  name?: string;
  dashboardUrl?: string;
}): Promise<void> {
  const rawDashboardUrl =
    options.dashboardUrl || process.env.ANTISLOP_DASHBOARD_URL || DEFAULT_DASHBOARD_URL;
  const dashboardUrl = validateDashboardUrl(rawDashboardUrl);

  const email = options.email?.trim() || (await promptLine('Email: '));
  const fullName = options.name?.trim() || (await promptLine('Full Name (optional): '));
  const password = options.password || (await promptLine('Password (min 6 chars): ', true));
  if (!email || password.length < 6) {
    throw new Error('Valid email and password (min 6 chars) are required.');
  }

  const config = await fetchDashboardAuthConfig(dashboardUrl, process.env);
  const result = await signUpWithSupabasePassword(config, email, password, fullName);

  if (result.confirmationRequired || !result.session) {
    logger.success(
      `Account created for ${result.email}. Confirm your email via the Supabase link, then run "antislop auth login --email ${result.email}".`
    );
    return;
  }

  const minted = await mintSyncTokenWithSession(
    config.dashboardUrl,
    result.session.accessToken,
    'AntiSlop CLI (Supabase Auth)'
  );
  saveStoredAuthSession({
    dashboardUrl: config.dashboardUrl,
    supabaseUrl: config.supabaseUrl,
    supabaseAnonKey: config.supabaseAnonKey,
    accessToken: result.session.accessToken,
    refreshToken: result.session.refreshToken,
    expiresAt: result.session.expiresAt,
    ...(minted ? { syncToken: minted.rawToken, syncTokenId: minted.tokenId } : {}),
    user: result.session.user,
    updatedAt: new Date().toISOString(),
  });

  logger.success(`Signed up and logged in as ${result.session.user.email}.`);
}

export async function runCliAuthStatus(): Promise<void> {
  const session = loadStoredAuthSession();
  if (!session) {
    console.log('Not signed in. Run "antislop auth login" to authenticate with Supabase.');
    return;
  }

  let active = session;
  if (session.accessToken && session.refreshToken) {
    try {
      active = await ensureFreshAuthSession(session, saveStoredAuthSession);
      const user = active.accessToken
        ? await getSupabaseUser(
            {
              dashboardUrl: active.dashboardUrl,
              supabaseUrl: active.supabaseUrl,
              supabaseAnonKey: active.supabaseAnonKey,
            },
            active.accessToken
          )
        : null;
      if (user) {
        active = { ...active, user };
        saveStoredAuthSession(active);
      }
    } catch {
      // Fall back to stored metadata if offline
    }
  }

  console.log(`Authenticated User : ${active.user?.email || active.user?.id || 'unknown'}`);
  if (active.user?.fullName) {
    console.log(`Name               : ${active.user.fullName}`);
  }
  console.log(`Dashboard URL      : ${active.dashboardUrl}`);
  console.log(`Supabase Project   : ${active.supabaseUrl}`);
  console.log(
    `Auth Method        : ${active.syncToken ? 'Supabase Sync Token (as_live_...)' : 'Supabase Session JWT'}`
  );
  console.log(`Credentials File   : ${getAuthFilePath()}`);
}

export async function runCliAuthLogout(): Promise<void> {
  const session = loadStoredAuthSession();
  if (!session) {
    console.log('No active AntiSlop auth session found.');
    return;
  }

  if (session.accessToken) {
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

  clearStoredAuthSession();
  logger.success('Signed out and cleared local Supabase credentials.');
}
