import type { BlockType, Change, DiffSummary } from '../diff/diff.types.js';

export interface ChangeSummary extends DiffSummary {
  /** 人类可读摘要，如「新增 2 段 · 修改 3 段」 */
  summary: string;
}

const UNIT_BY_TYPE: Record<BlockType, string> = {
  heading: '个标题',
  paragraph: '段',
  list: '个列表',
  table: '张表',
};

function unitOf(changes: Change[]): string {
  const types = new Set(changes.map((change) => change.blockType));
  if (types.size === 1) {
    return UNIT_BY_TYPE[[...types][0]] ?? '处';
  }
  return '处';
}

/**
 * 规则版变更摘要：只统计 Block 级新增/删除/修改，忽略 style/class 噪声。
 *
 * 同类连续改动会先在 LCS 中合并为一个替换区间，因此这里计数的是「处」而非行数，
 * 与对比页的摘要保持一致。
 */
export function buildChangeSummary(changes: Change[]): ChangeSummary {
  const counts: DiffSummary = { added: 0, removed: 0, modified: 0, unchanged: 0 };
  for (const change of changes) {
    counts[change.type] += 1;
  }

  if (counts.added === 0 && counts.removed === 0 && counts.modified === 0) {
    return {
      ...counts,
      summary: counts.unchanged > 0 ? '无可见正文变化' : '无正文变化',
    };
  }

  const parts: string[] = [];
  if (counts.added > 0) {
    const added = changes.filter((change) => change.type === 'added');
    parts.push(`新增 ${counts.added} ${unitOf(added)}`);
  }
  if (counts.removed > 0) {
    const removed = changes.filter((change) => change.type === 'removed');
    parts.push(`删除 ${counts.removed} ${unitOf(removed)}`);
  }
  if (counts.modified > 0) {
    const modified = changes.filter((change) => change.type === 'modified');
    parts.push(`修改 ${counts.modified} ${unitOf(modified)}`);
  }

  return { ...counts, summary: parts.join(' · ') };
}