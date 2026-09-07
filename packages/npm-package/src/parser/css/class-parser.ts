import { UtilityClassToken } from '@anti-slop/shared';

/**
 * Extract individual utility class tokens from a class string with column offsets.
 *
 * @param classString Raw class attribute string (e.g. "flex items-center justify-between p-4")
 * @param baseLine 1-indexed base line where the attribute occurs
 * @param baseColumn 0-indexed base column where the attribute string begins
 * @param sourceAttr Source attribute type ('className' | 'class' | 'templateLiteral')
 */
export function extractClassTokens(
  classString: string,
  baseLine: number = 1,
  baseColumn: number = 0,
  sourceAttr: 'className' | 'class' | 'templateLiteral' = 'className'
): UtilityClassToken[] {
  if (!classString || typeof classString !== 'string') {
    return [];
  }

  const tokens: UtilityClassToken[] = [];
  const regex = /\S+/g;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(classString)) !== null) {
    const raw = match[0];
    const column = baseColumn + match.index;

    tokens.push({
      raw,
      normalized: normalizeUtility(raw),
      line: baseLine,
      column,
      sourceAttribute: sourceAttr,
    });
  }

  return tokens;
}

/**
 * Normalize a Tailwind / utility class token (strip responsive & state modifiers for conflict matching).
 * E.g. "hover:bg-blue-500" -> "bg-blue-500", "md:p-4" -> "p-4"
 */
export function normalizeUtility(token: string): string {
  const lastColonIndex = token.lastIndexOf(':');
  if (lastColonIndex !== -1) {
    return token.slice(lastColonIndex + 1);
  }
  return token;
}
