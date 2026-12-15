/**
 * docx 块提取：fflate 解压后直接解析 `word/document.xml`。
 *
 * - 段落 → paragraph；`w:pStyle` / `w:outlineLvl` 识别标题 → heading
 * - 表格 → table，单元格文本以 ` | ` 连接、行以 ` / ` 连接
 * - 依赖 preserveOrder，保证段落与表格的原始顺序
 */

import { XMLParser } from 'fast-xml-parser';
import { unzipSync } from 'fflate';
import type { Block, ExtractResult } from '../diff.types.js';

type XmlNode = Record<string, unknown>;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  preserveOrder: true,
  trimValues: false,
  parseTagValue: false,
  parseAttributeValue: false,
});

const HEADING_STYLE_PATTERN = /^(?:heading|标题)\s*([1-6])$/i;

function childrenOf(node: XmlNode): XmlNode[] {
  for (const [key, value] of Object.entries(node)) {
    if (key === ':@' || key === '#text') continue;
    return Array.isArray(value) ? (value as XmlNode[]) : [];
  }
  return [];
}

function findChild(node: XmlNode, tag: string): XmlNode | undefined {
  return childrenOf(node).find((child) => tag in child);
}

function attribute(node: XmlNode | undefined, name: string): string | undefined {
  if (!node) return undefined;
  const attrs = node[':@'];
  if (!attrs || typeof attrs !== 'object') return undefined;
  const value = (attrs as Record<string, unknown>)[`@_${name}`];
  return typeof value === 'string' ? value : undefined;
}

function collectText(nodes: XmlNode[]): string {
  let text = '';
  for (const node of nodes) {
    for (const [key, value] of Object.entries(node)) {
      if (key === '#text') {
        text += String(value);
        continue;
      }
      if (key === ':@') continue;
      if (key === 'w:tab') {
        text += '\t';
        continue;
      }
      if (key === 'w:br' || key === 'w:cr') {
        text += ' ';
        continue;
      }
      if (Array.isArray(value)) text += collectText(value as XmlNode[]);
    }
  }
  return text;
}

function normalize(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/** 深度优先查找某标签的节点；命中后不再下钻，避免嵌套表格重复计数。 */
function findDescendants(nodes: XmlNode[], tag: string): XmlNode[] {
  const found: XmlNode[] = [];
  const walk = (list: XmlNode[]): void => {
    for (const node of list) {
      if (tag in node) {
        found.push(node);
        continue;
      }
      for (const [key, value] of Object.entries(node)) {
        if (key === ':@' || key === '#text') continue;
        if (Array.isArray(value)) walk(value as XmlNode[]);
      }
    }
  };
  walk(nodes);
  return found;
}

function headingLevelOf(paragraph: XmlNode): number | undefined {
  const pPr = findChild(paragraph, 'w:pPr');
  if (!pPr) return undefined;

  const style = findChild(pPr, 'w:pStyle');
  const styleId = attribute(style, 'w:val');
  if (styleId) {
    const matched = styleId.match(HEADING_STYLE_PATTERN);
    if (matched) return Number(matched[1]);
  }

  const outline = findChild(pPr, 'w:outlineLvl');
  const outlineLevel = attribute(outline, 'w:val');
  if (outlineLevel !== undefined) {
    const level = Number(outlineLevel);
    if (Number.isInteger(level) && level >= 0 && level <= 5) return level + 1;
  }
  return undefined;
}

function tableToText(table: XmlNode): string {
  const rows = findDescendants(childrenOf(table), 'w:tr').map((row) => {
    const cells = findDescendants(childrenOf(row), 'w:tc')
      .map((cell) => normalize(collectText(childrenOf(cell))))
      .filter((text) => text.length > 0);
    return cells.join(' | ');
  });
  return rows.filter((row) => row.length > 0).join(' / ');
}

function collectBlocks(nodes: XmlNode[], out: Block[]): void {
  for (const node of nodes) {
    if ('w:p' in node) {
      const children = Array.isArray(node['w:p']) ? (node['w:p'] as XmlNode[]) : [];
      const text = normalize(collectText(children));
      if (!text) continue;
      const level = headingLevelOf(node);
      out.push(level ? { type: 'heading', text, level } : { type: 'paragraph', text });
      continue;
    }
    if ('w:tbl' in node) {
      const text = tableToText(node);
      if (text) out.push({ type: 'table', text });
      continue;
    }
    // 容器节点（w:sdt / w:sdtContent / w:customXml）继续下钻
    for (const [key, value] of Object.entries(node)) {
      if (key === ':@' || key === '#text') continue;
      if (Array.isArray(value)) collectBlocks(value as XmlNode[], out);
    }
  }
}

function findBody(root: XmlNode[]): XmlNode[] | null {
  const [body] = findDescendants(root, 'w:body');
  if (!body) return null;
  return childrenOf(body);
}

/** 从 docx 二进制提取 Block；解析失败或缺少正文时降级为空结果。 */
export function extractDocxBlocks(buffer: Buffer): ExtractResult {
  try {
    const files = unzipSync(new Uint8Array(buffer));
    const xml = files['word/document.xml'];
    if (!xml) return { blocks: [], degraded: true };

    const root = parser.parse(Buffer.from(xml).toString('utf8')) as XmlNode[];
    const body = findBody(root);
    if (!body) return { blocks: [], degraded: true };

    const blocks: Block[] = [];
    collectBlocks(body, blocks);
    return { blocks, degraded: blocks.length === 0 };
  } catch {
    return { blocks: [], degraded: true };
  }
}