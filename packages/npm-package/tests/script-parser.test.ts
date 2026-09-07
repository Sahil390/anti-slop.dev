import { describe, it, expect } from 'vitest';
import { parseScript } from '../src/parser/script/script-parser';

describe('ScriptParser', () => {
  it('should parse TypeScript code and generate traversable AST', () => {
    const code = `
      interface User {
        id: string;
        name?: string;
      }

      export function getUser(id: string): User {
        // Fetch user from cache
        const user = { id, name: "Alice" };
        return user;
      }
    `;

    const doc = parseScript(code, {
      filePath: 'src/user.ts',
      category: 'typescript',
    });

    expect(doc.kind).toBe('script');
    expect(doc.ast).toBeDefined();
    expect(doc.ast.type).toBe('Program');
    expect(doc.comments.length).toBeGreaterThan(0);
    expect(doc.comments[0].value.trim()).toBe('Fetch user from cache');
    expect(doc.errors).toBeUndefined();
  });

  it('should parse React TSX components and preserve JSX elements', () => {
    const code = `
      import React, { useState } from 'react';

      export const Counter: React.FC = () => {
        const [count, setCount] = useState<number>(0);
        return (
          <div className="flex items-center gap-2">
            <button onClick={() => setCount(c => c + 1)}>Increment</button>
            <span>{count}</span>
          </div>
        );
      };
    `;

    const doc = parseScript(code, {
      filePath: 'src/Counter.tsx',
      category: 'tsx',
    });

    expect(doc.kind).toBe('script');
    expect(doc.ast.body.length).toBe(2); // import + export
    expect(doc.linesCount).toBeGreaterThan(5);
    expect(doc.errors).toBeUndefined();
  });

  it('should preserve comments with exact source coordinates', () => {
    const code = `// Top comment\nconst x = 42;\n/* Block comment */`;
    const doc = parseScript(code, {
      filePath: 'test.js',
      category: 'javascript',
    });

    expect(doc.comments.length).toBe(2);
    expect(doc.comments[0].type).toBe('line');
    expect(doc.comments[0].span.startLine).toBe(1);
    expect(doc.comments[1].type).toBe('block');
    expect(doc.comments[1].span.startLine).toBe(3);
  });

  it('should recover gracefully from syntax errors without throwing', () => {
    const malformedCode = `const x = ; // syntax error`;
    const doc = parseScript(malformedCode, {
      filePath: 'broken.ts',
      category: 'typescript',
    });

    expect(doc.ast).toBeDefined();
    expect(doc.errors).toBeDefined();
    expect(doc.errors!.length).toBeGreaterThan(0);
  });
});
