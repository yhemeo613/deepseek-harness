import { strToU8, zipSync } from 'fflate';
import { extractDocxBlocks } from './docx.extractor.js';
import { extractHtmlBlocks } from './html.extractor.js';
import { extractPptx, parsePptx } from './pptx.extractor.js';
import { extractTextBlocks } from './text.extractor.js';
import { extractXlsx, parseXlsx } from './xlsx.extractor.js';

const DOCX_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const XLSX_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const PKG_REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const OFFICE_REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PPTX_NS = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const DRAWING_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';

function buildDocx(documentXml: string): Buffer {
  const zip = zipSync({
    '[Content_Types].xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '</Types>',
    ),
    'word/document.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="${DOCX_NS}"><w:body>${documentXml}</w:body></w:document>`,
    ),
  });
  return Buffer.from(zip);
}

/** 最小 xlsx：两个 sheet、共享字符串（含富文本）、inlineStr、稀疏行/列。 */
function buildXlsx(): Buffer {
  return Buffer.from(
    zipSync({
      '[Content_Types].xml': strToU8(
        '<?xml version="1.0" encoding="UTF-8"?>' +
          '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
          '<Default Extension="xml" ContentType="application/xml"/>' +
          '</Types>',
      ),
      'xl/workbook.xml': strToU8(
        `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="${XLSX_NS}" xmlns:r="${OFFICE_REL_NS}">` +
          '<sheets><sheet name="数据" sheetId="1" r:id="rId1"/><sheet name="汇总" sheetId="2" r:id="rId2"/></sheets>' +
          '</workbook>',
      ),
      'xl/_rels/workbook.xml.rels': strToU8(
        `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${PKG_REL_NS}">` +
          '<Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/>' +
          '<Relationship Id="rId2" Type="worksheet" Target="/xl/worksheets/sheet2.xml"/>' +
          '</Relationships>',
      ),
      'xl/sharedStrings.xml': strToU8(
        `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="${XLSX_NS}">` +
          '<si><t>名称</t></si>' +
          '<si><r><t>富</t></r><r><t>文本</t></r></si>' +
          '</sst>',
      ),
      'xl/worksheets/sheet1.xml': strToU8(
        `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="${XLSX_NS}"><sheetData>` +
          '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c>' +
          '<c r="C1" t="inlineStr"><is><t>内联</t></is></c></row>' +
          '<row r="3"><c r="C3"><v>42</v></c><c r="A3" t="str"><v>回填</v></c></row>' +
          '</sheetData></worksheet>',
      ),
      'xl/worksheets/sheet2.xml': strToU8(
        `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="${XLSX_NS}"><sheetData>` +
          '<row r="1"><c r="A1" t="b"><v>1</v></c></row>' +
          '</sheetData></worksheet>',
      ),
    }),
  );
}

function slideXml(paragraphs: string[]): string {
  return (
    `<?xml version="1.0" encoding="UTF-8"?><p:sld xmlns:p="${PPTX_NS}" xmlns:a="${DRAWING_NS}">` +
    '<p:cSld><p:spTree><p:sp><p:txBody>' +
    paragraphs.join('') +
    '<a:p><a:pPr/><a:r><a:endParaRPr/></a:r></a:p>' +
    '</p:txBody></p:sp></p:spTree></p:cSld></p:sld>'
  );
}

/** 最小 pptx：slide1/2/10，验证数字排序与段内多 run 拼接、空段落跳过。 */
function buildPptx(): Buffer {
  return Buffer.from(
    zipSync({
      '[Content_Types].xml': strToU8(
        '<?xml version="1.0" encoding="UTF-8"?>' +
          '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
          '<Default Extension="xml" ContentType="application/xml"/>' +
          '</Types>',
      ),
      'ppt/slides/slide1.xml': strToU8(
        slideXml([
          '<a:p><a:r><a:t>标题</a:t></a:r></a:p>',
          '<a:p><a:r><a:t>第一</a:t></a:r><a:r><a:t>页</a:t></a:r></a:p>',
        ]),
      ),
      'ppt/slides/slide2.xml': strToU8(slideXml(['<a:p><a:r><a:t>第二页</a:t></a:r></a:p>'])),
      'ppt/slides/slide10.xml': strToU8(slideXml(['<a:p><a:r><a:t>第十页</a:t></a:r></a:p>'])),
    }),
  );
}

describe('extractHtmlBlocks', () => {
  it('忽略 style/script/class，保留 h2/p/li/table 并解码实体', () => {
    const html = `<!doctype html><html><head>
      <style>.title { color: #f00; }</style>
      <script>console.log('不应出现')</script>
      </head><body>
      <h2 class="title" style="color:red">需求 &amp; 验收</h2>
      <p class="lead" style="font-size:12px">第一段&nbsp;说明</p>
      <ul><li>条目一</li></ul>
      <table class="grid"><tr><th>名称</th><th>值</th></tr><tr><td>覆盖率</td><td>80%</td></tr></table>
      </body></html>`;

    const blocks = extractHtmlBlocks(html);

    expect(blocks).toEqual([
      { type: 'heading', text: '需求 & 验收', level: 2 },
      { type: 'paragraph', text: '第一段 说明' },
      { type: 'list', text: '条目一' },
      { type: 'table', text: '名称 | 值 / 覆盖率 | 80%' },
    ]);
    expect(blocks.map((block) => block.text).join(' ')).not.toContain('color');
    expect(blocks.map((block) => block.text).join(' ')).not.toContain('不应出现');
  });

  it('空段落与纯空白块被丢弃', () => {
    expect(extractHtmlBlocks('<p> </p><p></p><h3> </h3>')).toEqual([]);
  });
});

