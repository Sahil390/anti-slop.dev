'use strict';

const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const packageRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(packageRoot, '..', '..');
const extensionSrcDir = path.join(repoRoot, 'vscode-extension', 'src');
const outDir = path.join(packageRoot, 'dist', 'extension-ai');
const adapterDistBase = path.join(packageRoot, 'dist', 'ai', 'vscode-adapter');

const RELATIVE_AI_MODULES = [
  'models.ts',
  'gemini-client.ts',
  'skills/base-skill.ts',
  'skills/unified-skill.ts',
  'skills/chatgpt-slop-skill.ts',
  'skills/claude-slop-skill.ts',
  'skills/copilot-slop-skill.ts',
  'skills/security-skill.ts',
  'skills/architecture-skill.ts',
  'skills/ui-skill.ts',
  'skills/skill-manager.ts',
  'skills/index.ts',
];

function computeAdapterSpecifier(sourceFilePath) {
  const relFromSrc = path.relative(extensionSrcDir, sourceFilePath);
  const emittedJsDir = path.dirname(path.join(outDir, relFromSrc));
  let spec = path.relative(emittedJsDir, adapterDistBase).replace(/\\/g, '/');
  if (!spec.startsWith('.')) {
    spec = `./${spec}`;
  }
  return spec;
}

function createVscodeRewriteTransformer(context) {
  return (sourceFile) => {
    const adapterSpec = computeAdapterSpecifier(sourceFile.fileName);

    const visit = (node) => {
      if (
        ts.isImportDeclaration(node) &&
        ts.isStringLiteral(node.moduleSpecifier) &&
        node.moduleSpecifier.text === 'vscode'
      ) {
        return ts.factory.updateImportDeclaration(
          node,
          node.modifiers,
          node.importClause,
          ts.factory.createStringLiteral(adapterSpec),
          node.assertClause
        );
      }

      if (
        ts.isExportDeclaration(node) &&
        node.moduleSpecifier &&
        ts.isStringLiteral(node.moduleSpecifier) &&
        node.moduleSpecifier.text === 'vscode'
      ) {
        return ts.factory.updateExportDeclaration(
          node,
          node.modifiers,
          node.isTypeOnly,
          node.exportClause,
          ts.factory.createStringLiteral(adapterSpec),
          node.assertClause
        );
      }

      return ts.visitEachChild(node, visit, context);
    };

    return ts.visitNode(sourceFile, visit);
  };
}

