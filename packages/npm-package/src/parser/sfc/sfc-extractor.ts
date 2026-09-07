export interface SfcBlock {
  type: 'script' | 'style' | 'template';
  content: string;
  startLine: number;
  startColumn: number;
  lang: string;
  attributes: Record<string, string>;
}

export interface ExtractedSfc {
  scripts: SfcBlock[];
  styles: SfcBlock[];
}

/**
 * Extract <script> and <style> blocks from Vue and Svelte Single File Components.
 */
export function extractSfcBlocks(sfcContent: string): ExtractedSfc {
  const scripts: SfcBlock[] = [];
  const styles: SfcBlock[] = [];

  // Match <script...>...</script> blocks
  const scriptRegex = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;

  while ((match = scriptRegex.exec(sfcContent)) !== null) {
    const rawAttrs = match[1] || '';
    const content = match[2] || '';
    const beforeMatch = sfcContent.slice(0, match.index);
    const startLine = (beforeMatch.match(/\n/g) || []).length + 1;

    const attributes = parseAttributes(rawAttrs);
    const isTs = attributes.lang === 'ts' || attributes.lang === 'typescript' || rawAttrs.includes('ts');

    scripts.push({
      type: 'script',
      content,
      startLine,
      startColumn: 0,
      lang: isTs ? 'typescript' : 'javascript',
      attributes,
    });
  }

  // Match <style...>...</style> blocks
  const styleRegex = /<style\b([^>]*)>([\s\S]*?)<\/style>/gi;
  while ((match = styleRegex.exec(sfcContent)) !== null) {
    const rawAttrs = match[1] || '';
    const content = match[2] || '';
    const beforeMatch = sfcContent.slice(0, match.index);
    const startLine = (beforeMatch.match(/\n/g) || []).length + 1;

    const attributes = parseAttributes(rawAttrs);

    styles.push({
      type: 'style',
      content,
      startLine,
      startColumn: 0,
      lang: attributes.lang || 'css',
      attributes,
    });
  }

  return { scripts, styles };
}

function parseAttributes(rawAttrs: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex = /([a-zA-Z0-9_-]+)(?:=["']([^"']*)["'])?/g;
  let match: RegExpExecArray | null;

  while ((match = attrRegex.exec(rawAttrs)) !== null) {
    attrs[match[1]] = match[2] ?? 'true';
  }

  return attrs;
}
