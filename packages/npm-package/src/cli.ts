#!/usr/bin/env node
import { Command } from 'commander';
import fs from 'node:fs';
import path from 'node:path';
import pc from 'picocolors';
import { runScanPipeline } from './orchestrator';
import { defaultFileTypeRegistry } from './discovery';
import { parseDocument } from './parser';
import { logger } from './utils/logger';

const program = new Command();

program
  .name('antislop')
  .description('AI Slop Detection & Auto-Remediation Platform for Vibe-Coded Codebases')
  .version('0.1.0');

// 1. Scan Command
program
  .command('scan [path]')
  .description('Scan a workspace or file for AI slop')
  .option('-o, --output <file>', 'Output report file path (default: antislop-report.md)')
  .option('-c, --concurrency <number>', 'Number of concurrent worker threads', (val) => parseInt(val, 10))
  .option('-e, --extensions <exts...>', 'Custom file extensions to include (e.g. .ts .tsx .js)')
  .option('--ignore <patterns...>', 'Additional ignore patterns')
  .option('--max-file-size <kb>', 'Maximum file size in KB to analyze (default: 1024)', (val) => parseInt(val, 10))
  .option('--dry-run', 'Run Stage 1 discovery and file inventory without full analysis', false)
  .option('--verbose', 'Show detailed diagnostic timings and worker logs', false)
  .action(async (targetPath = '.', options) => {
    try {
      const result = await runScanPipeline({
        targetPath,
        output: options.output,
        concurrency: options.concurrency,
        includeExtensions: options.extensions,
        ignorePatterns: options.ignore,
        maxFileSizeKb: options.maxFileSize,
        dryRun: options.dryRun,
        verbose: options.verbose || options.dryRun,
      });

      if (!options.dryRun && result.discovery.totalCount > 0) {
        logger.success(`Stage 1 & 2 scan complete. ${result.totalProcessedFiles} file(s) parsed.`);
      }
    } catch (err: any) {
      logger.error(err?.message || 'Scan failed with an unknown error');
      process.exit(1);
    }
  });

// 2. AST Inspection Command
program
  .command('ast <file>')
  .description('Inspect the parsed AST tree, comments, and structure for a file')
  .option('--json', 'Output full AST as JSON', false)
  .action(async (filePath, options) => {
    try {
      const absolutePath = path.resolve(process.cwd(), filePath);
      if (!fs.existsSync(absolutePath)) {
        logger.error(`File does not exist: "${absolutePath}"`);
        process.exit(1);
      }

      const content = fs.readFileSync(absolutePath, 'utf-8');
      const ext = path.extname(absolutePath).toLowerCase();
      const category = defaultFileTypeRegistry.getCategory(ext);

      const parsed = parseDocument(content, {
        absolutePath,
        relativePath: path.relative(process.cwd(), absolutePath),
        extension: ext,
        category,
        sizeBytes: Buffer.byteLength(content),
      });

      const docs = Array.isArray(parsed) ? parsed : [parsed];

      for (const doc of docs) {
        if (options.json) {
          console.log(JSON.stringify(doc.ast, null, 2));
          continue;
        }

        console.log(pc.bold(pc.cyan('\n🌳 AntiSlop AST Viewer')));
        console.log(`  File:        ${pc.bold(filePath)}`);
        console.log(`  Kind:        ${pc.magenta(doc.kind)}`);
        console.log(`  Lines:       ${pc.yellow(doc.linesCount.toString())}`);
        console.log(`  Parse Time:  ${pc.green(doc.parseDurationMs.toString() + 'ms')}\n`);

        if (doc.kind === 'script') {
          console.log(pc.bold(pc.underline('Top-level AST Body:')));
          if (doc.ast && doc.ast.body) {
            doc.ast.body.forEach((node: any, idx: number) => {
              const startLine = node.loc?.start?.line ?? '?';
              const endLine = node.loc?.end?.line ?? '?';
              console.log(
                `  [${idx + 1}] ${pc.cyan(node.type.padEnd(28))} ${pc.dim(`(Lines ${startLine}-${endLine})`)}`
              );
            });
          }

          if (doc.comments && doc.comments.length > 0) {
            console.log(pc.bold(pc.underline('\nPreserved Comments:')));
            doc.comments.forEach((c) => {
              console.log(
                `  • Line ${pc.yellow(c.span.startLine.toString().padEnd(3))} [${c.type}]: ${pc.dim(c.value.trim())}`
              );
            });
          }
        } else if (doc.kind === 'css') {
          console.log(pc.bold(pc.underline('Extracted CSS Rules:')));
          doc.rules.forEach((rule, idx) => {
            const declsSummary = rule.declarations.map((d) => `${d.prop}: ${d.value}`).join(', ');
            console.log(
              `  [${idx + 1}] ${pc.cyan(rule.selector)} ${pc.dim(`(${rule.declarations.length} decls)`)}`
            );
            if (declsSummary) {
              console.log(`      ${pc.dim(declsSummary)}`);
            }
          });
        }
        console.log('');
      }
    } catch (err: any) {
      logger.error(err?.message || 'Failed to inspect AST');
      process.exit(1);
    }
  });

program.parseAsync(process.argv);
