/**
 * xlsx 结构化解析：fflate 解压后读取 workbook/rels/sharedStrings/worksheet。
 *
 * 只做「预览与对比」需要的最小解析：
 * - 共享字符串（含富文本 `<r><t>`）、inlineStr 与普通 `<v>` 单元格
 * - 按 `r` 属性还原行列位置，缺列补空、缺行保留空行（行号即真实行号）
 * - 阈值（sheet/行/列）用于约束不可信文件的内存占用，超限标记 degraded
 */

import { XMLParser } from 'fast-xml-parser';
import { unzipSync } from 'fflate';
import type { Block, ExtractResult } from '../diff.types.js';

export interface XlsxSheet {
  name: string;
  rows: string[][];
}

export interface XlsxParseResult {
  sheets: XlsxSheet[];
  degraded: boolean;
}

type XmlNode = Record<string, unknown>;

/** 最多解析 50 个 sheet；超出部分丢弃并标记 degraded。 */
const MAX_SHEETS = 50;
/** 每个 sheet 最多保留 5000 行（含空行占位）。 */
const MAX_ROWS = 5000;
/** 列上限：防止 `XFD1048575` 之类的稀疏引用撑爆数组。 */
const MAX_COLUMNS = 256;

const CELL_REF_PATTERN = /^([A-Za-z]+)(\d+)$/;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  trimValues: false,
  parseTagValue: false,
  parseAttributeValue: false,
});

function asArray(value: unknown): unknown[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

function asNode(value: unknown): XmlNode | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  return value as XmlNode;
}

function childNode(node: unknown, tag: string): XmlNode | undefined {
  const record = asNode(node);
  if (!record) return undefined;
  return asNode(record[tag]);
}

function attribute(node: unknown, name: string): string | undefined {
  const record = asNode(node);
  if (!record) return undefined;
  // fast-xml-parser 默认把属性放在节点自身（@_name）；preserveOrder 时才在 ':@'
  const direct = record[`@_${name}`];
  if (typeof direct === 'string') return direct;
  const attrs = asNode(record[':@']);
  const value = attrs?.[`@_${name}`];
  return typeof value === 'string' ? value : undefined;
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_match, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_match, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

/** 文本节点可能是裸字符串，也可能带属性时变成 `{ '#text': ... }`。 */
function textOf(value: unknown): string {
  if (typeof value === 'string') return decodeXmlEntities(value);
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  const record = asNode(value);
  const text = record?.['#text'];
  return typeof text === 'string' ? decodeXmlEntities(text) : '';
}

function concatText(value: unknown): string {
  return asArray(value)
    .map((item) => textOf(item))
    .join('');
}

/** `<si>` / `<is>`：直接 `<t>` 或富文本 `<r><t>` 拼接。 */
function richTextValue(node: unknown): string {
  const record = asNode(node);
  if (!record) return '';
  const direct = concatText(record.t);
  if (direct) return direct;
  return asArray(record.r)
    .map((run) => concatText(asNode(run)?.t))
    .join('');
}

function parseSharedStrings(xml: string): string[] {
  const document = asNode(parser.parse(xml));
  const sst = childNode(document, 'sst') ?? document;
  return asArray(sst?.si).map((item) => richTextValue(item));
}

interface CellRef {
  row: number;
  column: number;
}

/** 行节点的 `r` 属性是纯数字（如 `"3"`），与单元格引用 `C3` 分开解析。 */
function parseRowNumber(value: string | undefined): number | null {
  if (!value) return null;
  const row = Number(value);
  return Number.isInteger(row) && row >= 1 ? row : null;
}

/** `C3` → { row: 3, column: 3 }；非法引用返回 null。 */
function parseCellRef(ref: string | undefined): CellRef | null {
  if (!ref) return null;
  const matched = ref.match(CELL_REF_PATTERN);
  if (!matched) return null;

  let column = 0;
  for (const char of matched[1].toUpperCase()) {
    column = column * 26 + (char.charCodeAt(0) - 64);
  }
  const row = Number(matched[2]);
  if (!Number.isInteger(row) || row < 1 || column < 1) return null;
  return { row, column };
}

function cellValue(cell: XmlNode, sharedStrings: string[], state: { degraded: boolean }): string {
  const type = attribute(cell, 't');
  if (type === 's') {
    const index = Number(textOf(cell.v).trim());
    if (!Number.isInteger(index) || index < 0 || index >= sharedStrings.length) {
      state.degraded = true;
      return '';
    }
    return sharedStrings[index];
  }
  if (type === 'inlineStr') return richTextValue(cell.is);

  // str / b / e / n / 缺省：文本都在 <v>
  return textOf(cell.v);
}

/** 解析单个 worksheet，按真实行号返回；空行用 [] 占位。 */
function parseWorksheet(xml: string, sharedStrings: string[], state: { degraded: boolean }): string[][] {
  const document = asNode(parser.parse(xml));
  const worksheet = childNode(document, 'worksheet') ?? document;
  const sheetData = childNode(worksheet, 'sheetData');
  if (!sheetData) return [];

  const rows = new Map<number, string[]>();
  let lastRow = 0;

  for (const rowNode of asArray(sheetData.row)) {
    const rowRef = parseRowNumber(attribute(rowNode, 'r')) ?? lastRow + 1;
    if (rowRef > MAX_ROWS) {
      state.degraded = true;
      continue;
    }
    lastRow = Math.max(lastRow, rowRef);

    const cells = new Map<number, string>();
    let lastColumn = 0;
    for (const cell of asArray(asNode(rowNode)?.c)) {
      const cellNode = asNode(cell);
      if (!cellNode) continue;
      const ref = parseCellRef(attribute(cellNode, 'r'));
      const column = ref?.column ?? lastColumn + 1;
      if (column > MAX_COLUMNS) {
        state.degraded = true;
        continue;
      }
      lastColumn = Math.max(lastColumn, column);

      const value = cellValue(cellNode, sharedStrings, state);
      if (value !== '') cells.set(column, value);
    }

    if (cells.size === 0) continue;

    const width = Math.max(...cells.keys());
    const values: string[] = [];
    for (let column = 1; column <= width; column += 1) {
      values.push(cells.get(column) ?? '');
    }
    rows.set(rowRef, values);
  }

  if (rows.size === 0) return [];

  const height = Math.max(...rows.keys());
  const result: string[][] = [];
  for (let row = 1; row <= height; row += 1) {
    result.push(rows.get(row) ?? []);
  }
  return result;
}

/** 关系 Target 可能相对 `xl/`、也可能以 `/xl/` 开头。 */
function normalizeTarget(target: string): string {
  let path = target.replace(/\\/g, '/');
  if (path.startsWith('/')) path = path.slice(1);
  if (!path.startsWith('xl/')) path = `xl/${path}`;

  const stack: string[] = [];
  for (const part of path.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      stack.pop();
      continue;
    }
    stack.push(part);
  }
  return stack.join('/');
}

