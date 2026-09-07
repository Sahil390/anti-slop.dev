import { parse, ParserPlugin } from '@babel/parser';
import { performance } from 'node:perf_hooks';
import {
  CommentNode,
  LanguageCategory,
  ParsedScriptDocument,
  ParseError,
  SourceLocator,
} from '@anti-slop/shared';

export interface ScriptParserOptions {
  filePath: string;
  relativePath?: string;
  category: LanguageCategory;
}

/**
 * High-performance JavaScript / TypeScript / JSX / TSX AST parser with location and comment preservation.
 */
export function parseScript(
  code: string,
  options: ScriptParserOptions
): ParsedScriptDocument {
  const startTime = performance.now();
  const locator = new SourceLocator(code);
  const plugins: ParserPlugin[] = [
    'classProperties',
    'classPrivateProperties',
    'classPrivateMethods',
    'dynamicImport',
    'exportDefaultFrom',
    'exportNamespaceFrom',
    'topLevelAwait',
    'importMeta',
  ];

  // Configure TypeScript and JSX plugins based on file category
  const isTs =
    options.category === 'typescript' ||
    options.category === 'tsx' ||
    options.filePath.endsWith('.ts') ||
    options.filePath.endsWith('.tsx') ||
    options.filePath.endsWith('.mts') ||
    options.filePath.endsWith('.cts');

  const isJsx =
    options.category === 'jsx' ||
    options.category === 'tsx' ||
    options.filePath.endsWith('.jsx') ||
    options.filePath.endsWith('.tsx');

  if (isTs) {
    plugins.push(['typescript', { dts: options.filePath.endsWith('.d.ts') }]);
  }

  if (isJsx) {
    plugins.push('jsx');
  }

  // Decorators support
  plugins.push('decorators-legacy');

  let ast: any = null;
  const errors: ParseError[] = [];
  const comments: CommentNode[] = [];

  try {
    ast = parse(code, {
      sourceType: 'unambiguous',
      sourceFilename: options.filePath,
      plugins,
      tokens: false,
      ranges: true,
      errorRecovery: true,
      attachComment: true,
    });

    // Extract comments with standardized source spans
    if (ast.comments && Array.isArray(ast.comments)) {
      for (const c of ast.comments) {
        const start = c.start ?? 0;
        const end = c.end ?? 0;
        const span = locator.getSpan(start, end);

        comments.push({
          type: c.type === 'CommentLine' ? 'line' : 'block',
          value: c.value,
          span,
        });
      }
    }

    // Capture any recovered parser errors
    if (ast.errors && Array.isArray(ast.errors)) {
      for (const err of ast.errors) {
        errors.push({
          message: err.message,
          line: err.loc?.line ?? 1,
          column: err.loc?.column ?? 0,
          index: err.pos,
        });
      }
    }
  } catch (err: any) {
    // Fatal syntax error
    errors.push({
      message: err.message || 'Syntax parse error',
      line: err.loc?.line ?? 1,
      column: err.loc?.column ?? 0,
      index: err.pos,
    });

    // Create a minimal empty AST program node for resilience
    ast = {
      type: 'Program',
      body: [],
      directives: [],
      sourceType: 'module',
      start: 0,
      end: code.length,
      loc: {
        start: { line: 1, column: 0 },
        end: locator.getLineAndColumn(code.length),
      },
    };
  }

  const parseDurationMs = Math.round(performance.now() - startTime);

  return {
    kind: 'script',
    filePath: options.filePath,
    relativePath: options.relativePath || options.filePath,
    category: options.category,
    code,
    ast,
    comments,
    linesCount: locator.lineCount,
    parseDurationMs,
    errors: errors.length > 0 ? errors : undefined,
  };
}
