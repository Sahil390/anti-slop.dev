import crypto from 'node:crypto';
import http from 'node:http';
import {
  buildBrowserAuthUrl,
  fetchDashboardAuthConfig,
  type StoredAuthSession,
} from '@anti-slop/shared';

export interface BrowserAuthFlowOptions {
  client: 'cli' | 'vscode';
  dashboardUrl: string;
  env?: Record<string, string | undefined>;
  timeoutMs?: number;
  openUrl: (url: string) => Promise<void> | void;
}

const CALLBACK_SUCCESS_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>AntiSlop Auth Complete</title>
  <style>
    body { margin: 0; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; background: #0a0a0a; color: #f5f5f5; display: grid; place-items: center; min-height: 100vh; }
    .card { border: 1px solid rgba(255,255,255,0.12); background: #0f0f13; border-radius: 14px; padding: 28px 32px; max-width: 440px; text-align: center; }
    .ok { color: #27c93f; font-weight: 700; font-size: 16px; margin-bottom: 8px; }
    .sub { color: rgba(255,255,255,0.65); font-size: 13px; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="card">
    <div class="ok">Supabase Authentication Complete</div>
    <div class="sub">Your AntiSlop client is now connected. You can close this browser tab and return to your editor or terminal.</div>
  </div>
</body>
</html>`;

export async function runBrowserSupabaseAuthFlow(
  options: BrowserAuthFlowOptions
): Promise<StoredAuthSession> {
  const config = await fetchDashboardAuthConfig(options.dashboardUrl, options.env);
  const state = crypto.randomBytes(24).toString('hex');
  const timeoutMs = options.timeoutMs ?? 180_000;

  return new Promise<StoredAuthSession>((resolve, reject) => {
    let settled = false;
    let timer: NodeJS.Timeout | undefined;

    const finish = (err: Error | null, result?: StoredAuthSession) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      server.close();
      if (err) reject(err);
      else if (result) resolve(result);
    };

    const server = http.createServer((req, res) => {
      try {
        const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
        if (reqUrl.pathname !== '/callback') {
          res.statusCode = 404;
          res.end('Not found');
          return;
        }

        const returnedState = reqUrl.searchParams.get('state') || '';
        const token = reqUrl.searchParams.get('token') || '';
        const tokenId = reqUrl.searchParams.get('token_id') || '';
        const userId = reqUrl.searchParams.get('user_id') || '';
        const email = reqUrl.searchParams.get('email') || '';
        const fullName = reqUrl.searchParams.get('full_name') || undefined;

        if (!returnedState || returnedState !== state) {
          res.statusCode = 400;
          res.end('State mismatch. Please retry login.');
          finish(new Error('Supabase browser auth state verification failed.'));
          return;
        }

        if (!token || !token.startsWith('as_live_')) {
          res.statusCode = 400;
          res.end('Missing sync token in callback.');
          finish(new Error('Browser authorization did not return a valid sync token.'));
          return;
        }

        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(CALLBACK_SUCCESS_HTML);

        finish(null, {
          dashboardUrl: config.dashboardUrl,
          supabaseUrl: config.supabaseUrl,
          supabaseAnonKey: config.supabaseAnonKey,
          syncToken: token,
          ...(tokenId ? { syncTokenId: tokenId } : {}),
          user: {
            id: userId,
            email,
            ...(fullName ? { fullName } : {}),
          },
          updatedAt: new Date().toISOString(),
        });
      } catch (err) {
        res.statusCode = 500;
        res.end('Callback error');
        finish(err instanceof Error ? err : new Error(String(err)));
      }
    });

    server.on('error', (err) => {
      finish(err instanceof Error ? err : new Error(String(err)));
    });

    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        finish(new Error('Unable to bind local callback server.'));
        return;
      }

      const redirectUri = `http://127.0.0.1:${address.port}/callback`;
      const authUrl = buildBrowserAuthUrl(
        config.dashboardUrl,
        redirectUri,
        state,
        options.client
      );

      timer = setTimeout(() => {
        finish(new Error('Timed out waiting for browser authorization.'));
      }, timeoutMs);

      Promise.resolve(options.openUrl(authUrl)).catch((err) => {
        finish(
          err instanceof Error
            ? err
            : new Error(`Failed to open browser: ${String(err)}`)
        );
      });
    });
  });
}
