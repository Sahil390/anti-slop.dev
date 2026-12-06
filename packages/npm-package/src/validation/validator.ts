import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import type { AntiSlopProjectConfig } from '@anti-slop/shared';
import { IgnoreManager } from '../discovery/ignore-rules';
import {
  DEFAULT_VALIDATION_TIMEOUT_MS,
  executeLocalCommand,
  type CommandExecutionResult,
} from './runner';
import {
  translateCommandOutput,
  type TranslatedValidationDiagnostic,
} from './translator';

export interface CodeValidationCommandResult {
  readonly command: string;
  readonly cwd: string;
  readonly passed: boolean;
  readonly exitCode: number | null;
  readonly signal: string | null;
  readonly timedOut: boolean;
  readonly durationMs: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly diagnostics: readonly TranslatedValidationDiagnostic[];
  readonly spawnError?: string;
}

export interface CodeValidationReport {
  readonly authorized: boolean;
  readonly passed: boolean;
  readonly totalCommands: number;
  readonly passedCommands: number;
  readonly failedCommands: number;
  readonly timedOutCommands: number;
  readonly durationMs: number;
  readonly results: readonly CodeValidationCommandResult[];
  readonly diagnostics: readonly TranslatedValidationDiagnostic[];
}

export interface RunCodeValidationOptions {
  readonly targetPath: string;
  readonly projectConfig?: AntiSlopProjectConfig;
  readonly authorized?: boolean;
  readonly commands?: readonly string[];
  readonly timeoutMs?: number;
}

const DISALLOWED_INSTALL_COMMAND =
  /^\s*(?:npm\s+(?:i|install|ci)\b|pnpm\s+(?:i|install|add)\b|yarn\s+(?:install|add)\b|bun\s+(?:i|install|add)\b)/i;

const JS_SYNTAX_CHECK_EXTENSIONS = new Set(['.js', '.mjs', '.cjs']);

function assertNoAutoInstallCommand(command: string): void {
  if (DISALLOWED_INSTALL_COMMAND.test(command)) {
    throw new Error(
      `Refusing to run package-installation command "${command}". AntiSlop never installs dependencies automatically.`
    );
  }
}

function findLocalTscBinary(startDir: string): string | null {
  let curr = startDir;
  for (let depth = 0; depth < 12; depth++) {
    const candidate = path.join(curr, 'node_modules', 'typescript', 'bin', 'tsc');
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
    const parent = path.dirname(curr);
    if (parent === curr) break;
    curr = parent;
  }
  return null;
}

function findNearestTsConfig(startDir: string): string | null {
  let curr = startDir;
  for (let depth = 0; depth < 8; depth++) {
    const candidate = path.join(curr, 'tsconfig.json');
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
    // Stop walking upward at a package boundary if a package.json exists without tsconfig
    if (fs.existsSync(path.join(curr, 'package.json'))) {
      break;
    }
    const parent = path.dirname(curr);
    if (parent === curr) break;
    curr = parent;
  }
  return null;
}

function collectLocalJsFiles(rootDir: string, limit: number = 25): string[] {
  const results: string[] = [];
  const ignoreMgr = new IgnoreManager();
  ignoreMgr.loadIgnoreFiles(rootDir);

  const walk = (dir: string) => {
    if (results.length >= limit) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (results.length >= limit) break;
      const fullPath = path.join(dir, entry.name);
      const relPath = path.relative(rootDir, fullPath).replace(/\\/g, '/');
      if (ignoreMgr.isIgnored(entry.isDirectory() ? `${relPath}/` : relPath)) {
        continue;
      }
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (
        entry.isFile() &&
        JS_SYNTAX_CHECK_EXTENSIONS.has(path.extname(entry.name).toLowerCase())
      ) {
        results.push(fullPath);
      }
    }
  };

  walk(rootDir);
  return results;
}

/**
 * Deterministically resolve project-local validation commands without installing dependencies.
 */