function parseWorkbookRels(xml: string): Map<string, string> {
  const document = asNode(parser.parse(xml));
  const relationships = childNode(document, 'Relationships') ?? document;
  const targets = new Map<string, string>();

  for (const relationship of asArray(relationships?.Relationship)) {
    const id = attribute(relationship, 'Id');
    const target = attribute(relationship, 'Target');
    if (id && target) targets.set(id, normalizeTarget(target));
  }
  return targets;
}

interface WorkbookSheet {
  name: string;
  path: string | undefined;
}

function parseWorkbookSheets(
  workbookXml: string,
  rels: Map<string, string>,
  state: { degraded: boolean },
): WorkbookSheet[] {
  const document = asNode(parser.parse(workbookXml));
  const workbook = childNode(document, 'workbook') ?? document;
  const sheetsNode = childNode(workbook, 'sheets');
  const sheetNodes = asArray(sheetsNode?.sheet);
  if (sheetNodes.length > MAX_SHEETS) state.degraded = true;

  return sheetNodes.slice(0, MAX_SHEETS).map((sheet, index) => {
    const name = attribute(sheet, 'name');
    if (!name) state.degraded = true;
    const relationId = attribute(sheet, 'r:id') ?? attribute(sheet, 'id');
    const target = relationId ? rels.get(relationId) : undefined;
    return {
      name: name ?? `Sheet${index + 1}`,
      // 关系缺失时按惯例回退，尽量仍能给出预览
      path: target ?? `xl/worksheets/sheet${index + 1}.xml`,
    };
  });
}

/**
 * 解析 xlsx 为 sheet/行矩阵。
 *
 * 解析失败或缺少 workbook 时返回空数组并标记 degraded；单个 worksheet
 * 损坏只影响该 sheet。超阈值（50 sheet / 5000 行 / 256 列）同样降级。
 */
export function parseXlsx(buffer: Buffer): XlsxParseResult {
  const state = { degraded: false };
  try {
    const files = unzipSync(new Uint8Array(buffer), {
      filter: (file) =>
        file.name === 'xl/workbook.xml' ||
        file.name === 'xl/_rels/workbook.xml.rels' ||
        file.name === 'xl/sharedStrings.xml' ||
        /^xl\/worksheets\/[^/]+\.xml$/.test(file.name),
    });

    const workbookXml = files['xl/workbook.xml'];
    if (!workbookXml) return { sheets: [], degraded: true };

    const workbookText = Buffer.from(workbookXml).toString('utf8');
    const relsXml = files['xl/_rels/workbook.xml.rels'];
    const rels = relsXml
      ? parseWorkbookRels(Buffer.from(relsXml).toString('utf8'))
      : new Map<string, string>();
    if (!relsXml) state.degraded = true;

    const sharedStringsXml = files['xl/sharedStrings.xml'];
    const sharedStrings = sharedStringsXml
      ? parseSharedStrings(Buffer.from(sharedStringsXml).toString('utf8'))
      : [];

    const sheetDefs = parseWorkbookSheets(workbookText, rels, state);
    if (sheetDefs.length === 0) return { sheets: [], degraded: true };

    const sheets: XlsxSheet[] = [];
    for (const definition of sheetDefs) {
      const worksheetXml = definition.path ? files[definition.path] : undefined;
      if (!worksheetXml) {
        state.degraded = true;
        sheets.push({ name: definition.name, rows: [] });
        continue;
      }
      try {
        sheets.push({
          name: definition.name,
          rows: parseWorksheet(
            Buffer.from(worksheetXml).toString('utf8'),
            sharedStrings,
            state,
          ),
        });
      } catch {
        state.degraded = true;
        sheets.push({ name: definition.name, rows: [] });
      }
    }

    return { sheets, degraded: state.degraded };
  } catch {
    return { sheets: [], degraded: true };
  }
}

/** 每个非空行一个 table Block，携带 sheet 名与 1-based 行号。 */
export function extractXlsx(buffer: Buffer): ExtractResult {
  const { sheets, degraded } = parseXlsx(buffer);
  const blocks: Block[] = [];

  for (const sheet of sheets) {
    for (let index = 0; index < sheet.rows.length; index += 1) {
      const row = sheet.rows[index];
      if (!row.some((cell) => cell.trim().length > 0)) continue;
      blocks.push({
        type: 'table',
        text: row.join(' | '),
        sheet: sheet.name,
        row: index + 1,
      });
    }
  }

  return { blocks, degraded: degraded || blocks.length === 0 };
}