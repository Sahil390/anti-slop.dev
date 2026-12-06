#!/usr/bin/env node
import path from 'node:path';
import { Command } from 'commander';
import type { OutputFormat, QualityGateConfig } from '@anti-slop/shared';
import { runScanPipeline, type PipelineResult } from './orchestrator.js';
import {
  renderAiTerminalReport,
  renderShadowTerminalReport,
  renderTerminalReport,
  renderValidationTerminalReport,
} from './reporter/terminal';
import { writeMarkdownReport } from './reporter/markdown';
import { generateJsonReport, writeJsonReport } from './reporter/json';
import { writeSarifReport } from './reporter/sarif';
import {
  generateGithubPrComment,
  upsertGithubPrComment,
} from './reporter/github-pr';
import { uploadScanReport } from './reporter/upload';
import { uploadScanToDashboard } from './reporter/uploader';
import { logger } from './utils/logger';

const program = new Command();

program
  .name('antislop')
  .description('The code quality infrastructure layer for AI-generated software')
  .version('0.3.0');

interface PipelineOutputOptions {
  format?: string;
  output?: string;
  upload?: string | boolean;
  dashboardUrl?: string;
  token?: string;
  project?: string;
  pr?: number;
  postComment?: boolean;
  repo?: string;
  githubToken?: string;
}

async function uploadPipelineResult(
  targetPath: string,
  result: PipelineResult,
  opts: PipelineOutputOptions
): Promise<void> {
  if (!opts.upload) return;

  const dashboardUrl =
    typeof opts.upload === 'string'
      ? opts.upload
      : opts.dashboardUrl || process.env.ANTISLOP_DASHBOARD_URL || 'http://localhost:3000';
  const token = opts.token || process.env.ANTISLOP_TOKEN;

  if (dashboardUrl.replace(/\/+$/, '').endsWith('/api/scans')) {
    const projectName = opts.project || path.basename(path.resolve(process.cwd(), targetPath));
    const uploadRes = await uploadScanReport(
      dashboardUrl,
      {
        project: projectName,
        slopIndex: result.score.slopIndex,
        grade: result.score.grade,
        totalFiles: result.totalProcessedFiles,
        durationMs: result.totalDurationMs,
        issueCount: result.issues.length,
        newIssuesCount: result.maintenanceImpact.newIssuesCount,
        errorCount: result.issues.filter((i) => i.severity === 'error').length,
        warningCount: result.issues.filter((i) => i.severity === 'warning').length,
        infoCount: result.issues.filter(
          (i) => i.severity === 'info' || i.severity === 'hint'
        ).length,
        fixableCount: result.metrics.fixableIssueCount,
        architectureViolations: result.metrics.architectureViolationCount ?? 0,
        estimatedDebtHours: result.maintenanceImpact.estimatedDebtHours,
        annualMaintenanceHours: result.maintenanceImpact.annualMaintenanceHours,
        aiDebtScore: result.aiAttribution.aiDebtScore,
        gatePassed: result.gateResult.passed,
        prNumber: opts.pr,
        metrics: result.metrics,
        penalties: result.score.penalties,
        topIssues: result.issues.slice(0, 25).map((i) => ({
          ruleId: i.ruleId,
          category: i.category,
          severity: i.severity,
          file: i.location.file,
          line: i.location.line,
          message: i.message,
          introducedInDiff: i.introducedInDiff,
        })),
      },
      token
    );

    if (uploadRes.ok) {
      logger.success(`Uploaded scan ${uploadRes.scanId || ''} to ${dashboardUrl}`);
    } else {
      logger.warn(`Failed to upload scan: ${uploadRes.error}`);
    }
    return;
  }

  if (!token) {
    logger.warn(
      'Skipping dashboard upload: set ANTISLOP_TOKEN or pass --token <as_live_...>.'
    );
    return;
  }

  const uploaded = await uploadScanToDashboard({
    targetPath,
    projectName: opts.project,
    dashboardUrl,
    token,
    issues: result.issues,
    totalFiles: result.totalProcessedFiles,
    durationMs: result.totalDurationMs,
    vibeScore: Number((result.score.slopIndex / 100).toFixed(4)),
    metadata: {
      slopIndex: result.score.slopIndex,
      grade: result.score.grade,
      gatePassed: result.gateResult.passed,
      aiDebtScore: result.aiAttribution.aiDebtScore,
      estimatedDebtHours: result.maintenanceImpact.estimatedDebtHours,
      annualMaintenanceHours: result.maintenanceImpact.annualMaintenanceHours,
      architectureViolations: result.metrics.architectureViolationCount ?? 0,
      newIssuesCount: result.maintenanceImpact.newIssuesCount,
      fixableCount: result.metrics.fixableIssueCount,
      ...(opts.pr ? { prNumber: opts.pr } : {}),
    },
  });

  logger.success(
    `Synced ${uploaded.issueCount} issue(s) to audit queue: ${dashboardUrl.replace(/\/+$/, '')}/dashboard/reports/${uploaded.scanRunId}`
  );
}

