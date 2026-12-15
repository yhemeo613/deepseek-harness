/**
 * pptx 结构化解析：读取 `ppt/slides/slideN.xml`，按文件名数字排序。
 *
 * 每页取出所有 `a:p` 段落，段落内 `a:t` 文本按顺序拼接；空段落跳过。
 * 只解压 slides 目录，避免把媒体文件读进内存。
 */

import { XMLParser } from 'fast-xml-parser';
import { unzipSync } from 'fflate';
import type { Block, ExtractResult } from '../diff.types.js';

export interface PptxSlide {
  /** 1-based 页码（按文件名数字排序后的展示顺序） */
  index: number;
  paragraphs: string[];
}

export interface PptxParseResult {
  slides: PptxSlide[];
  degraded: boolean;
}

type XmlNode = Record<string, unknown>;

/** 幻灯片上限：超出部分丢弃并标记 degraded。 */
const MAX_SLIDES = 200;

const SLIDE_FILE_PATTERN = /^ppt\/slides\/slide(\d+)\.xml$/;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  trimValues: false,
  parseTagValue: false,
  parseAttributeValue: false,
});

function asArray(value: unknown): unknown[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

function asNode(value: unknown): XmlNode | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  return value as XmlNode;
}

/** 文本节点可能是裸字符串，也可能带属性时变成 `{ '#text': ... }`。 */
function textOf(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  const record = asNode(value);
  const text = record?.['#text'];
  return typeof text === 'string' ? text : '';
}

function normalize(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/** 收集文档中所有 `a:p`（表格单元格里的段落也算）。 */
function collectParagraphNodes(value: unknown, out: XmlNode[]): void {
  if (Array.isArray(value)) {
    for (const item of value) collectParagraphNodes(item, out);
    return;
  }
  const record = asNode(value);
  if (!record) return;

  if ('a:p' in record) {
    for (const paragraph of asArray(record['a:p'])) {
      const node = asNode(paragraph);
      if (node) out.push(node);
    }
  }

  for (const [key, child] of Object.entries(record)) {
    if (key === 'a:p' || key === ':@' || key === '#text') continue;
    if (child && typeof child === 'object') collectParagraphNodes(child, out);
  }
}

/** 段落内所有 `a:t` 按文档顺序拼接（一个段落可能拆成多个 run）。 */
function collectRunText(value: unknown, out: string[]): void {
  if (Array.isArray(value)) {
    for (const item of value) collectRunText(item, out);
    return;
  }
  const record = asNode(value);
  if (!record) return;

  for (const [key, child] of Object.entries(record)) {
    if (key === ':@' || key === '#text') continue;
    if (key === 'a:t') {
      for (const item of asArray(child)) {
        const text = textOf(item);
        if (text) out.push(text);
      }
      continue;
    }
    if (child && typeof child === 'object') collectRunText(child, out);
  }
}

function parseSlide(xml: string): string[] {
  const document = parser.parse(xml);
  const paragraphs: XmlNode[] = [];
  collectParagraphNodes(document, paragraphs);

  const result: string[] = [];
  for (const paragraph of paragraphs) {
    const parts: string[] = [];
    collectRunText(paragraph, parts);
    const text = normalize(parts.join(''));
    if (text) result.push(text);
  }
  return result;
}

/**
 * 解析 pptx 为幻灯片段落列表。
 *
 * 解析失败 / 没有任何 slide 时返回空数组并标记 degraded；
 * 超出 200 页时只保留前 200 页并标记 degraded。
 */
export function parsePptx(buffer: Buffer): PptxParseResult {
  try {
    const files = unzipSync(new Uint8Array(buffer), {
      filter: (file) => SLIDE_FILE_PATTERN.test(file.name),
    });

    const slideFiles: { order: number; name: string; data: Uint8Array }[] = [];
    for (const [name, data] of Object.entries(files)) {
      const matched = name.match(SLIDE_FILE_PATTERN);
      if (!matched) continue;
      slideFiles.push({ order: Number(matched[1]), name, data });
    }
    if (slideFiles.length === 0) return { slides: [], degraded: true };

    slideFiles.sort((left, right) => left.order - right.order);

    const degraded = slideFiles.length > MAX_SLIDES;
    const slides: PptxSlide[] = [];
    for (const file of slideFiles.slice(0, MAX_SLIDES)) {
      try {
        slides.push({
          index: slides.length + 1,
          paragraphs: parseSlide(Buffer.from(file.data).toString('utf8')),
        });
      } catch {
        // 单页损坏不影响其余页面，但整体标记降级
        slides.push({ index: slides.length + 1, paragraphs: [] });
      }
    }

    return {
      slides,
      degraded: degraded || slides.every((slide) => slide.paragraphs.length === 0),
    };
  } catch {
    return { slides: [], degraded: true };
  }
}

/** 每段一个 paragraph Block，携带 1-based slide 页码。 */
export function extractPptx(buffer: Buffer): ExtractResult {
  const { slides, degraded } = parsePptx(buffer);
  const blocks: Block[] = [];

  for (const slide of slides) {
    for (const text of slide.paragraphs) {
      blocks.push({ type: 'paragraph', text, slide: slide.index });
    }
  }

  return { blocks, degraded: degraded || blocks.length === 0 };
}