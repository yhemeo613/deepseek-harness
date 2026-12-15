import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { strToU8, zipSync } from 'fflate';
import { PreviewService } from './preview.service.js';
import type { BlobStore } from '../storage/blob-store.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { AuthUser } from '../../auth/auth.types.js';

const user: AuthUser = { id: 'u1', email: 'u1@example.com', role: 'USER' };
const date = new Date('2026-12-15T10:00:00Z');

const XLSX_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const PKG_REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const OFFICE_REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PPTX_NS = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const DRAWING_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';

function buildXlsx(): Buffer {
  return Buffer.from(
    zipSync({
      'xl/workbook.xml': strToU8(
        `<?xml version="1.0"?><workbook xmlns="${XLSX_NS}" xmlns:r="${OFFICE_REL_NS}">` +
          '<sheets><sheet name="数据" sheetId="1" r:id="rId1"/></sheets></workbook>',
      ),
      'xl/_rels/workbook.xml.rels': strToU8(
        `<?xml version="1.0"?><Relationships xmlns="${PKG_REL_NS}">` +
          '<Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/>' +
          '</Relationships>',
      ),
      'xl/sharedStrings.xml': strToU8(
        `<?xml version="1.0"?><sst xmlns="${XLSX_NS}"><si><t>姓名</t></si></sst>`,
      ),
      'xl/worksheets/sheet1.xml': strToU8(
        `<?xml version="1.0"?><worksheet xmlns="${XLSX_NS}"><sheetData>` +
          '<row r="1"><c r="A1" t="s"><v>0</v></c>' +
          '<c r="B1" t="inlineStr"><is><t>张三</t></is></c></row>' +
          '</sheetData></worksheet>',
      ),
    }),
  );
}

function buildPptx(): Buffer {
  return Buffer.from(
    zipSync({
      'ppt/slides/slide1.xml': strToU8(
        `<?xml version="1.0"?><p:sld xmlns:p="${PPTX_NS}" xmlns:a="${DRAWING_NS}">` +
          '<p:cSld><p:spTree><p:sp><p:txBody>' +
          '<a:p><a:r><a:t>标题</a:t></a:r></a:p>' +
          '<a:p><a:r><a:t>正</a:t></a:r><a:r><a:t>文</a:t></a:r></a:p>' +
          '</p:txBody></p:sp></p:spTree></p:cSld></p:sld>',
      ),
    }),
  );
}

interface Stub {
  (...args: any[]): Promise<any>;
  calls: any[][];
  setImpl(impl: (...args: any[]) => any): void;
}

/** 与 compare.service.spec 相同的轻量调用记录桩（ESM 下不依赖 jest.fn）。 */
function stub(impl: (...args: any[]) => any): Stub {
  let current = impl;
  const fn = ((...args: any[]) => {
    fn.calls.push(args);
    return Promise.resolve(current(...args));
  }) as Stub;
  fn.calls = [];
  fn.setImpl = (next) => {
    current = next;
  };
  return fn;
}

function buildDocument(ext: string) {
  return {
    id: 'd1',
    spaceId: 's1',
    folderId: null,
    path: `文档.${ext}`,
    name: '文档',
    ext,
    currentVersionId: 'v1',
    currentVersionNo: 1,
    size: 1,
    ownerId: 'u1',
    status: 'ACTIVE',
    createdAt: date,
    updatedAt: date,
  };
}

function buildVersion(blobSha = 'sha1') {
  return {
    id: 'v1',
    documentId: 'd1',
    versionNo: 1,
    blobSha,
    size: 1,
    message: '初稿',
    authorId: 'u1',
    authorName: 'u1@example.com',
    action: 'CREATE',
    changeStat: null,
    createdAt: date,
  };
}

const internalSpace = {
  id: 's1',
  name: '产品文档',
  slug: 'product-docs',
  visibility: 'INTERNAL',
  status: 'ACTIVE',
  ownerId: 'u9',
};

