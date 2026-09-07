import { LanguageCategory } from './file-types';

/**
 * Exact character span and line/column coordinates in the source text.
 */
export interface SourceSpan {
  /** 0-based character start index in source */
  start: number;
  /** 0-based character end index in source */
  end: number;
  /** 1-based start line */
  startLine: number;
  /** 0-based start column */
  startColumn: number;
  /** 1-based end line */
  endLine: number;
  /** 0-based end column */
  endColumn: number;
}

/**
 * Preserved comment node from source code.
 */
export interface CommentNode {
  type: 'line' | 'block';
  value: string;
  span: SourceSpan;
}

/**
 * Standard error emitted when parsing fails.
 */
export interface ParseError {
  message: string;
  line: number;
  column: number;
  index?: number;
}

/**
 * Parsed JavaScript, TypeScript, JSX, or TSX document representation.
 */
export interface ParsedScriptDocument {
  kind: 'script';
  filePath: string;
  relativePath: string;
  category: LanguageCategory;
  code: string;
  /** AST root node (e.g. ESTree/Babel/Oxc Program) */
  ast: any;
  /** Array of extracted comments */
  comments: CommentNode[];
  /** Total lines in file */
  linesCount: number;
  /** Time taken to parse this document in ms */
  parseDurationMs: number;
  /** Optional syntax warnings or recovered errors */
  errors?: ParseError[];
}
