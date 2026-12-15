/** 检索文本工具：HTML → 纯文本、命中片段、目录路径。 */

const ENTITY_MAP: Record<string, string> = {
  '&nbsp;': ' ',
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
};

/** 去掉脚本/样式/注释/标签并解码常用实体，供标题与正文检索。 */
export function htmlToText(html: string): string {
  if (!html) return '';
  return html
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(p|div|li|tr|h[1-6]|table|blockquote)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, (entity) => ENTITY_MAP[entity.toLowerCase()] ?? ' ')
    .replace(/[ \t\r\f\v]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

/** 以命中词为中心截取片段，前后各 radius 个字符。 */
export function makeSnippet(text: string, query: string, radius = 60): string {
  const source = text.replace(/\s+/g, ' ').trim();
  if (!source) return '';
  const index = source.toLowerCase().indexOf(query.toLowerCase());
  if (index < 0) return source.slice(0, radius * 2) + (source.length > radius * 2 ? '…' : '');
  const start = Math.max(0, index - radius);
  const end = Math.min(source.length, index + query.length + radius);
  return `${start > 0 ? '…' : ''}${source.slice(start, end)}${end < source.length ? '…' : ''}`;
}

/** 文档 path → 目录路径（不含文件名）。 */
export function folderPathOf(path: string): string {
  const index = path.lastIndexOf('/');
  return index >= 0 ? path.slice(0, index) : '';
}

/** 文本类扩展名可直接按 utf8 建索引。 */
export function isTextDocument(ext: string): boolean {
  return ['html', 'htm', 'md', 'txt'].includes(ext.toLowerCase());
}