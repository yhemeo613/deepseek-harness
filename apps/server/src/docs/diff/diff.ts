/**
 * 块级差异纯函数：LCS 对齐 + 替换区间相似度配对。
 *
 * 对齐阶段只认「完全一致」；对齐后把相邻的删除/新增合并为替换区间，
 * 同 type 且 token Jaccard ≥ 0.4 的块配对成 modified，其余拆为
 * removed / added。这样「改一段」不会退化成整段全删全增。
 */

import type { Block, Change, DiffSummary } from './diff.types.js';

/** 解析失败或超大文档时不做配对，保证接口可用。 */
const MAX_LCS_CELLS = 30_000_000;
const SIMILARITY_THRESHOLD = 0.4;

const TOKEN_PATTERN = /[\u3400-\u9fff]|[\p{L}\p{N}]+/gu;

/** 中文按单字、拉丁/数字按词切 token。 */
export function tokenize(text: string): Set<string> {
  const tokens = new Set<string>();
  for (const token of text.toLowerCase().match(TOKEN_PATTERN) ?? []) {
    tokens.add(token);
  }
  return tokens;
}

export function jaccardSimilarity(left: string, right: string): number {
  const a = tokenize(left);
  const b = tokenize(right);
  if (a.size === 0 && b.size === 0) return 1;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 1 : intersection / union;
}

/**
 * 稳定锚点判定：sheet/slide 参与比较（同名文本出现在不同工作表/幻灯片
 * 不视为未变），row 故意不参与——插入一行不应让后续所有行变成 modified。
 */
function blocksEqual(a: Block, b: Block): boolean {
  return (
    a.type === b.type &&
    (a.level ?? 0) === (b.level ?? 0) &&
    a.text === b.text &&
    a.sheet === b.sheet &&
    a.slide === b.slide
  );
}

/** 只有同 sheet/slide 的块才允许配对成 modified（行号允许变化）。 */
function sameScope(a: Block, b: Block): boolean {
  return a.sheet === b.sheet && a.slide === b.slide;
}

/** 复制定位字段；值为 undefined 时不写入，保持 Change 形状紧凑。 */
function withScope(change: Change, block: Block): Change {
  if (block.sheet !== undefined) change.sheet = block.sheet;
  if (block.row !== undefined) change.row = block.row;
  if (block.slide !== undefined) change.slide = block.slide;
  return change;
}

function toAdded(block: Block): Change {
  return withScope(
    { type: 'added', blockType: block.type, text: block.text, level: block.level },
    block,
  );
}

function toRemoved(block: Block): Change {
  return withScope(
    { type: 'removed', blockType: block.type, text: block.text, level: block.level },
    block,
  );
}

function toUnchanged(block: Block): Change {
  return withScope(
    { type: 'unchanged', blockType: block.type, text: block.text, level: block.level },
    block,
  );
}

function pairRun(removed: Block[], added: Block[]): Change[] {
  const changes: Change[] = [];

  // 同类型 1:1 且任一侧为短文本（≤8 字）时视为改一段：
  // 如 V1→V2 token 重叠为 0，但用户语义上就是「这一段改了」；
  // 长文本仍走相似度阈值，避免把完全重写的段落误标为修改。
  if (
    removed.length === 1 &&
    added.length === 1 &&
    removed[0].type === added[0].type &&
    sameScope(removed[0], added[0]) &&
    Math.min(removed[0].text.length, added[0].text.length) <= 8
  ) {
    const oldBlock = removed[0];
    const newBlock = added[0];
    return [
      withScope(
        {
          type: 'modified',
          blockType: newBlock.type,
          text: newBlock.text,
          oldText: oldBlock.text,
          newText: newBlock.text,
          level: newBlock.level ?? oldBlock.level,
        },
        newBlock,
      ),
    ];
  }

  const used = new Set<number>();
  const unmatchedRemoved: Block[] = [];

  for (const oldBlock of removed) {
    let bestIndex = -1;
    let bestScore = 0;
    for (let index = 0; index < added.length; index += 1) {
      if (used.has(index)) continue;
      const candidate = added[index];
      if (candidate.type !== oldBlock.type || !sameScope(oldBlock, candidate)) continue;
      const score = jaccardSimilarity(oldBlock.text, candidate.text);
      if (score >= SIMILARITY_THRESHOLD && score > bestScore) {
        bestScore = score;
        bestIndex = index;
      }
    }

    if (bestIndex >= 0) {
      used.add(bestIndex);
      const newBlock = added[bestIndex];
      changes.push(
        withScope(
          {
            type: 'modified',
            blockType: newBlock.type,
            text: newBlock.text,
            oldText: oldBlock.text,
            newText: newBlock.text,
            level: newBlock.level ?? oldBlock.level,
          },
          newBlock,
        ),
      );
    } else {
      unmatchedRemoved.push(oldBlock);
    }
  }

  for (const block of unmatchedRemoved) changes.push(toRemoved(block));
  for (let index = 0; index < added.length; index += 1) {
    if (!used.has(index)) changes.push(toAdded(added[index]));
  }
  return changes;
}

/** 先 LCS 求稳定锚点，再把替换区间交给配对逻辑。 */
export function diffBlocks(oldBlocks: Block[], newBlocks: Block[]): Change[] {
  const n = oldBlocks.length;
  const m = newBlocks.length;

  if (n === 0) return newBlocks.map(toAdded);
  if (m === 0) return oldBlocks.map(toRemoved);

  if (n * m > MAX_LCS_CELLS) {
    return [...oldBlocks.map(toRemoved), ...newBlocks.map(toAdded)];
  }

  const dp: Int32Array[] = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i][j] = blocksEqual(oldBlocks[i], newBlocks[j])
        ? dp[i + 1][j + 1] + 1
        : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const changes: Change[] = [];
  let pendingRemoved: Block[] = [];
  let pendingAdded: Block[] = [];

  const flush = (): void => {
    if (pendingRemoved.length === 0 && pendingAdded.length === 0) return;
    changes.push(...pairRun(pendingRemoved, pendingAdded));
    pendingRemoved = [];
    pendingAdded = [];
  };

  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (blocksEqual(oldBlocks[i], newBlocks[j])) {
      flush();
      changes.push(toUnchanged(oldBlocks[i]));
      i += 1;
      j += 1;
      continue;
    }
    if (dp[i + 1][j] >= dp[i][j + 1]) {
      pendingRemoved.push(oldBlocks[i]);
      i += 1;
    } else {
      pendingAdded.push(newBlocks[j]);
      j += 1;
    }
  }
  while (i < n) {
    pendingRemoved.push(oldBlocks[i]);
    i += 1;
  }
  while (j < m) {
    pendingAdded.push(newBlocks[j]);
    j += 1;
  }
  flush();

  return changes;
}

export function summarize(changes: Change[]): DiffSummary {
  const summary: DiffSummary = { added: 0, removed: 0, modified: 0, unchanged: 0 };
  for (const change of changes) summary[change.type] += 1;
  return summary;
}