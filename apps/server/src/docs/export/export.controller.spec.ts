import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { AuditRecordInput, AuditService } from '../../common/audit/audit.service.js';
import type { AuthUser } from '../../auth/auth.types.js';
import type { VersionRef } from '../diff/diff.types.js';
import type { ExportFile, ExportService } from './export.service.js';
import { ExportController } from './export.controller.js';

const user: AuthUser = { id: 'u1', email: 'u1@example.com', role: 'USER' };

const from: VersionRef = {
  id: 'v1',
  versionNo: 1,
  authorName: '张三',
  createdAt: new Date('2026-12-15T10:00:00Z'),
};
const to: VersionRef = {
  id: 'v2',
  versionNo: 2,
  authorName: '李四',
  createdAt: new Date('2026-12-15T11:00:00Z'),
};

function buildRequest(): Request {
  return {
    method: 'GET',
    originalUrl: '/api/v1/docs/documents/d1/compare/export?from=v1&to=v2&format=docx',
    headers: { 'user-agent': 'jest-agent' },
    ip: '127.0.0.1',
  } as unknown as Request;
}

function buildResponse(): { res: Response; headers: Record<string, string>; sent: Buffer[] } {
  const headers: Record<string, string> = {};
  const sent: Buffer[] = [];
  const res = {
    setHeader: (name: string, value: string) => {
      headers[name.toLowerCase()] = value;
    },
    send: (body: Buffer) => {
      sent.push(body);
    },
  } as unknown as Response;
  return { res, headers, sent };
}

describe('ExportController', () => {
  it('成功：写审计（format/from/to/IP/UA）并返回附件流', async () => {
    const file: ExportFile = {
      buffer: Buffer.from('PK-docx'),
      filename: '需求文档-对比-V1-V2.docx',
      contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      format: 'docx',
      from,
      to,
    };
    const service = { export: async () => file } as unknown as ExportService;
    const records: AuditRecordInput[] = [];
    const audit = {
      record: async (input: AuditRecordInput) => {
        records.push(input);
      },
    } as unknown as AuditService;
    const controller = new ExportController(service, audit);
    const { res, headers, sent } = buildResponse();

    await controller.export('d1', 'v1', 'v2', 'docx', user, buildRequest(), res);

    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      module: 'docs:compare',
      action: 'export',
      targetId: 'v2',
      actorId: 'u1',
      ip: '127.0.0.1',
      userAgent: 'jest-agent',
      body: { format: 'docx', from: 'v1', to: 'v2' },
      after: { format: 'docx', from: 'v1', to: 'v2', size: 7 },
      success: true,
    });
    expect(headers['content-type']).toBe(file.contentType);
    expect(headers['content-disposition']).toContain("filename*=UTF-8''");
    expect(headers['content-disposition']).toContain(
      encodeURIComponent('需求文档-对比-V1-V2.docx'),
    );
    expect(sent).toHaveLength(1);
    expect(sent[0].toString()).toBe('PK-docx');
  });

  it('失败：非法 format 记 success=false 后原样抛出', async () => {
    const error = new BadRequestException({
      code: 'DOCS_400_EXPORT_FORMAT',
      message: 'format 必须为 docx 或 pdf',
    });
    const service = {
      export: async () => {
        throw error;
      },
    } as unknown as ExportService;
    const records: AuditRecordInput[] = [];
    const audit = {
      record: async (input: AuditRecordInput) => {
        records.push(input);
      },
    } as unknown as AuditService;
    const controller = new ExportController(service, audit);
    const { res, sent } = buildResponse();

    await expect(
      controller.export('d1', undefined, undefined, 'html', user, buildRequest(), res),
    ).rejects.toBe(error);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      module: 'docs:compare',
      action: 'export',
      body: { format: 'html', from: null, to: null },
      success: false,
    });
    expect(sent).toHaveLength(0);
  });

  it('失败：CompareService 抛 403 时同样记录审计', async () => {
    const error = new ForbiddenException({
      code: 'DOCS_403_SPACE_ACCESS',
      message: '无权访问该空间',
    });
    const service = {
      export: async () => {
        throw error;
      },
    } as unknown as ExportService;
    const records: AuditRecordInput[] = [];
    const audit = {
      record: async (input: AuditRecordInput) => {
        records.push(input);
      },
    } as unknown as AuditService;
    const controller = new ExportController(service, audit);
    const { res } = buildResponse();

    await expect(
      controller.export('d1', 'v1', 'v2', 'pdf', user, buildRequest(), res),
    ).rejects.toBe(error);
    expect(records[0]?.success).toBe(false);
    expect(records[0]?.errorMessage).toContain('无权访问');
  });
});