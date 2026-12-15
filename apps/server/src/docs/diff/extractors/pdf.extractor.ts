/**
 * PDF 块提取：unpdf（pdf.js）抽取文本层，按页/空行拆段落。
 *
 * 扫描版或中文缺字体映射的 PDF 可能没有文本层，此时返回空数组并标记
 * degraded=true，由上层在响应里透出，绝不因解析失败打断对比接口。
 */

import type { Block, ExtractResult } from '../diff.types.js';

function normalize(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function splitPageText(pageText: string): string[] {
  const trimmed = pageText.replace(/\r\n?/g, '\n').trim();
  if (!trimmed) return [];

  const byBlankLine = trimmed.split(/\n\s*\n/);
  const raw = byBlankLine.length > 1 ? byBlankLine : trimmed.split('\n');
  return raw.map(normalize).filter((paragraph) => paragraph.length > 0);
}

export async function extractPdfBlocks(buffer: Buffer): Promise<ExtractResult> {
  try {
    const { getDocumentProxy, extractText } = await import('unpdf');
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    try {
      const result = await extractText(pdf, { mergePages: false });
      const pages = Array.isArray(result.text) ? result.text : [result.text];

      const blocks: Block[] = [];
      for (const page of pages) {
        for (const text of splitPageText(page)) {
          blocks.push({ type: 'paragraph', text });
        }
      }
      return { blocks, degraded: blocks.length === 0 };
    } finally {
      // pdf.js 的文档句柄需要显式释放，失败不影响已提取结果
      const destroyable = pdf as unknown as { destroy?: () => Promise<void> };
      if (typeof destroyable.destroy === 'function') {
        await destroyable.destroy().catch(() => undefined);
      }
    }
  } catch {
    return { blocks: [], degraded: true };
  }
}