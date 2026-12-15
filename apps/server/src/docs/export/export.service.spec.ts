import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { existsSync } from 'node:fs';
import { unzipSync } from 'fflate';
import type { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env.schema.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { CompareService } from '../diff/compare.service.js';
import type { AuthUser } from '../../auth/auth.types.js';
import type { CompareResult } from '../diff/diff.types.js';
import { ExportService } from './export.service.js';

const user: AuthUser = { id: 'u1', email: 'u1@example.com', role: 'USER' };

const result: CompareResult = {
  from: {
    id: 'v1',
    versionNo: 1,
    authorName: '张三',
    createdAt: new Date('2026-12-15T10:00:00Z'),
  },
  to: {
    id: 'v2',
    versionNo: 2,
    authorName: '李四',
    createdAt: new Date('2026-12-15T11:00:00Z'),
  },
  summary: { added: 1, removed: 1, modified: 1, unchanged: 1 },
  changes: [
    { type: 'added', blockType: 'paragraph', text: '新增的验收标准。' },
    { type: 'removed', blockType: 'table', text: '已删除的旧表格', sheet: 'Sheet1', row: 3 },
    {
      type: 'modified',
      blockType: 'paragraph',
      text: '新的登录说明。',
      oldText: '旧的登录说明。',
      newText: '新的登录说明。',
    },
    { type: 'unchanged', blockType: 'heading', text: '登录流程', level: 2 },
  ],
  cached: false,
  degraded: false,
};

/** 依赖 CompareService 的轻量桩：支持切换返回值/异常并记录调用参数。 */
class CompareStub {
  readonly calls: unknown[][] = [];
  result: CompareResult = result;
  error: unknown = null;

  async compare(...args: unknown[]): Promise<CompareResult> {
    this.calls.push(args);
    if (this.error) throw this.error;
    return this.result;
  }
}

interface ServiceOptions {
  fontPath?: string;
  documentName?: string | null;
}

function buildService(compare: CompareStub, options: ServiceOptions = {}): ExportService {
  const prisma = {
    docDocument: {
      findFirst: async () => (options.documentName === null ? null : { name: options.documentName ?? '需求文档' }),
    },
  } as unknown as PrismaService;

  const config = {
    get: (key: string) => (key === 'DOCS_PDF_FONT_PATH' ? options.fontPath : undefined),
  } as unknown as ConfigService<Env, true>;

  return new ExportService(compare as unknown as CompareService, prisma, config);
}

function defaultPdfFont(): string {
  if (process.platform === 'win32') return 'C:\\Windows\\Fonts\\msyh.ttc';
  return '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc';
}

describe('ExportService', () => {
  let compare: CompareStub;

  beforeEach(() => {
    compare = new CompareStub();
  });

  it('docx：以 PK 开头，标题/摘要/增删改旧文新文均写入 document.xml', async () => {
    const service = buildService(compare);

    const file = await service.export('d1', { from: 'v1', to: 'v2', format: 'docx' }, user);

    expect(file.format).toBe('docx');
    expect(file.contentType).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    expect(file.filename).toBe('需求文档-对比-V1-V2.docx');
    expect(file.buffer.subarray(0, 2).toString('latin1')).toBe('PK');

    const zip = unzipSync(new Uint8Array(file.buffer));
    const xml = Buffer.from(zip['word/document.xml']).toString('utf8');
    expect(xml).toContain('《需求文档》版本对比 V1 → V2');
    expect(xml).toContain('新增 1');
    expect(xml).toContain('删除 1');
    expect(xml).toContain('修改 1');
    expect(xml).toContain('未变 1');
    expect(xml).toContain('新增的验收标准。');
    expect(xml).toContain('旧的登录说明。');
    expect(xml).toContain('新的登录说明。');
    expect(xml).toContain('Sheet1 · 行 3');

    expect(compare.calls[0]?.[1]).toEqual({ from: 'v1', to: 'v2' });
  });

  it('pdf：格式非法 → 400 DOCS_400_EXPORT_FORMAT，且不调用对比', async () => {
    const service = buildService(compare);

    await expect(service.export('d1', { format: 'html' }, user)).rejects.toMatchObject({
      response: { code: 'DOCS_400_EXPORT_FORMAT' },
    });
    await expect(service.export('d1', { format: 'html' }, user)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(compare.calls).toHaveLength(0);
  });

  it('compare 抛 403 → 原样透出（权限校验沿用 CompareService）', async () => {
    compare.error = new ForbiddenException({
      code: 'DOCS_403_SPACE_ACCESS',
      message: '无权访问该空间',
    });
    const service = buildService(compare);

    await expect(
      service.export('d1', { from: 'v1', to: 'v2', format: 'docx' }, user),
    ).rejects.toMatchObject({ response: { code: 'DOCS_403_SPACE_ACCESS' } });
    await expect(
      service.export('d1', { from: 'v1', to: 'v2', format: 'docx' }, user),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('PDF 字体缺失 → 503 DOCS_503_PDF_FONT，并提示配置 DOCS_PDF_FONT_PATH', async () => {
    const service = buildService(compare, { fontPath: 'C:\\no-such-font\\missing.ttf' });

    await expect(service.export('d1', { format: 'pdf' }, user)).rejects.toMatchObject({
      response: {
        code: 'DOCS_503_PDF_FONT',
        message: expect.stringContaining('DOCS_PDF_FONT_PATH'),
      },
    });
  });

  const font = defaultPdfFont();
  const hasFont = existsSync(font);

  // 本机字体探测：Windows 用 msyh.ttc（PostScript 名 MicrosoftYaHei），
  // Linux 用 NotoSansCJK-Regular.ttc；字体缺失时跳过 PDF 生成断言，
  // 由上面的 503 用例覆盖无字体分支。
  (hasFont ? it : it.skip)(
    `pdf：以 %PDF 开头且中文可回读（字体 ${font}）`,
    async () => {
      const service = buildService(compare);

      const file = await service.export('d1', { from: 'v1', to: 'v2', format: 'pdf' }, user);

      expect(file.format).toBe('pdf');
      expect(file.contentType).toBe('application/pdf');
      expect(file.filename).toBe('需求文档-对比-V1-V2.pdf');
      expect(file.buffer.subarray(0, 5).toString('latin1')).toBe('%PDF-');

      const { getDocumentProxy, extractText } = await import('unpdf');
      const pdf = await getDocumentProxy(new Uint8Array(file.buffer));
      try {
        const { text } = await extractText(pdf, { mergePages: true });
        expect(text).toContain('《需求文档》版本对比 V1 → V2');
        expect(text).toContain('新增的验收标准。');
        expect(text).toContain('旧的登录说明。');
        expect(text).toContain('新的登录说明。');
      } finally {
        const destroyable = pdf as unknown as { destroy?: () => Promise<void> };
        if (typeof destroyable.destroy === 'function') {
          await destroyable.destroy().catch(() => undefined);
        }
      }
    },
    30000,
  );

  it('文档在对比后消失 → 404 DOCS_404_DOCUMENT_NOT_FOUND', async () => {
    const service = buildService(compare, { documentName: null });

    await expect(
      service.export('d1', { from: 'v1', to: 'v2', format: 'docx' }, user),
    ).rejects.toMatchObject({ response: { code: 'DOCS_404_DOCUMENT_NOT_FOUND' } });
  });
});