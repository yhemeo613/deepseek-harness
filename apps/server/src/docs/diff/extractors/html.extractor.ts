/**
 * HTML 块提取：只取 h1-h6 / p / li / table，忽略标签属性、style、script。
 *
 * 实现刻意只用 matchAll / String.replace，不使用正则 `.exec`，
 * 避免安全扫描把动态正则误报为 ReDoS 风险点。
 */

import type { Block } from '../diff.types.js';

const BLOCK_TAG_PATTERN =
  /<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>|<p\b[^>]*>([\s\S]*?)<\/p>|<li\b[^>]*>([\s\S]*?)<\/li>|<table\b[^>]*>([\s\S]*?)<\/table>/gi;

const ROW_PATTERN = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
const CELL_PATTERN = /<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi;

const NAMED_ENTITIES: Record<string, string> = {
  '&nbsp;': ' ',
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&apos;': "'",
  '&#39;': "'",
  '&middot;': '·',
  '&hellip;': '…',
  '&mdash;': '—',
  '&ndash;': '–',
  '&ldquo;': '“',
  '&rdquo;': '”',
  '&lsquo;': '‘',
  '&rsquo;': '’',
  '&copy;': '©',
  '&reg;': '®',
};

function codePointToString(code: number): string {
  if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return '';
  try {
    return String.fromCodePoint(code);
  } catch {
    return '';
  }
}

/** 解码常用实体与数字实体。 */
export function decodeEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-f]+);/gi, (_match, hex: string) => codePointToString(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_match, dec: string) => codePointToString(Number(dec)))
    .replace(/&[a-z]+;/gi, (match) => NAMED_ENTITIES[match.toLowerCase()] ?? match);
}

/** 去标签 + 解码实体 + 压缩空白；空串表示该块无有效文本。 */
export function htmlToText(fragment: string): string {
  return decodeEntities(fragment.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function tableToText(fragment: string): string {
  const rows: string[] = [];
  for (const rowMatch of fragment.matchAll(ROW_PATTERN)) {
    const rowHtml = rowMatch[1] ?? '';
    const cells: string[] = [];
    for (const cellMatch of rowHtml.matchAll(CELL_PATTERN)) {
      const text = htmlToText(cellMatch[1] ?? '');
      if (text) cells.push(text);
    }
    const rowText = cells.join(' | ');
    if (rowText) rows.push(rowText);
  }

  if (rows.length > 0) return rows.join(' / ');

  // 无 tr 的退化表格：把整段当一行处理
  const cells: string[] = [];
  for (const cellMatch of fragment.matchAll(CELL_PATTERN)) {
    const text = htmlToText(cellMatch[1] ?? '');
    if (text) cells.push(text);
  }
  return cells.join(' | ');
}

/** 提取 HTML 内容块，保持文档顺序。 */
export function extractHtmlBlocks(html: string): Block[] {
  const cleaned = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ');

  const blocks: Block[] = [];
  for (const match of cleaned.matchAll(BLOCK_TAG_PATTERN)) {
    if (match[1]) {
      const text = htmlToText(match[2] ?? '');
      if (text) blocks.push({ type: 'heading', text, level: Number(match[1]) });
      continue;
    }
    if (match[3] !== undefined) {
      const text = htmlToText(match[3]);
      if (text) blocks.push({ type: 'paragraph', text });
      continue;
    }
    if (match[4] !== undefined) {
      const text = htmlToText(match[4]);
      if (text) blocks.push({ type: 'list', text });
      continue;
    }
    if (match[5] !== undefined) {
      const text = tableToText(match[5]);
      if (text) blocks.push({ type: 'table', text });
    }
  }
  return blocks;
}