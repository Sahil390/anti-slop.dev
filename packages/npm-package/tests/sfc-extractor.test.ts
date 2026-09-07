import { describe, it, expect } from 'vitest';
import { extractSfcBlocks } from '../src/parser/sfc/sfc-extractor';
import { parseDocument } from '../src/parser';
import { DiscoveredFile } from '@anti-slop/shared';

describe('SfcExtractor', () => {
  it('should extract script and style blocks from Vue single file components', () => {
    const vueCode = `
<template>
  <div class="user-card">{{ user.name }}</div>
</template>

<script lang="ts">
export default {
  props: { user: Object }
};
</script>

<style scoped>
.user-card {
  color: blue;
}
</style>
    `;

    const sfc = extractSfcBlocks(vueCode);

    expect(sfc.scripts.length).toBe(1);
    expect(sfc.scripts[0].lang).toBe('typescript');
    expect(sfc.scripts[0].content).toContain('export default');
    expect(sfc.scripts[0].startLine).toBeGreaterThan(4);

    expect(sfc.styles.length).toBe(1);
    expect(sfc.styles[0].content).toContain('.user-card');
  });

  it('should parse Vue component via parseDocument into individual parsed docs', () => {
    const vueCode = `
<script>
const count = 0;
</script>
<style>
.badge { font-weight: bold; }
</style>
    `;

    const file: DiscoveredFile = {
      absolutePath: '/app/Badge.vue',
      relativePath: 'Badge.vue',
      extension: '.vue',
      category: 'vue',
      sizeBytes: vueCode.length,
    };

    const docs = parseDocument(vueCode, file);
    expect(Array.isArray(docs)).toBe(true);
    if (Array.isArray(docs)) {
      expect(docs.length).toBe(2);
      expect(docs[0].kind).toBe('script');
      expect(docs[1].kind).toBe('css');
    }
  });
});
