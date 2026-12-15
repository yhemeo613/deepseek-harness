import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { existsSync } from 'node:fs';
import { basename } from 'node:path';
import PDFDocument from 'pdfkit';
import { AlignmentType, Document, Packer, Paragraph, TextRun } from 'docx';
import type { Env } from '../../config/env.schema.js';
import type { AuthUser } from '../../auth/auth.types.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { CompareService } from '../diff/compare.service.js';
import type {
  BlockType,
  Change,
  ChangeType,
  CompareResult,
  DiffSummary,
  VersionRef,
} from '../diff/diff.types.js';

const DOCUMENT_NOT_FOUND = 'DOCS_404_DOCUMENT_NOT_FOUND';
const EXPORT_FORMAT = 'DOCS_400_EXPORT_FORMAT';
const PDF_FONT = 'DOCS_503_PDF_FONT';

export type ExportFormat = 'docx' | 'pdf';

export interface ExportQuery {
  from?: string;
  to?: string;
  format?: string;
}

export interface ExportFile {
  buffer: Buffer;
  filename: string;
  contentType: string;
  format: ExportFormat;
  from: VersionRef;
  to: VersionRef;
}

const FORMATS: readonly ExportFormat[] = ['docx', 'pdf'];

const CONTENT_TYPES: Record<ExportFormat, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf',
};

const TYPE_LABELS: Record<ChangeType, string> = {
  added: '新增',
  removed: '删除',
  modified: '修改',
  unchanged: '未变',
};

const BLOCK_LABELS: Record<BlockType, string> = {
  heading: '标题',
  paragraph: '段落',
  list: '列表',
  table: '表格',
};

/** docx 颜色（hex，无 #） */
const DOCX_COLORS: Record<ChangeType, string> = {
  added: '2E7D32',
  removed: 'C62828',
  modified: 'EF6C00',
  unchanged: '6B7280',
};

/** PDF 颜色 */
const PDF_COLORS: Record<ChangeType, string> = {
  added: '#2E7D32',
  removed: '#C62828',
  modified: '#EF6C00',
  unchanged: '#6B7280',
};

const PDF_RED = '#C62828';
const PDF_GREEN = '#2E7D32';
const PDF_TEXT = '#1F2937';
const PDF_MUTED = '#6B7280';

function parseFormat(value: string | undefined): ExportFormat {
  const format = (value ?? '').trim().toLowerCase();
  if (!FORMATS.includes(format as ExportFormat)) {
    throw new BadRequestException({
      code: EXPORT_FORMAT,
      message: 'format 必须为 docx 或 pdf',
    });
  }
  return format as ExportFormat;
}

function formatDateTime(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString('zh-CN', { hour12: false });
}

function changeLocation(change: Change): string {
  const parts: string[] = [];
  if (change.sheet) parts.push(change.sheet);
  if (typeof change.row === 'number' && change.row > 0) parts.push(`行 ${change.row}`);
  if (typeof change.slide === 'number' && change.slide > 0) parts.push(`Slide ${change.slide}`);
  return parts.join(' · ');
}

function changeHeading(change: Change): string {
  const label = BLOCK_LABELS[change.blockType] ?? change.blockType;
  const location = changeLocation(change);
  return location ? `${label} · ${location}` : label;
}

function displayText(change: Change): string {
  if (change.type === 'modified') return change.newText ?? change.text ?? '';
  if (change.type === 'removed') return change.oldText ?? change.text ?? '';
  return change.text ?? change.newText ?? change.oldText ?? '';
}