export function resolveValidationCommands(
  resolvedTarget: string,
  projectConfig?: AntiSlopProjectConfig,
  explicitCommands?: readonly string[]
): { cwd: string; commands: string[] } {
  const isFileTarget =
    fs.existsSync(resolvedTarget) && fs.statSync(resolvedTarget).isFile();
  const baseDir = isFileTarget ? path.dirname(resolvedTarget) : resolvedTarget;

  if (explicitCommands && explicitCommands.length > 0) {
    const cmds = explicitCommands.map((c) => c.trim()).filter((c) => c.length > 0);
    for (const cmd of cmds) {
      assertNoAutoInstallCommand(cmd);
    }
    return { cwd: baseDir, commands: cmds };
  }

  if (projectConfig?.verifyCommands && projectConfig.verifyCommands.length > 0) {
    for (const cmd of projectConfig.verifyCommands) {
      assertNoAutoInstallCommand(cmd);
    }
    return { cwd: baseDir, commands: [...projectConfig.verifyCommands] };
  }

  const commands: string[] = [];
  const tsconfigPath = findNearestTsConfig(baseDir);
  const localTsc = findLocalTscBinary(baseDir);
  if (tsconfigPath && localTsc) {
    commands.push(
      `"${process.execPath}" "${localTsc}" --noEmit --pretty false -p "${tsconfigPath}"`
    );
  }

  const pkgJsonPath = path.join(baseDir, 'package.json');
  if (fs.existsSync(pkgJsonPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf-8')) as {
        scripts?: Record<string, string>;
      };
      const scripts = pkg.scripts;
      if (scripts && typeof scripts === 'object') {
        const hasLocalTscCheck = Boolean(tsconfigPath && localTsc);
        if (typeof scripts.typecheck === 'string' && !hasLocalTscCheck) {
          commands.push('npm run typecheck');
        } else if (typeof scripts.check === 'string' && !hasLocalTscCheck) {
          commands.push('npm run check');
        } else if (typeof scripts.build === 'string' && commands.length === 0) {
          commands.push('npm run build');
        }
        if (
          typeof scripts.test === 'string' &&
          !/no test specified/i.test(scripts.test)
        ) {
          commands.push('npm test');
        }
      }
    } catch {
      // Ignore malformed package.json
    }
  }

  if (commands.length === 0) {
    const jsFiles = isFileTarget
      ? JS_SYNTAX_CHECK_EXTENSIONS.has(path.extname(resolvedTarget).toLowerCase())
        ? [resolvedTarget]
        : []
      : collectLocalJsFiles(baseDir);
    for (const file of jsFiles) {
      commands.push(`"${process.execPath}" --check "${file}"`);
    }
  }

  return { cwd: baseDir, commands };
}

/**
 * Run opt-in project-local code validation commands BEFORE offline slop scanning.
 * Requires explicit authorization before spawning any local command.
 */
export function runCodeValidation(
  options: RunCodeValidationOptions
): CodeValidationReport {
  if (options.authorized !== true) {
    throw new Error(
      'Code validation requires explicit authorization before executing project commands (pass --authorize-validation or authorizeCommands: true).'
    );
  }

  const resolvedTarget = path.resolve(process.cwd(), options.targetPath || '.');
  const { cwd, commands } = resolveValidationCommands(
    resolvedTarget,
    options.projectConfig,
    options.commands
  );

  const timeoutMs = options.timeoutMs ?? DEFAULT_VALIDATION_TIMEOUT_MS;
  const start = performance.now();
  const results: CodeValidationCommandResult[] = [];
  const allDiagnostics: TranslatedValidationDiagnostic[] = [];
  let passedCommands = 0;
  let failedCommands = 0;
  let timedOutCommands = 0;

  for (const cmd of commands) {
    assertNoAutoInstallCommand(cmd);
    const execRes: CommandExecutionResult = executeLocalCommand(cmd, {
      cwd,
      timeoutMs,
    });
    const diagnostics = translateCommandOutput(execRes);

    if (execRes.passed) {
      passedCommands++;
    } else {
      failedCommands++;
      if (execRes.timedOut) {
        timedOutCommands++;
      }
    }

    for (const d of diagnostics) {
      allDiagnostics.push(d);
    }

    results.push({
      ...execRes,
      diagnostics,
    });
  }

  return {
    authorized: true,
    passed: failedCommands === 0,
    totalCommands: commands.length,
    passedCommands,
    failedCommands,
    timedOutCommands,
    durationMs: Math.round(performance.now() - start),
    results,
    diagnostics: allDiagnostics,
  };
}
