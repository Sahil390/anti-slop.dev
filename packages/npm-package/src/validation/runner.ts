import { spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';

export const DEFAULT_VALIDATION_TIMEOUT_MS = 30_000;
export const DEFAULT_MAX_OUTPUT_BYTES = 1024 * 1024; // 1 MiB per stream

export interface CommandExecutionOptions {
  readonly cwd: string;
  readonly timeoutMs?: number;
  readonly maxBufferBytes?: number;
  readonly args?: readonly string[];
  readonly input?: string;
  readonly displayCommand?: string;
}

export interface CommandExecutionResult {
  readonly command: string;
  readonly cwd: string;
  readonly passed: boolean;
  readonly exitCode: number | null;
  readonly signal: string | null;
  readonly timedOut: boolean;
  readonly durationMs: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly spawnError?: string;
}

/**
 * Execute a project-local command synchronously with captured stdout, stderr,
 * exit code, signal, and timeout handling. Never triggers automatic dependency installation.
 */
export function executeLocalCommand(
  command: string,
  options: CommandExecutionOptions
): CommandExecutionResult {
  const timeoutMs =
    typeof options.timeoutMs === 'number' && options.timeoutMs > 0
      ? options.timeoutMs
      : DEFAULT_VALIDATION_TIMEOUT_MS;
  const maxBuffer =
    typeof options.maxBufferBytes === 'number' && options.maxBufferBytes > 0
      ? options.maxBufferBytes
      : DEFAULT_MAX_OUTPUT_BYTES;

  const start = performance.now();
  const baseSpawnOptions = {
    cwd: options.cwd,
    encoding: 'utf-8' as const,
    timeout: timeoutMs,
    maxBuffer,
    windowsHide: true,
    env: process.env,
    ...(options.input !== undefined ? { input: options.input } : {}),
  };
  const res =
    options.args !== undefined
      ? spawnSync(command, [...options.args], {
          ...baseSpawnOptions,
          shell: false,
        })
      : spawnSync(command, {
          ...baseSpawnOptions,
          shell: true,
        });
  const durationMs = Math.round(performance.now() - start);

  const errCode = (res.error as NodeJS.ErrnoException | undefined)?.code;
  const timedOut = errCode === 'ETIMEDOUT' || (res.status === null && res.signal === 'SIGTERM');
  const stdout = typeof res.stdout === 'string' ? res.stdout : '';
  const stderr = typeof res.stderr === 'string' ? res.stderr : '';
  const exitCode = typeof res.status === 'number' ? res.status : null;
  const signal = res.signal ?? null;
  const spawnError =
    res.error && !timedOut ? res.error.message || String(res.error) : undefined;
  const passed = exitCode === 0 && !timedOut && !res.error;

  return {
    command: options.displayCommand ?? command,
    cwd: options.cwd,
    passed,
    exitCode,
    signal,
    timedOut,
    durationMs,
    stdout,
    stderr,
    ...(spawnError ? { spawnError } : {}),
  };
}