/** 文件名里去掉 Windows/Unix 非法字符，避免 Content-Disposition 出错 */
function safeFilenamePart(value: string): string {
  const cleaned = value.replace(/[\\/:*?"<>|\r\n\t]+/g, '_').trim();
  return cleaned.slice(0, 80) || '文档';
}

function exportFilename(
  documentName: string,
  from: VersionRef,
  to: VersionRef,
  format: ExportFormat,
): string {
  return `${safeFilenamePart(documentName)}-对比-V${from.versionNo}-V${to.versionNo}.${format}`;
}

function versionMeta(version: VersionRef): string {
  return `V${version.versionNo} · ${version.authorName || '-'} · ${formatDateTime(version.createdAt)}`;
}

/**
 * 对比结果导出（P3-417）。
 *
 * 复用 CompareService 完成权限、版本归属与文档校验，本服务只负责排版：
 * - docx：docx 包生成 A4 文档，保留增/删/改/未变标签与旧文/新文；
 * - pdf：PDFKit 生成 A4 文档，嵌入中文字体并按类型着色。
 */
@Injectable()
export class ExportService {
  constructor(
    private readonly compareService: CompareService,
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async export(documentId: string, query: ExportQuery, user: AuthUser): Promise<ExportFile> {
    const format = parseFormat(query.format);

    const result = await this.compareService.compare(
      documentId,
      { from: query.from, to: query.to },
      user,
    );

    const document = await this.prisma.docDocument.findFirst({
      where: { id: documentId },
      select: { name: true },
    });
    if (!document) {
      throw new NotFoundException({ code: DOCUMENT_NOT_FOUND, message: '文档不存在或已删除' });
    }

    const buffer =
      format === 'docx'
        ? await this.buildDocx(document.name, result)
        : await this.buildPdf(document.name, result);

    return {
      buffer,
      filename: exportFilename(document.name, result.from, result.to, format),
      contentType: CONTENT_TYPES[format],
      format,
      from: result.from,
      to: result.to,
    };
  }

  // ---------------------------------------------------------------- docx

  private async buildDocx(documentName: string, result: CompareResult): Promise<Buffer> {
    const title = `《${documentName}》版本对比 V${result.from.versionNo} → V${result.to.versionNo}`;

    const children: Paragraph[] = [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 120 },
        children: [new TextRun({ text: title, bold: true, size: 36, color: '1F2937' })],
      }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 120 },
        children: [
          new TextRun({
            text: `${versionMeta(result.from)}  →  ${versionMeta(result.to)}`,
            size: 18,
            color: '6B7280',
          }),
        ],
      }),
      this.docxSummary(result.summary),
      new Paragraph({
        border: { bottom: { color: 'D1D5DB', size: 6, style: 'single', space: 1 } },
        spacing: { after: 160 },
        children: [],
      }),
    ];

    if (!result.changes.length) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: '两个版本内容一致。', color: '6B7280', size: 21 })],
        }),
      );
    }

    for (const change of result.changes) {
      children.push(this.docxChangeHeading(change));

      if (change.type === 'modified') {
        children.push(
          this.docxTextParagraph(
            change.oldText ?? change.text ?? '',
            { color: 'C62828', strike: true, prefix: '旧：' },
          ),
        );
        children.push(
          this.docxTextParagraph(
            change.newText ?? change.text ?? '',
            { color: '2E7D32', prefix: '新：' },
          ),
        );
        continue;
      }

      children.push(
        this.docxTextParagraph(displayText(change), {
          color: DOCX_COLORS[change.type],
          strike: change.type === 'removed',
          bold: change.blockType === 'heading' || (change.level ?? 0) > 0,
        }),
      );
    }

    const doc = new Document({
      creator: 'TianShu Docs',
      title,
      sections: [
        {
          properties: {
            page: {
              size: { width: 11906, height: 16838 },
              margin: { top: 1134, right: 1134, bottom: 1134, left: 1134 },
            },
          },
          children,
        },
      ],
    });

    return Packer.toBuffer(doc);
  }

  private docxSummary(summary: DiffSummary): Paragraph {
    const item = (label: string, value: number, color: string): TextRun =>
      new TextRun({ text: `${label} ${value}`, bold: true, size: 20, color });
    return new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 120 },
      children: [
        item('新增', summary.added, DOCX_COLORS.added),
        new TextRun({ text: '   ·   ', size: 20, color: '9CA3AF' }),
        item('删除', summary.removed, DOCX_COLORS.removed),
        new TextRun({ text: '   ·   ', size: 20, color: '9CA3AF' }),
        item('修改', summary.modified, DOCX_COLORS.modified),
        new TextRun({ text: '   ·   ', size: 20, color: '9CA3AF' }),
        item('未变', summary.unchanged, DOCX_COLORS.unchanged),
      ],
    });
  }

  private docxChangeHeading(change: Change): Paragraph {
    return new Paragraph({
      spacing: { before: 120, after: 60 },
      children: [
        new TextRun({
          text: `[${TYPE_LABELS[change.type]}] `,
          bold: true,
          size: 20,
          color: DOCX_COLORS[change.type],
        }),
        new TextRun({ text: changeHeading(change), size: 18, color: '6B7280' }),
      ],
    });
  }

  private docxTextParagraph(
    text: string,
    options: { color: string; strike?: boolean; bold?: boolean; prefix?: string },
  ): Paragraph {
    const lines = String(text ?? '').split(/\r?\n/);
    const children = lines.map(
      (line, index) =>
        new TextRun({
          text: `${index === 0 ? (options.prefix ?? '') : ''}${line}`,
          size: 21,
          color: options.color,
          strike: options.strike,
          bold: options.bold,
          break: index > 0 ? 1 : undefined,
        }),
    );
    if (!children.length) {
      children.push(new TextRun({ text: options.prefix ?? '', size: 21, color: options.color }));
    }
    return new Paragraph({
      spacing: { after: 80 },
      indent: { left: 360 },
      children,
    });
  }

  // ---------------------------------------------------------------- pdf

  private async buildPdf(documentName: string, result: CompareResult): Promise<Buffer> {
    const fontPath = this.resolvePdfFontPath();
    if (!existsSync(fontPath)) {
      throw new ServiceUnavailableException({
        code: PDF_FONT,
        message: `PDF 中文字体不存在：${fontPath}。请安装中文字体或通过 DOCS_PDF_FONT_PATH 配置可用字体路径`,
      });
    }

    const title = `《${documentName}》版本对比 V${result.from.versionNo} → V${result.to.versionNo}`;
    const doc = new PDFDocument({
      size: 'A4',
      margin: 56,
      info: { Title: title, Creator: 'TianShu Docs' },
    });
    this.applyPdfFont(doc, fontPath);

    const chunks: Buffer[] = [];
    const finished = new Promise<Buffer>((resolve, reject) => {
      doc.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
    });

    try {
      this.renderPdf(doc, title, result);
    } catch (error) {
      doc.end();
      throw error;
    }
    doc.end();
    return finished;
  }

  private resolvePdfFontPath(): string {
    const configured = this.config.get('DOCS_PDF_FONT_PATH', { infer: true });
    if (configured && configured.trim()) return configured.trim();
    if (process.platform === 'win32') return 'C:\\Windows\\Fonts\\msyh.ttc';
    return '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc';
  }

  /**
   * PDFKit 对 .ttc 需要传 PostScript 字体名（第二参数并非 family name）。
   * 已知平台默认集合用候选名逐个尝试；.ttf 直接加载。
   */
  private applyPdfFont(doc: PDFKit.PDFDocument, fontPath: string): void {
    const candidates = this.pdfFontCandidates(fontPath);
    let lastError: unknown = null;
    for (const name of candidates) {
      try {
        if (name) doc.font(fontPath, name);
        else doc.font(fontPath);
        return;
      } catch (error) {
        lastError = error;
      }
    }

    const detail = lastError instanceof Error ? lastError.message : String(lastError ?? '');
    throw new ServiceUnavailableException({
      code: PDF_FONT,
      message: `PDF 中文字体加载失败：${fontPath}${detail ? `（${detail}）` : ''}。请通过 DOCS_PDF_FONT_PATH 配置可用的 TTF/受支持 TTC 字体`,
    });
  }

  private pdfFontCandidates(fontPath: string): (string | null)[] {
    if (!/\.ttc$/i.test(fontPath)) return [null];
    const file = basename(fontPath).toLowerCase();
    if (file.startsWith('msyh')) return ['MicrosoftYaHei', 'MicrosoftYaHeiUI'];
    if (file.includes('notosanscjk')) {
      return [
        'NotoSansCJKsc-Regular',
        'NotoSansCJK-Regular',
        'NotoSansCJKtc-Regular',
        'NotoSansCJKjp-Regular',
        'NotoSansCJKkr-Regular',
      ];
    }
    if (file.includes('simsun')) return ['SimSun', 'NSimSun'];
    // 未知集合：尝试作为单字体打开，失败会抛错并返 503
    return [null];
  }

  private renderPdf(doc: PDFKit.PDFDocument, title: string, result: CompareResult): void {
    doc.fontSize(18).fillColor(PDF_TEXT).text(title, { align: 'center' });
    doc.moveDown(0.3);
    doc
      .fontSize(9)
      .fillColor(PDF_MUTED)
      .text(`${versionMeta(result.from)}  →  ${versionMeta(result.to)}`, { align: 'center' });
    doc.moveDown(0.5);

    const summary = result.summary;
    doc.fontSize(11).fillColor(PDF_COLORS.added).text(`新增 ${summary.added}`, { continued: true });
    doc.fillColor(PDF_MUTED).text('   ·   ', { continued: true });
    doc.fillColor(PDF_COLORS.removed).text(`删除 ${summary.removed}`, { continued: true });
    doc.fillColor(PDF_MUTED).text('   ·   ', { continued: true });
    doc.fillColor(PDF_COLORS.modified).text(`修改 ${summary.modified}`, { continued: true });
    doc.fillColor(PDF_MUTED).text('   ·   ', { continued: true });
    doc.fillColor(PDF_COLORS.unchanged).text(`未变 ${summary.unchanged}`);
    doc.moveDown(0.5);

    doc
      .moveTo(doc.page.margins.left, doc.y)
      .lineTo(doc.page.width - doc.page.margins.right, doc.y)
      .strokeColor('#D1D5DB')
      .stroke();
    doc.moveDown(0.6);

    if (!result.changes.length) {
      doc.fontSize(10.5).fillColor(PDF_MUTED).text('两个版本内容一致。', { indent: 8 });
      return;
    }

    for (const change of result.changes) {
      const color = PDF_COLORS[change.type];
      doc
        .fontSize(10)
        .fillColor(color)
        .text(`[${TYPE_LABELS[change.type]}]`, { continued: true });
      doc.fillColor(PDF_MUTED).text(` ${changeHeading(change)}`);
      doc.moveDown(0.2);

      if (change.type === 'modified') {
        doc
          .fontSize(10.5)
          .fillColor(PDF_RED)
          .text(`旧：${change.oldText ?? change.text ?? ''}`, { indent: 12, strike: true });
        doc
          .fontSize(10.5)
          .fillColor(PDF_GREEN)
          .text(`新：${change.newText ?? change.text ?? ''}`, { indent: 12 });
      } else {
        const textColor =
          change.type === 'added'
            ? PDF_GREEN
            : change.type === 'removed'
              ? PDF_RED
              : PDF_TEXT;
        doc
          .fontSize(change.blockType === 'heading' ? 12 : 10.5)
          .fillColor(textColor)
          .text(displayText(change) || '（空）', {
            indent: 12,
            strike: change.type === 'removed',
          });
      }
      doc.moveDown(0.45);
    }
  }
}