async function handlePipelineOutputs(
  targetPath: string,
  result: PipelineResult,
  opts: PipelineOutputOptions
) {
  const format = (opts.format || 'terminal') as OutputFormat;

  if (result.fixResult) {
    if (result.fixResult.rolledBack) {
      logger.error(
        `Auto-fix rolled back because verification failed: ${result.fixResult.verificationError}`
      );
    } else if (result.fixResult.fixesApplied > 0) {
      logger.success(
        `Applied ${result.fixResult.fixesApplied} deterministic fix(es) across ${result.fixResult.filesModified} file(s)${
          result.fixResult.verified ? ' (verified ✔)' : ''
        }.`
      );
    }
  }

  if (result.discovery.totalCount > 0 || result.shadow || result.validation || result.ai) {
    const jsonString = generateJsonReport(
      result.issues,
      result.totalProcessedFiles,
      result.totalDurationMs,
      result.score,
      result.metrics,
      targetPath,
      {
        diffScoped: result.diffScoped,
        aiAttribution: result.aiAttribution,
        maintenanceImpact: result.maintenanceImpact,
        gateResult: result.gateResult,
        ...(result.productionAnalysis ? { productionAnalysis: result.productionAnalysis } : {}),
        ...(result.validation ? { validation: result.validation } : {}),
        ...(result.shadow ? { shadow: result.shadow } : {}),
        ...(result.ai ? { ai: result.ai } : {}),
      }
    );

    if (format === 'json') {
      if (opts.output) {
        const p = writeJsonReport(jsonString, opts.output);
        logger.success(`JSON report written to ${p}`);
      } else {
        console.log(jsonString);
      }
    } else if (format === 'sarif') {
      const sarifPath = writeSarifReport(result.issues, opts.output || 'antislop.sarif');
      logger.success(`SARIF report written to ${sarifPath}`);
    } else if (format === 'github-pr') {
      const commentBody = generateGithubPrComment({
        score: result.score,
        metrics: result.metrics,
        issues: result.issues,
        aiAttribution: result.aiAttribution,
        maintenanceImpact: result.maintenanceImpact,
        gateResult: result.gateResult,
        totalFiles: result.totalProcessedFiles,
        durationMs: result.totalDurationMs,
        diffScoped: result.diffScoped,
      });
      if (opts.output) {
        const p = writeMarkdownReport(
          result.issues,
          opts.output,
          result.totalProcessedFiles,
          result.totalDurationMs,
          result.score,
          result.metrics
        );
        logger.success(`Report written to ${p}`);
      } else {
        console.log(commentBody);
      }
    } else {
      renderTerminalReport(
        result.issues,
        result.totalProcessedFiles,
        result.totalDurationMs,
        result.score,
        result.metrics
      );

      if (
        result.productionAnalysis &&
        (!result.productionAnalysis.complete ||
          result.productionAnalysis.incompleteFiles.length > 0)
      ) {
        logger.warn(
          `Incomplete analysis on ${result.productionAnalysis.incompleteFiles.length} file(s): ${result.productionAnalysis.incompleteFiles
            .map((f) => `${f.file} [${f.reason}]`)
            .join(', ')}`
        );
      }

      if (result.validation) {
        renderValidationTerminalReport(result.validation);
      }

      if (result.shadow) {
        renderShadowTerminalReport(result.shadow);
      }

      if (result.ai) {
        renderAiTerminalReport(result.ai);
      }

      if (format === 'markdown' || opts.output) {
        const outputPath = opts.output || 'antislop-report.md';
        const reportPath = writeMarkdownReport(
          result.issues,
          outputPath,
          result.totalProcessedFiles,
          result.totalDurationMs,
          result.score,
          result.metrics
        );
        logger.success(`Report written to ${reportPath}`);
      }
    }

    if (opts.postComment) {
      const repo = opts.repo || process.env.GITHUB_REPOSITORY;
      const prNumber =
        opts.pr ||
        (process.env.GITHUB_PR_NUMBER ? parseInt(process.env.GITHUB_PR_NUMBER, 10) : undefined);
      const token = opts.githubToken || process.env.GITHUB_TOKEN;

      if (!repo || !prNumber || !token) {
        logger.warn(
          'Skipping PR comment upload: require --repo (or GITHUB_REPOSITORY), --pr (or GITHUB_PR_NUMBER), and --github-token (or GITHUB_TOKEN).'
        );
      } else {
        const body = generateGithubPrComment({
          score: result.score,
          metrics: result.metrics,
          issues: result.issues,
          aiAttribution: result.aiAttribution,
          maintenanceImpact: result.maintenanceImpact,
          gateResult: result.gateResult,
          totalFiles: result.totalProcessedFiles,
          durationMs: result.totalDurationMs,
          diffScoped: result.diffScoped,
        });
        const commentRes = await upsertGithubPrComment({ repo, prNumber, token, body });
        if (commentRes.ok) {
          logger.success(`GitHub PR comment ${commentRes.action}: ${commentRes.commentUrl}`);
        } else {
          logger.warn(`Failed to post GitHub PR comment: ${commentRes.error}`);
        }
      }
    }

    await uploadPipelineResult(targetPath, result, opts);
  }
}