describe('extractTextBlocks', () => {
  it('按标题与空行拆块', () => {
    const markdown = '# 标题\n\n第一段\n仍在第一段\n\n## 小节\n\n- 列表项\n';
    expect(extractTextBlocks(markdown)).toEqual([
      { type: 'heading', text: '标题', level: 1 },
      { type: 'paragraph', text: '第一段 仍在第一段' },
      { type: 'heading', text: '小节', level: 2 },
      { type: 'paragraph', text: '- 列表项' },
    ]);
  });
});

describe('extractDocxBlocks', () => {
  it('解析标题样式、段落与表格（fflate 现场构造 docx）', () => {
    const documentXml = `
      <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>方案概述</w:t></w:r></w:p>
      <w:p><w:r><w:t>第一段正文</w:t></w:r><w:r><w:t>，含补充说明。</w:t></w:r></w:p>
      <w:tbl>
        <w:tr><w:tc><w:p><w:r><w:t>指标</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>目标</w:t></w:r></w:p></w:tc></w:tr>
        <w:tr><w:tc><w:p><w:r><w:t>时延</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>200ms</w:t></w:r></w:p></w:tc></w:tr>
      </w:tbl>
      <w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>验收</w:t></w:r></w:p>`;

    const result = extractDocxBlocks(buildDocx(documentXml));

    expect(result.degraded).toBe(false);
    expect(result.blocks).toEqual([
      { type: 'heading', text: '方案概述', level: 1 },
      { type: 'paragraph', text: '第一段正文，含补充说明。' },
      { type: 'table', text: '指标 | 目标 / 时延 | 200ms' },
      { type: 'heading', text: '验收', level: 2 },
    ]);
  });

  it('非 docx 二进制 → 空块并标记 degraded', () => {
    expect(extractDocxBlocks(Buffer.from('not a zip'))).toEqual({
      blocks: [],
      degraded: true,
    });
  });
});

describe('parseXlsx / extractXlsx', () => {
  it('解析 sheet 名、共享字符串、富文本、inlineStr，并按行列补空', () => {
    const result = parseXlsx(buildXlsx());

    expect(result.degraded).toBe(false);
    expect(result.sheets).toEqual([
      {
        name: '数据',
        rows: [
          ['名称', '富文本', '内联'],
          [],
          ['回填', '', '42'],
        ],
      },
      { name: '汇总', rows: [['1']] },
    ]);
  });

  it('每个非空行生成 table Block，携带 sheet 与 1-based 行号', () => {
    expect(extractXlsx(buildXlsx())).toEqual({
      blocks: [
        { type: 'table', text: '名称 | 富文本 | 内联', sheet: '数据', row: 1 },
        { type: 'table', text: '回填 |  | 42', sheet: '数据', row: 3 },
        { type: 'table', text: '1', sheet: '汇总', row: 1 },
      ],
      degraded: false,
    });
  });

  it('非 xlsx 二进制 → 空结果并标记 degraded', () => {
    expect(parseXlsx(Buffer.from('not a zip'))).toEqual({ sheets: [], degraded: true });
    expect(extractXlsx(Buffer.from('not a zip'))).toEqual({ blocks: [], degraded: true });
  });
});

describe('parsePptx / extractPptx', () => {
  it('按 slide 数字排序，段内 a:t 拼接，空段落跳过', () => {
    const result = parsePptx(buildPptx());

    expect(result.degraded).toBe(false);
    expect(result.slides).toEqual([
      { index: 1, paragraphs: ['标题', '第一页'] },
      { index: 2, paragraphs: ['第二页'] },
      { index: 3, paragraphs: ['第十页'] },
    ]);
  });

  it('每段生成 paragraph Block，携带 slide 页码', () => {
    expect(extractPptx(buildPptx())).toEqual({
      blocks: [
        { type: 'paragraph', text: '标题', slide: 1 },
        { type: 'paragraph', text: '第一页', slide: 1 },
        { type: 'paragraph', text: '第二页', slide: 2 },
        { type: 'paragraph', text: '第十页', slide: 3 },
      ],
      degraded: false,
    });
  });

  it('非 pptx 二进制 → 空结果并标记 degraded', () => {
    expect(parsePptx(Buffer.from('not a zip'))).toEqual({ slides: [], degraded: true });
    expect(extractPptx(Buffer.from('not a zip'))).toEqual({ blocks: [], degraded: true });
  });
});