function main() {
  if (!fs.existsSync(extensionSrcDir)) {
    throw new Error(`Missing vscode-extension source directory: ${extensionSrcDir}`);
  }

  const rootFiles = RELATIVE_AI_MODULES.map((rel) => {
    const abs = path.join(extensionSrcDir, rel);
    if (!fs.existsSync(abs)) {
      throw new Error(`Expected extension AI module not found: ${abs}`);
    }
    return abs;
  });

  const hasVscodeTypes =
    fs.existsSync(path.join(repoRoot, 'node_modules', '@types', 'vscode')) ||
    fs.existsSync(path.join(packageRoot, 'node_modules', '@types', 'vscode'));

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  const compilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS,
    moduleResolution: ts.ModuleResolutionKind.NodeJs,
    esModuleInterop: true,
    strict: true,
    skipLibCheck: true,
    declaration: true,
    sourceMap: true,
    forceConsistentCasingInFileNames: true,
    rootDir: extensionSrcDir,
    outDir,
    lib: ['lib.es2022.d.ts'],
    types: hasVscodeTypes ? ['node', 'vscode'] : ['node'],
  };

  const program = ts.createProgram(rootFiles, compilerOptions);
  const emitResult = program.emit(undefined, undefined, undefined, undefined, {
    before: [createVscodeRewriteTransformer],
    afterDeclarations: [createVscodeRewriteTransformer],
  });

  const allDiagnostics = ts
    .getPreEmitDiagnostics(program)
    .concat(emitResult.diagnostics);

  const errorDiagnostics = allDiagnostics.filter(
    (d) => d.category === ts.DiagnosticCategory.Error
  );

  if (errorDiagnostics.length > 0) {
    const formatted = ts.formatDiagnosticsWithColorAndContext(errorDiagnostics, {
      getCurrentDirectory: () => packageRoot,
      getCanonicalFileName: (f) => f,
      getNewLine: () => '\n',
    });
    console.error(formatted);
    process.exit(1);
  }

  if (emitResult.emitSkipped) {
    throw new Error('Extension AI emit was skipped.');
  }

  const geminiClientJsPath = path.join(outDir, 'gemini-client.js');
  let geminiClientJs = fs.readFileSync(geminiClientJsPath, 'utf-8');
  const cancellationAnchor = '        const onRetryNotice = opts.onRetryNotice;';
  if (!geminiClientJs.includes(cancellationAnchor)) {
    throw new Error('Unable to add Gemini cancellation support: retry implementation changed.');
  }
  function replaceRequiredOnce(source, before, after, label) {
    const first = source.indexOf(before);
    if (first < 0) {
      throw new Error(`Unable to inject Gemini cancellation: missing ${label} anchor.`);
    }
    if (source.indexOf(before, first + before.length) >= 0) {
      throw new Error(`Unable to inject Gemini cancellation: ambiguous ${label} anchor.`);
    }
    return source.slice(0, first) + after + source.slice(first + before.length);
  }

  geminiClientJs = replaceRequiredOnce(
    geminiClientJs,
    cancellationAnchor,
    `${cancellationAnchor}\n        const requestAbortSignal = opts.abortSignal;\n        const requestTimeoutMs = typeof opts.requestTimeoutMs === 'number' && opts.requestTimeoutMs > 0 ? opts.requestTimeoutMs : 60000;\n        const waitForRetry = (ms) => new Promise((resolve, reject) => {\n            const timer = setTimeout(() => {\n                requestAbortSignal?.removeEventListener('abort', onAbort);\n                resolve();\n            }, ms);\n            const onAbort = () => {\n                clearTimeout(timer);\n                requestAbortSignal?.removeEventListener('abort', onAbort);\n                reject(new Error('AI file request exceeded the 90 second deadline.'));\n            };\n            if (requestAbortSignal?.aborted) {\n                onAbort();\n            } else {\n                requestAbortSignal?.addEventListener('abort', onAbort, { once: true });\n            }\n        });`,
    'retry options'
  );
  geminiClientJs = replaceRequiredOnce(geminiClientJs,
    '            await new Promise((resolve) => setTimeout(resolve, minSpacingMs - timeSinceLast));',
    '            await waitForRetry(minSpacingMs - timeSinceLast);',
    'request spacing'
  );
  geminiClientJs = replaceRequiredOnce(geminiClientJs,
    '            await new Promise((resolve) => setTimeout(resolve, 1200));',
    '            await waitForRetry(1200);',
    'fallback delay'
  );
  geminiClientJs = replaceRequiredOnce(geminiClientJs,
    '            await new Promise((resolve) => setTimeout(resolve, delayMs));',
    '            await waitForRetry(delayMs);',
    'backoff delay'
  );
  geminiClientJs = replaceRequiredOnce(geminiClientJs,
    "                    ...(useJson\n                        ? { config: { responseMimeType: 'application/json' } }\n                        : {}),",
    "                    ...(useJson || requestAbortSignal || requestTimeoutMs\n                        ? { config: {\n                            ...(useJson ? { responseMimeType: 'application/json' } : {}),\n                            ...(requestAbortSignal ? { abortSignal: requestAbortSignal } : {}),\n                            ...(requestTimeoutMs ? { httpOptions: { timeout: requestTimeoutMs } } : {}),\n                        } }\n                        : {}),",
    'generate config'
  );
  geminiClientJs = replaceRequiredOnce(geminiClientJs,
    '                return (response.text ||',
    '                this.activeModelName = currentModel;\n                return (response.text ||',
    'successful response'
  );
  geminiClientJs = replaceRequiredOnce(geminiClientJs,
    '                const message = err?.message || String(err);',
    "                const message = err?.message || String(err);\n                if (requestAbortSignal?.aborted) {\n                    throw new Error('AI file request exceeded the 90 second deadline.');\n                }",
    'retry error'
  );
  fs.writeFileSync(geminiClientJsPath, geminiClientJs, 'utf-8');

  const extensionSource = fs.readFileSync(path.join(extensionSrcDir, 'extension.ts'), 'utf-8').replace(/\r\n/g, '\n');
  const promptStart = 'const prompt = `You are a senior software engineer fixing concrete code quality and static analysis findings.';
  const promptStartIndex = extensionSource.indexOf(promptStart);
  if (promptStartIndex < 0) {
    throw new Error('Unable to reuse teammate refactor prompt: anchor changed in vscode-extension source.');
  }
  const promptEndIndex = extensionSource.indexOf('`;\n\n                const raw =', promptStartIndex);
  if (promptEndIndex < 0) {
    throw new Error('Unable to reuse teammate refactor prompt: closing template anchor changed.');
  }
  const promptTemplate = extensionSource.slice(promptStartIndex + 'const prompt = '.length, promptEndIndex + 1);
  const refactorPromptPath = path.join(packageRoot, 'dist', 'ai', 'refactor-prompt.json');
  fs.mkdirSync(path.dirname(refactorPromptPath), { recursive: true });
  fs.writeFileSync(
    refactorPromptPath,
    JSON.stringify({ template: promptTemplate.slice(1, -1) }, null, 2),
    'utf-8'
  );

  // Guard: ensure no unadapted `require("vscode")` leaked into compiled JS outputs
  for (const rel of RELATIVE_AI_MODULES) {
    const jsPath = path.join(outDir, rel.replace(/\.ts$/, '.js'));
    if (!fs.existsSync(jsPath)) {
      throw new Error(`Compiled extension AI file missing: ${jsPath}`);
    }
    const code = fs.readFileSync(jsPath, 'utf-8');
    if (/\brequire\s*\(\s*['"]vscode['"]\s*\)/.test(code)) {
      throw new Error(`Unadapted require("vscode") found in ${jsPath}`);
    }
  }

  // Emit static relative JSON require wrappers in dist/knowledge/bundled-assets.js
  // so bundlers such as esbuild inline rule-pack JSON assets into standalone bundles.
  const bundledAssetsPath = path.join(packageRoot, 'dist', 'knowledge', 'bundled-assets.js');
  fs.mkdirSync(path.dirname(bundledAssetsPath), { recursive: true });
  fs.writeFileSync(
    bundledAssetsPath,
    [
      "'use strict';",
      "Object.defineProperty(exports, '__esModule', { value: true });",
      'exports.getBundledContextualRulePackData = function getBundledContextualRulePackData() {',
      "  return require('../rules/contextual-kb004.json');",
      '};',
      'exports.getBundledStructuralRulePackData = function getBundledStructuralRulePackData() {',
      "  return require('../rules/structural-v0.2.json');",
      '};',
      '',
    ].join('\n'),
    'utf-8'
  );
}

main();
