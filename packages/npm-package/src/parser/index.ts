import {
  DiscoveredFile,
  ParsedCssDocument,
  ParsedDocument,
  ParsedScriptDocument,
} from '@anti-slop/shared';
import { parseScript } from './script/script-parser';
import { parseCss } from './css/css-parser';
import { extractSfcBlocks } from './sfc/sfc-extractor';

export * from './script/script-parser';
export * from './css/css-parser';
export * from './css/class-parser';
export * from './sfc/sfc-extractor';

/**
 * Route and parse any supported source file into structured AST documents.
 */
export function parseDocument(
  code: string,
  file: DiscoveredFile
): ParsedDocument | ParsedDocument[] {
  switch (file.category) {
    case 'typescript':
    case 'tsx':
    case 'javascript':
    case 'jsx':
      return parseScript(code, {
        filePath: file.absolutePath,
        relativePath: file.relativePath,
        category: file.category,
      });

    case 'css':
      return parseCss(code, {
        filePath: file.absolutePath,
        relativePath: file.relativePath,
      });

    case 'vue':
    case 'svelte': {
      const sfc = extractSfcBlocks(code);
      const docs: ParsedDocument[] = [];

      for (const script of sfc.scripts) {
        const doc = parseScript(script.content, {
          filePath: file.absolutePath,
          relativePath: file.relativePath,
          category: script.lang === 'typescript' ? 'typescript' : 'javascript',
        });
        docs.push(doc);
      }

      for (const style of sfc.styles) {
        const doc = parseCss(style.content, {
          filePath: file.absolutePath,
          relativePath: file.relativePath,
        });
        docs.push(doc);
      }

      return docs.length > 0
        ? docs
        : parseScript(code, {
            filePath: file.absolutePath,
            relativePath: file.relativePath,
            category: 'javascript',
          });
    }

    default:
      return parseScript(code, {
        filePath: file.absolutePath,
        relativePath: file.relativePath,
        category: 'javascript',
      });
  }
}
