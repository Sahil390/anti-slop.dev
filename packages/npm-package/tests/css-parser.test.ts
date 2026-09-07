import { describe, it, expect } from 'vitest';
import { parseCss } from '../src/parser/css/css-parser';
import { extractClassTokens, normalizeUtility } from '../src/parser/css/class-parser';

describe('CssParser', () => {
  it('should parse CSS rules and declarations', () => {
    const css = `
      .card {
        display: flex;
        padding: 16px;
        color: #333 !important;
      }
    `;

    const doc = parseCss(css, {
      filePath: 'styles/card.css',
    });

    expect(doc.kind).toBe('css');
    expect(doc.rules.length).toBe(1);
    expect(doc.rules[0].selector).toBe('.card');
    expect(doc.rules[0].declarations.length).toBe(3);
    expect(doc.rules[0].declarations[0].prop).toBe('display');
    expect(doc.rules[0].declarations[0].value).toBe('flex');
    expect(doc.rules[0].declarations[2].important).toBe(true);
  });
});

describe('ClassTokenParser', () => {
  it('should extract individual utility class tokens with column offsets', () => {
    const classStr = 'flex items-center justify-between p-4';
    const tokens = extractClassTokens(classStr, 10, 5, 'className');

    expect(tokens.length).toBe(4);
    expect(tokens[0].raw).toBe('flex');
    expect(tokens[0].line).toBe(10);
    expect(tokens[0].column).toBe(5);

    expect(tokens[3].raw).toBe('p-4');
    expect(tokens[3].column).toBe(5 + classStr.indexOf('p-4'));
  });

  it('should normalize Tailwind modifier prefixes for conflict matching', () => {
    expect(normalizeUtility('hover:bg-blue-500')).toBe('bg-blue-500');
    expect(normalizeUtility('md:dark:p-4')).toBe('p-4');
    expect(normalizeUtility('flex')).toBe('flex');
  });
});
