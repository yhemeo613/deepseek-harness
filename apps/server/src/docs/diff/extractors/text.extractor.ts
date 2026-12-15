/**
 * Markdown / 纯文本块提取：按空行分段、按 `#` 级别识别标题。
 *
 * 表格等富结构在纯文本里不具备稳定语义，统一按段落处理。
 */

import type { Block } from '../diff.types.js';

const HEADING_PATTERN = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const FENCE_PATTERN = /^\s*(```|~~~)/;

function normalize(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/** 提取 Markdown/txt 内容块，保持顺序。 */
export function extractTextBlocks(content: string): Block[] {
  const blocks: Block[] = [];
  const lines = content.replace(/\r\n?/g, '\n').split('\n');
  let paragraph: string[] = [];
  let inFence = false;

  const flush = (): void => {
    if (paragraph.length === 0) return;
    const text = normalize(paragraph.join(' '));
    paragraph = [];
    if (text) blocks.push({ type: 'paragraph', text });
  };

  for (const line of lines) {
    if (FENCE_PATTERN.test(line)) {
      inFence = !inFence;
      paragraph.push(line.trim());
      continue;
    }
    if (inFence) {
      paragraph.push(line);
      continue;
    }

    if (line.trim() === '') {
      flush();
      continue;
    }

    const heading = line.match(HEADING_PATTERN);
    if (heading) {
      flush();
      const text = normalize(heading[2]);
      if (text) blocks.push({ type: 'heading', text, level: heading[1].length });
      continue;
    }

    paragraph.push(line.trim());
  }
  flush();
  return blocks;
}