program
  .command('scan [path]')
  .description('Scan a workspace or file for AI slop, security risks, and architecture issues')
  .option('-o, --output <file>', 'Output report file path')
  .option('-f, --format <format>', 'Output format: terminal | markdown | json | sarif | github-pr', 'terminal')
  .option('--fix', 'Apply deterministic AST fixes in place (0 AI calls)', false)
  .option('--verify', 'Run project verifyCommands after --fix and roll back on failure', false)
  .option('--base <ref>', 'Git base ref for diff-aware PR debt attribution (e.g. origin/main)')
  .option('--head <ref>', 'Git head ref (default: HEAD)', 'HEAD')
  .option('--diff-only', 'Restrict output and gates to changes introduced in the git diff', false)
  .option('--config <file>', 'Path to .antislop.json config')
  .option('-c, --concurrency <number>', 'Number of concurrent worker threads', (val) => parseInt(val, 10))
  .option('-e, --extensions <exts...>', 'Custom file extensions to include')
  .option('--ignore <patterns...>', 'Additional ignore patterns')
  .option('--max-file-size <kb>', 'Maximum file size in KB to analyze (default: 1024)', (val) => parseInt(val, 10))
  .option('--upload [url]', 'Upload scan results to AntiSlop dashboard (defaults to ANTISLOP_DASHBOARD_URL or http://localhost:3000)')
  .option('--dashboard-url <url>', 'Dashboard base URL when using --upload without an inline URL')
  .option('--token <token>', 'Dashboard sync token (prefer ANTISLOP_TOKEN env var to avoid shell history)')
  .option('--project <name>', 'Project name for uploaded dashboard scan')
  .option('--fail-on-error', 'Exit non-zero if error-severity issues are found', false)
  .option('--validate', 'Run opt-in local code validation before slop scanning (requires --authorize-validation)', false)
  .option('--authorize-validation', 'Explicitly authorize execution of project-local validation commands', false)
  .option('--validate-cmd <cmds...>', 'Explicit project-local validation command(s) to execute')
  .option('--validate-timeout <ms>', 'Validation command timeout in milliseconds (default: 30000)', (val) => parseInt(val, 10))
  .option('--ai', 'Run opt-in Gemini AI hotspot audit using extension skills (requires --ai-consent; offline default)', false)
  .option('--ai-consent', 'Explicitly consent to sending hotspot source code to Google Gemini', false)
  .option('--ai-skills <skills...>', 'Extension AI skills to run ("unified", "all", or skill names)')
  .option('--ai-category <category>', 'Run extension AI skills matching a category (e.g. Security, ChatGPT, UI)')
  .option('--ai-model <model>', 'Gemini model ID resolved via extension model matrix (default: gemini-3.8-flash)')
  .option('--ai-max-files <count>', 'Maximum local hotspot files sent to Gemini (default: 5)', (val) => parseInt(val, 10))
  .option('--shadow', 'Run experimental declarative rules in isolated shadow mode', false)
  .option('--shadow-pack <file>', 'Path to custom declarative shadow rule pack JSON')
  .option('--dry-run', 'Run Stage 1 discovery without full analysis', false)
  .option('--verbose', 'Show detailed diagnostic timings and worker logs', false)
  .action(async (targetPath = '.', options) => {
    try {
      const uploadUrl =
        typeof options.upload === 'string' ? options.upload : options.dashboardUrl;
      const result = await runScanPipeline({
        targetPath,
        output: options.output,
        format: options.format,
        fix: Boolean(options.fix),
        verify: Boolean(options.verify),
        baseRef: options.base,
        headRef: options.head,
        diffOnly: Boolean(options.diffOnly),
        configPath: options.config,
        concurrency: options.concurrency,
        includeExtensions: options.extensions,
        ignorePatterns: options.ignore,
        maxFileSizeKb: options.maxFileSize,
        uploadUrl,
        apiToken: options.token,
        projectName: options.project,
        validate: Boolean(options.validate),
        authorizeCommands: Boolean(options.authorizeValidation),
        validateCommands: options.validateCmd,
        validateTimeoutMs: options.validateTimeout,
        ai: Boolean(options.ai),
        aiConsent: Boolean(options.aiConsent),
        aiSkills: options.aiSkills,
        aiCategory: options.aiCategory,
        aiModel: options.aiModel,
        aiMaxFiles: options.aiMaxFiles,
        shadow: Boolean(options.shadow),
        shadowPackPath: options.shadowPack,
        dryRun: options.dryRun,
        verbose: options.verbose || options.dryRun,
      });

      if (options.dryRun) return;
      await handlePipelineOutputs(targetPath, result, options);

      if (options.failOnError && result.issues.some((i) => i.severity === 'error')) {
        process.exit(1);
      }
    } catch (err: any) {
      logger.error(err?.message || 'Scan failed with an unknown error');
      process.exit(1);
    }
  });

