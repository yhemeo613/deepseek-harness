import { diffBlocks, jaccardSimilarity, summarize } from './diff.js';
import type { Block } from './diff.types.js';

const heading = (text: string, level = 2): Block => ({ type: 'heading', text, level });
const paragraph = (text: string): Block => ({ type: 'paragraph', text });

describe('diffBlocks', () => {
  it('改一段 → 识别为 modified，而非全删全增', () => {
    const oldBlocks = [
      heading('登录'),
      paragraph('用户输入账号密码后点击登录按钮，系统校验通过后进入首页。'),
    ];
    const newBlocks = [
      heading('登录'),
      paragraph('用户输入手机号和验证码后点击登录按钮，系统校验通过后进入首页。'),
    ];

    const changes = diffBlocks(oldBlocks, newBlocks);

    expect(changes).toHaveLength(2);
    expect(changes[0]).toMatchObject({ type: 'unchanged', blockType: 'heading', text: '登录' });
    expect(changes[1]).toMatchObject({
      type: 'modified',
      blockType: 'paragraph',
      oldText: oldBlocks[1].text,
      newText: newBlocks[1].text,
      text: newBlocks[1].text,
    });
    expect(summarize(changes)).toEqual({ added: 0, removed: 0, modified: 1, unchanged: 1 });
  });

  it('短文本单段替换（V1→V2）→ modified', () => {
    const changes = diffBlocks([paragraph('V1')], [paragraph('V2')]);
    expect(changes).toEqual([
      {
        type: 'modified',
        blockType: 'paragraph',
        text: 'V2',
        oldText: 'V1',
        newText: 'V2',
      },
    ]);
  });

  it('新增 / 删除段落分别计数', () => {
    const oldBlocks = [paragraph('甲'), paragraph('乙')];
    const newBlocks = [paragraph('甲'), paragraph('丙'), paragraph('丁')];

    expect(diffBlocks(oldBlocks, newBlocks)).toEqual([
      { type: 'unchanged', blockType: 'paragraph', text: '甲' },
      { type: 'removed', blockType: 'paragraph', text: '乙' },
      { type: 'added', blockType: 'paragraph', text: '丙' },
      { type: 'added', blockType: 'paragraph', text: '丁' },
    ]);
  });

  it('类型不同即使文本相近也不配对', () => {
    const changes = diffBlocks([paragraph('验收标准')], [heading('验收标准')]);
    expect(changes.map((change) => change.type)).toEqual(['removed', 'added']);
  });

  it('LCS 边界：空对空 / 空对非空 / 全改', () => {
    expect(diffBlocks([], [])).toEqual([]);

    expect(diffBlocks([], [paragraph('甲')])).toEqual([
      { type: 'added', blockType: 'paragraph', text: '甲' },
    ]);

    expect(diffBlocks([paragraph('甲')], [])).toEqual([
      { type: 'removed', blockType: 'paragraph', text: '甲' },
    ]);

    const rewritten = diffBlocks(
      [paragraph('完全不同的旧内容 alpha beta')],
      [paragraph('彻底替换的新内容 gamma delta')],
    );
    expect(summarize(rewritten)).toEqual({
      added: 1,
      removed: 1,
      modified: 0,
      unchanged: 0,
    });
  });

  it('标题层级变化视为 modified', () => {
    const changes = diffBlocks([heading('小节', 2)], [heading('小节', 3)]);
    expect(changes).toEqual([
      {
        type: 'modified',
        blockType: 'heading',
        text: '小节',
        oldText: '小节',
        newText: '小节',
        level: 3,
      },
    ]);
  });
});

describe('diffBlocks 定位字段（xlsx/pptx）', () => {
  it('同文本不同 sheet 不相等，也不配对成 modified', () => {
    const changes = diffBlocks(
      [{ type: 'table', text: '指标 | 目标', sheet: '旧表', row: 1 }],
      [{ type: 'table', text: '指标 | 目标', sheet: '新表', row: 1 }],
    );

    expect(changes).toEqual([
      { type: 'removed', blockType: 'table', text: '指标 | 目标', sheet: '旧表', row: 1 },
      { type: 'added', blockType: 'table', text: '指标 | 目标', sheet: '新表', row: 1 },
    ]);
  });

  it('同文本不同 slide 不相等，也不配对成 modified', () => {
    const changes = diffBlocks(
      [{ type: 'paragraph', text: '议程', slide: 1 }],
      [{ type: 'paragraph', text: '议程', slide: 2 }],
    );

    expect(changes).toEqual([
      { type: 'removed', blockType: 'paragraph', text: '议程', slide: 1 },
      { type: 'added', blockType: 'paragraph', text: '议程', slide: 2 },
    ]);
  });

  it('同 sheet 同文本仅行号变化 → unchanged（行插入不扩散 modified）', () => {
    const changes = diffBlocks(
      [{ type: 'table', text: '甲 | 乙', sheet: 'S1', row: 3 }],
      [{ type: 'table', text: '甲 | 乙', sheet: 'S1', row: 4 }],
    );

    expect(changes).toEqual([
      { type: 'unchanged', blockType: 'table', text: '甲 | 乙', sheet: 'S1', row: 3 },
    ]);
  });

  it('同 sheet 内容修改 → modified 携带 sheet/row', () => {
    const changes = diffBlocks(
      [{ type: 'table', text: '旧值 | 80%', sheet: '指标', row: 2 }],
      [{ type: 'table', text: '新值 | 90%', sheet: '指标', row: 2 }],
    );

    expect(changes).toEqual([
      {
        type: 'modified',
        blockType: 'table',
        text: '新值 | 90%',
        oldText: '旧值 | 80%',
        newText: '新值 | 90%',
        sheet: '指标',
        row: 2,
      },
    ]);
  });

  it('新增 / 删除块同样携带 slide', () => {
    const changes = diffBlocks(
      [{ type: 'paragraph', text: '第一页', slide: 1 }],
      [
        { type: 'paragraph', text: '第一页', slide: 1 },
        { type: 'paragraph', text: '新增页', slide: 2 },
      ],
    );

    expect(changes[1]).toEqual({
      type: 'added',
      blockType: 'paragraph',
      text: '新增页',
      slide: 2,
    });
    expect(
      diffBlocks([{ type: 'paragraph', text: '旧页', slide: 1 }], []),
    ).toEqual([{ type: 'removed', blockType: 'paragraph', text: '旧页', slide: 1 }]);
  });
});

describe('jaccardSimilarity', () => {
  it('中文按单字、英文按词计算相似度', () => {
    expect(jaccardSimilarity('登录按钮', '登录按钮')).toBe(1);
    expect(jaccardSimilarity('登录按钮', '退出按钮')).toBeCloseTo(1 / 3);
    expect(jaccardSimilarity('release note', 'release notes')).toBeCloseTo(1 / 3);
    expect(jaccardSimilarity('', '')).toBe(1);
  });
});