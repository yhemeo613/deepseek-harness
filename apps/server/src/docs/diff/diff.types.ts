/** 版本对比与 Block 提取的公共类型（P3-406 / P3-414）。 */

export type BlockType = 'heading' | 'paragraph' | 'list' | 'table';

/** 归一化后的内容块：与文档格式无关，供对比与缓存使用。 */
export interface Block {
  type: BlockType;
  text: string;
  /** 仅 heading 有值，1-6 */
  level?: number;
  /** xlsx 命中的 sheet 名 */
  sheet?: string;
  /** xlsx 行号（1-based） */
  row?: number;
  /** pptx 页码（1-based） */
  slide?: number;
}

/** 单次提取结果；degraded=true 表示解析受限（如扫描版 PDF 无文本层）。 */
export interface ExtractResult {
  blocks: Block[];
  degraded: boolean;
}

export type ChangeType = 'unchanged' | 'added' | 'removed' | 'modified';

export interface Change {
  type: ChangeType;
  blockType: BlockType;
  /** 展示文本：modified 用新文本，removed 用旧文本 */
  text: string;
  oldText?: string;
  newText?: string;
  level?: number;
  /** xlsx 命中的 sheet 名 */
  sheet?: string;
  /** xlsx 行号（1-based） */
  row?: number;
  /** pptx 页码（1-based） */
  slide?: number;
}

export interface DiffSummary {
  added: number;
  removed: number;
  modified: number;
  unchanged: number;
}

export interface VersionRef {
  id: string;
  versionNo: number;
  authorName: string;
  createdAt: Date;
}

export interface CompareResult {
  from: VersionRef;
  to: VersionRef;
  summary: DiffSummary;
  changes: Change[];
  cached: boolean;
  degraded: boolean;
}