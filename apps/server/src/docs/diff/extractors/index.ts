/**
 * 块提取调度：按扩展名选择提取器，输出统一的 Block[]。
 *
 * extractorVersion 参与 DocArtifact 唯一键，调整提取规则时必须升版，
 * 否则旧缓存会被错误复用。
 */

import type { ExtractResult } from '../diff.types.js';
import { extractDocxBlocks } from './docx.extractor.js';
import { extractHtmlBlocks } from './html.extractor.js';
import { extractPdfBlocks } from './pdf.extractor.js';
import { extractPptx } from './pptx.extractor.js';
import { extractTextBlocks } from './text.extractor.js';
import { extractXlsx } from './xlsx.extractor.js';

/** blocks-v2：新增 xlsx/pptx 结构化提取与 sheet/slide/row 定位字段。 */
export const EXTRACTOR_VERSION = 'blocks-v2';

export function supportsBlocks(ext: string): boolean {
  return ['html', 'htm', 'md', 'markdown', 'txt', 'docx', 'pdf', 'xlsx', 'pptx'].includes(
    ext.toLowerCase(),
  );
}

export async function extractBlocks(ext: string, buffer: Buffer): Promise<ExtractResult> {
  switch (ext.toLowerCase()) {
    case 'html':
    case 'htm':
      return { blocks: extractHtmlBlocks(buffer.toString('utf8')), degraded: false };
    case 'md':
    case 'markdown':
    case 'txt':
      return { blocks: extractTextBlocks(buffer.toString('utf8')), degraded: false };
    case 'docx':
      return extractDocxBlocks(buffer);
    case 'pdf':
      return extractPdfBlocks(buffer);
    case 'xlsx':
      return extractXlsx(buffer);
    case 'pptx':
      return extractPptx(buffer);
    default:
      return { blocks: [], degraded: true };
  }
}