program
  .command('pr [path]')
  .description('Run diff-aware PR analysis, quantify AI debt impact, and post sticky GitHub PR comment')
  .option('--base <ref>', 'Git base ref (e.g. origin/main)', 'origin/main')
  .option('--head <ref>', 'Git head ref', 'HEAD')
  .option('--diff-only', 'Scope findings to PR diff lines only', true)
  .option('--post-comment', 'Post/update sticky AntiSlop report on GitHub PR', false)
  .option('--repo <owner/repo>', 'GitHub repository slug')
  .option('--pr <number>', 'GitHub Pull Request number', (val) => parseInt(val, 10))
  .option('--github-token <token>', 'GitHub API token (defaults to GITHUB_TOKEN)')
  .option('--enforce-gate', 'Exit with code 1 if CI/CD quality gate fails', true)
  .option('-f, --format <format>', 'Output format: github-pr | json | sarif | terminal', 'github-pr')
  .option('-o, --output <file>', 'Write report to file')
  .option('--upload [url]', 'Upload PR scan telemetry to AntiSlop dashboard')
  .option('--dashboard-url <url>', 'Dashboard base URL when using --upload without an inline URL')
  .option('--token <token>', 'Dashboard API token (defaults to ANTISLOP_TOKEN)')
  .option('--project <name>', 'Project name for dashboard')
  .action(async (targetPath = '.', options) => {
    try {
      const uploadUrl =
        typeof options.upload === 'string' ? options.upload : options.dashboardUrl;
      const result = await runScanPipeline({
        targetPath,
        baseRef: options.base,
        headRef: options.head,
        diffOnly: Boolean(options.diffOnly),
        format: options.format,
        output: options.output,
        enforceGate: Boolean(options.enforceGate),
        postPrComment: Boolean(options.postComment),
        githubRepo: options.repo,
        prNumber: options.pr,
        githubToken: options.githubToken,
        uploadUrl,
        apiToken: options.token,
        projectName: options.project,
      });

      await handlePipelineOutputs(targetPath, result, options);

      if (options.enforceGate && !result.gateResult.passed) {
        logger.error('Quality gate BLOCKED this PR.');
        process.exit(1);
      }
    } catch (err: any) {
      logger.error(err?.message || 'PR analysis failed');
      process.exit(1);
    }
  });