function buildPrisma(options: {
  document?: ReturnType<typeof buildDocument>;
  space?: typeof internalSpace;
  member?: { role: string } | null;
  version?: ReturnType<typeof buildVersion>;
}) {
  const document = options.document ?? buildDocument('xlsx');
  const space = options.space ?? internalSpace;
  const version = options.version ?? buildVersion();

  return {
    docDocument: { findFirst: stub(async () => document) },
    docSpace: { findFirst: stub(async () => space) },
    docSpaceMember: { findUnique: stub(async () => options.member ?? null) },
    docVersion: {
      findFirst: stub(async ({ where }: { where: { id?: string; documentId?: string } }) => {
        if (where.documentId !== undefined && where.documentId !== 'd1') return null;
        if (where.id !== undefined && where.id !== version.id) return null;
        return version;
      }),
      findUnique: stub(async ({ where }: { where: { id: string } }) =>
        where.id === version.id ? version : null,
      ),
    },
  };
}

function buildBlobStore(buffer: Buffer): BlobStore {
  return {
    put: async () => undefined,
    get: async () => buffer,
    exists: async () => true,
    delete: async () => undefined,
  };
}

function buildService(prisma: ReturnType<typeof buildPrisma>, blobStore: BlobStore) {
  return new PreviewService(prisma as unknown as PrismaService, blobStore);
}

describe('PreviewService', () => {
  it('xlsx → sheets 结构', async () => {
    const prisma = buildPrisma({ document: buildDocument('xlsx') });
    const service = buildService(prisma, buildBlobStore(buildXlsx()));

    await expect(service.preview('d1', {}, user)).resolves.toEqual({
      ext: 'xlsx',
      kind: 'xlsx',
      sheets: [{ name: '数据', rows: [['姓名', '张三']] }],
      degraded: false,
    });
  });

  it('pptx → slides 结构', async () => {
    const prisma = buildPrisma({ document: buildDocument('pptx') });
    const service = buildService(prisma, buildBlobStore(buildPptx()));

    await expect(service.preview('d1', {}, user)).resolves.toEqual({
      ext: 'pptx',
      kind: 'pptx',
      slides: [{ index: 1, paragraphs: ['标题', '正文'] }],
      degraded: false,
    });
  });

  it('其他格式 → extractBlocks 的 blocks', async () => {
    const prisma = buildPrisma({ document: buildDocument('html') });
    const service = buildService(
      prisma,
      buildBlobStore(Buffer.from('<h1>标题</h1><p>正文</p>', 'utf8')),
    );

    await expect(service.preview('d1', {}, user)).resolves.toEqual({
      ext: 'html',
      kind: 'blocks',
      blocks: [
        { type: 'heading', text: '标题', level: 1 },
        { type: 'paragraph', text: '正文' },
      ],
      degraded: false,
    });
  });

  it('PRIVATE 空间非成员 → 403 DOCS_403_SPACE_ACCESS', async () => {
    const prisma = buildPrisma({
      space: { ...internalSpace, visibility: 'PRIVATE', ownerId: 'other' },
    });
    const service = buildService(prisma, buildBlobStore(buildXlsx()));

    await expect(service.preview('d1', {}, user)).rejects.toMatchObject({
      response: { code: 'DOCS_403_SPACE_ACCESS' },
    });
    await expect(service.preview('d1', {}, user)).rejects.toThrow(ForbiddenException);
  });

  it('版本不属于该文档 → 404 DOCS_404_VERSION_NOT_FOUND', async () => {
    const prisma = buildPrisma({});
    const service = buildService(prisma, buildBlobStore(buildXlsx()));

    await expect(service.preview('d1', { versionId: 'v-other' }, user)).rejects.toMatchObject({
      response: { code: 'DOCS_404_VERSION_NOT_FOUND' },
    });
    await expect(service.preview('d1', { versionId: 'v-other' }, user)).rejects.toThrow(
      NotFoundException,
    );
  });
});