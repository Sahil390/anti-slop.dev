import { SourceSpan } from '../types/ast';

/**
 * High-performance binary-search source position locator.
 * Maps character offsets to 1-indexed line numbers and 0-indexed columns in O(log N) time.
 */
export class SourceLocator {
  private lineOffsets: number[] = [0];

  constructor(private readonly source: string) {
    this.buildLineOffsets();
  }

  private buildLineOffsets(): void {
    const len = this.source.length;
    for (let i = 0; i < len; i++) {
      if (this.source.charCodeAt(i) === 10) { // '\n'
        this.lineOffsets.push(i + 1);
      }
    }
  }

  /**
   * Get total number of lines in the source document.
   */
  public get lineCount(): number {
    return this.lineOffsets.length;
  }

  /**
   * Convert character index offset to line and column coordinates.
   */
  public getLineAndColumn(offset: number): { line: number; column: number } {
    const clampedOffset = Math.max(0, Math.min(offset, this.source.length));

    // Binary search to find the line starting index
    let low = 0;
    let high = this.lineOffsets.length - 1;

    while (low <= high) {
      const mid = (low + high) >> 1;
      const lineStart = this.lineOffsets[mid];

      if (lineStart <= clampedOffset) {
        if (mid === this.lineOffsets.length - 1 || this.lineOffsets[mid + 1] > clampedOffset) {
          return {
            line: mid + 1, // 1-indexed line
            column: clampedOffset - lineStart, // 0-indexed column
          };
        }
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }

    return { line: 1, column: clampedOffset };
  }

  /**
   * Construct a complete SourceSpan from character start and end offsets.
   */
  public getSpan(start: number, end: number): SourceSpan {
    const startPos = this.getLineAndColumn(start);
    const endPos = this.getLineAndColumn(end);

    return {
      start,
      end,
      startLine: startPos.line,
      startColumn: startPos.column,
      endLine: endPos.line,
      endColumn: endPos.column,
    };
  }
}