program
  .command('gate [path]')
  .description('Enforce CI/CD quality gates (.antislop.json or CLI thresholds)')
  .option('--max-slop-index <n>', 'Maximum allowed Slop Index (0-100)', (v) => parseInt(v, 10))
  .option('--max-new-errors <n>', 'Maximum allowed error-severity issues', (v) => parseInt(v, 10))
  .option('--max-debt-hours <n>', 'Maximum allowed estimated debt hours', (v) => parseFloat(v))
  .option('--base <ref>', 'Optional git base ref for diff scoping')
  .option('--config <file>', 'Path to .antislop.json config')
  .option('--upload [url]', 'Upload gate result to AntiSlop dashboard')
  .option('--dashboard-url <url>', 'Dashboard base URL when using --upload without an inline URL')
  .option('--token <token>', 'Dashboard API token (defaults to ANTISLOP_TOKEN)')
  .option('--project <name>', 'Project name for dashboard')
  .action(async (targetPath = '.', options) => {
    try {
      const gateOverrides: QualityGateConfig = {};
      if (options.maxSlopIndex !== undefined) gateOverrides.maxSlopIndex = options.maxSlopIndex;
      if (options.maxNewErrors !== undefined) gateOverrides.maxNewErrors = options.maxNewErrors;
      if (options.maxDebtHours !== undefined) gateOverrides.maxMaintenanceHours = options.maxDebtHours;

      const uploadUrl =
        typeof options.upload === 'string' ? options.upload : options.dashboardUrl;
      const result = await runScanPipeline({
        targetPath,
        baseRef: options.base,
        diffOnly: Boolean(options.base),
        configPath: options.config,
        enforceGate: true,
        gateOverrides,
        uploadUrl,
        apiToken: options.token,
        projectName: options.project,
      });

      await handlePipelineOutputs(targetPath, result, {
        format: 'terminal',
        upload: options.upload,
        dashboardUrl: options.dashboardUrl,
        token: options.token,
        project: options.project,
      });

      for (const check of result.gateResult.checks) {
        const prefix = check.passed ? 'PASS' : 'FAIL';
        console.log(`  [${prefix}] ${check.name}: ${check.actual} (threshold ${check.threshold})`);
      }

      if (!result.gateResult.passed) {
        logger.error('CI/CD Quality Gate failed.');
        process.exit(1);
      }
      logger.success('CI/CD Quality Gate passed.');
    } catch (err: any) {
      logger.error(err?.message || 'Quality gate failed');
      process.exit(1);
    }
  });

program.parseAsync(process.argv);
