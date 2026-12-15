import { describe, expect, it } from '@jest/globals';
import { buildChangeSummary } from './change-summary.js';
import type { Change } from '../diff/diff.types.js';

const added = (text: string, blockType: Change['blockType'] = 'paragraph'): Change => ({
  type: 'added',
  blockType,
  text,
});
const removed = (text: string, blockType: Change['blockType'] = 'paragraph'): Change => ({
  type: 'removed',
  blockType,
  text,
});
const modified = (text: string, blockType: Change['blockType'] = 'paragraph'): Change => ({
  type: 'modified',
  blockType,
  text,
  oldText: '旧',
  newText: text,
});
const unchanged = (text: string): Change => ({ type: 'unchanged', blockType: 'paragraph', text });

describe('buildChangeSummary', () => {
  it('新增/删除/修改分别计数并生成人类可读摘要', () => {
    const result = buildChangeSummary([
      unchanged('标题'),
      added('新增一段'),
      added('新增二段'),
      removed('删除一段'),
      modified('改了一段'),
    ]);

    expect(result).toMatchObject({ added: 2, removed: 1, modified: 1, unchanged: 1 });
    expect(result.summary).toBe('新增 2 段 · 删除 1 段 · 修改 1 段');
  });

  it('全是未变 → 无可见正文变化', () => {
    expect(buildChangeSummary([unchanged('甲'), unchanged('乙')]).summary).toBe(
      '无可见正文变化',
    );
  });

  it('空变更 → 无正文变化', () => {
    expect(buildChangeSummary([]).summary).toBe('无正文变化');
  });

  it('混合块类型用「处」兜底，同类表格用「张表」', () => {
    expect(buildChangeSummary([added('标题', 'heading'), added('段落', 'paragraph')]).summary).toBe(
      '新增 2 处',
    );
    expect(buildChangeSummary([removed('表格', 'table')]).summary).toBe('删除 1 张表');
  });
});