import { SourceSpan, ParsedScriptDocument } from './ast';

/**
 * Parsed CSS declaration (e.g. `display: flex !important;`).
 */
export interface CssDeclaration {
  prop: string;
  value: string;
  important: boolean;
  span?: SourceSpan;
}

/**
 * Parsed CSS rule node (e.g. `.header { ... }`).
 */
export interface CssRuleNode {
  selector: string;
  declarations: CssDeclaration[];
  span?: SourceSpan;
}

/**
 * Parsed CSS document representation.
 */
export interface ParsedCssDocument {
  kind: 'css';
  filePath: string;
  relativePath: string;
  code: string;
  /** Raw PostCSS root AST */
  ast: any;
  /** Extracted structured CSS rules */
  rules: CssRuleNode[];
  /** Total lines in CSS file */
  linesCount: number;
  /** Time taken to parse this document in ms */
  parseDurationMs: number;
}

/**
 * Utility class token extracted from JSX className, HTML class, or template literal.
 */
export interface UtilityClassToken {
  /** Raw token string (e.g. 'flex', 'p-4', 'hover:bg-blue-500') */
  raw: string;
  /** Normalized utility name (e.g. 'display-flex', 'padding-4') */
  normalized?: string;
  /** 1-based source line */
  line: number;
  /** 0-based source column */
  column: number;
  /** Source container attribute */
  sourceAttribute?: 'className' | 'class' | 'templateLiteral';
}

/**
 * Unified parsed document representation (Script, CSS, or Component).
 */
export type ParsedDocument = ParsedScriptDocument | ParsedCssDocument;
