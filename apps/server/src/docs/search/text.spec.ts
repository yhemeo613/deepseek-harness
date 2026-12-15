import { describe, expect, it } from '@jest/globals';
import { folderPathOf, htmlToText, makeSnippet } from './text.js';

describe('search text helpers', () => {
  it('HTML → 纯文本：去脚本/样式/标签并解码实体', () => {
    const html = `
      <style>.a{color:red}</style>
      <script>alert('x')</script>
      <h1>登录改版</h1>
      <p>支持手机号 &amp; 验证码，&nbsp;验收标准见下。</p>
      <ul><li>第一条</li><li>第二条</li></ul>
    `;
    const text = htmlToText(html);
    expect(text).toContain('登录改版');
    expect(text).toContain('支持手机号 & 验证码');
    expect(text).toContain('第一条');
    expect(text).not.toContain('alert');
    expect(text).not.toContain('color:red');
    expect(text).not.toContain('<h1>');
  });

  it('makeSnippet 以命中词为中心并加省略号', () => {
    const text = '前'.repeat(100) + '验收标准' + '后'.repeat(100);
    const snippet = makeSnippet(text, '验收标准', 10);
    expect(snippet).toContain('验收标准');
    expect(snippet.startsWith('…')).toBe(true);
    expect(snippet.endsWith('…')).toBe(true);
    expect(snippet.length).toBeLessThan(40);
  });

  it('folderPathOf 返回目录且根目录为空串', () => {
    expect(folderPathOf('产品/需求/登录.html')).toBe('产品/需求');
    expect(folderPathOf('登录.html')).toBe('');
  });
});