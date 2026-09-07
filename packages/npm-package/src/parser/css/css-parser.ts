import postcss, { Root, Rule, Declaration } from 'postcss';
import { performance } from 'node:perf_hooks';
import {
  CssDeclaration,
  CssRuleNode,
  ParsedCssDocument,
  SourceLocator,
} from '@anti-slop/shared';

export interface CssParserOptions {
  filePath: string;
  relativePath?: string;
}

/**
 * High-performance CSS parser using PostCSS.
 */
export function parseCss(code: string, options: CssParserOptions): ParsedCssDocument {
  const startTime = performance.now();
  const locator = new SourceLocator(code);
  const rules: CssRuleNode[] = [];

  let ast: Root;

  try {
    ast = postcss.parse(code, { from: options.filePath });
  } catch {
    // Return empty root on syntax error
    ast = postcss.root();
  }

  ast.walkRules((rule: Rule) => {
    const declarations: CssDeclaration[] = [];

    rule.walkDecls((decl: Declaration) => {
      const declStart = decl.source?.start
        ? { line: decl.source.start.line, column: decl.source.start.column - 1 }
        : { line: 1, column: 0 };
      const declEnd = decl.source?.end
        ? { line: decl.source.end.line, column: decl.source.end.column - 1 }
        : declStart;

      declarations.push({
        prop: decl.prop,
        value: decl.value,
        important: Boolean(decl.important),
        span: {
          start: 0,
          end: 0,
          startLine: declStart.line,
          startColumn: declStart.column,
          endLine: declEnd.line,
          endColumn: declEnd.column,
        },
      });
    });

    const ruleStart = rule.source?.start
      ? { line: rule.source.start.line, column: rule.source.start.column - 1 }
      : { line: 1, column: 0 };
    const ruleEnd = rule.source?.end
      ? { line: rule.source.end.line, column: rule.source.end.column - 1 }
      : ruleStart;

    rules.push({
      selector: rule.selector,
      declarations,
      span: {
        start: 0,
        end: 0,
        startLine: ruleStart.line,
        startColumn: ruleStart.column,
        endLine: ruleEnd.line,
        endColumn: ruleEnd.column,
      },
    });
  });

  const parseDurationMs = Math.round(performance.now() - startTime);

  return {
    kind: 'css',
    filePath: options.filePath,
    relativePath: options.relativePath || options.filePath,
    code,
    ast,
    rules,
    linesCount: locator.lineCount,
    parseDurationMs,
  };
}
