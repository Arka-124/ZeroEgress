/**
 * Universal client-side Spreadsheet Conversion Engine using read-excel-file,
 * write-excel-file, and fflate (zero SheetJS/xlsx dependency).
 * 100% offline, zero-telemetry, memory-safe tabular processing.
 */

import readXlsxFile from 'read-excel-file/universal';
import writeXlsxFile, { type Sheet as WriteSheet, type SheetData as WriteSheetData } from 'write-excel-file/universal';
import { unzipSync, zip, strToU8, strFromU8, type AsyncZippable } from 'fflate';

export type SpreadsheetFormat = 'xlsx' | 'xls' | 'csv' | 'ods' | 'json' | 'tsv' | 'html';

export type CellPrimitive = string | number | boolean | null;

export interface ParsedWorkbook {
  sheetNames: string[];
  sheets: Record<string, CellPrimitive[][]>;
}

export interface SheetInfo {
  name: string;
  rowCount: number;
  colCount: number;
  previewRows: CellPrimitive[][];
}

export interface WorkbookInspectionResult {
  fileName: string;
  originalSize: number;
  sheetNames: string[];
  sheets: Record<string, SheetInfo>;
  rawWorkbook: ParsedWorkbook;
}

export interface SpreadsheetConversionResult {
  blob: Blob;
  fileName: string;
  mimeType: string;
  size: number;
  durationMs: number;
  sheetCount: number;
  isZip: boolean;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, '&');
}

function normalizeCell(value: unknown): CellPrimitive {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().split('T')[0];
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  return JSON.stringify(value);
}

/**
 * RFC 4180 linear-time delimited text parser (CSV / TSV) returning 2D primitive rows.
 */
function parseDelimitedRows(text: string, delimiter: string): CellPrimitive[][] {
  const rows: CellPrimitive[][] = [];
  let currentRow: CellPrimitive[] = [];
  let currentField = '';
  let insideQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = i + 1 < text.length ? text[i + 1] : '';

    if (ch === '"') {
      if (insideQuotes && next === '"') {
        currentField += '"';
        i++;
      } else {
        insideQuotes = !insideQuotes;
      }
    } else if (ch === delimiter && !insideQuotes) {
      currentRow.push(currentField);
      currentField = '';
    } else if ((ch === '\r' || ch === '\n') && !insideQuotes) {
      if (ch === '\r' && next === '\n') i++;
      currentRow.push(currentField);
      currentField = '';
      if (currentRow.length > 1 || (currentRow.length === 1 && currentRow[0] !== '')) {
        rows.push(currentRow);
      }
      currentRow = [];
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    if (currentRow.length > 1 || (currentRow.length === 1 && currentRow[0] !== '')) {
      rows.push(currentRow);
    }
  }

  return rows;
}

function escapeDelimitedField(field: string, delimiter: string): string {
  if (
    field.includes(delimiter) ||
    field.includes('"') ||
    field.includes('\n') ||
    field.includes('\r')
  ) {
    return `"${field.replace(/"/g, '""')}"`;
  }
  return field;
}

function rowsToDelimitedText(rows: CellPrimitive[][], delimiter: string): string {
  return rows
    .map((row) =>
      row
        .map((cell) => escapeDelimitedField(cell === null || cell === undefined ? '' : String(cell), delimiter))
        .join(delimiter)
    )
    .join('\n');
}

function objectsToRows(items: Record<string, unknown>[]): CellPrimitive[][] {
  if (items.length === 0) return [];
  const headers: string[] = [];
  const seen = new Set<string>();

  for (const item of items) {
    if (item && typeof item === 'object') {
      for (const key of Object.keys(item)) {
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
        if (!seen.has(key)) {
          seen.add(key);
          headers.push(key);
        }
      }
    }
  }

  const rows: CellPrimitive[][] = [headers];
  for (const item of items) {
    const row = headers.map((h) =>
      item && Object.prototype.hasOwnProperty.call(item, h) ? normalizeCell(item[h]) : ''
    );
    rows.push(row);
  }
  return rows;
}

function rowsToObjects(rows: CellPrimitive[][]): Record<string, CellPrimitive>[] {
  if (rows.length < 2) return [];
  const headers = rows[0].map((cell, idx) => {
    const text = cell === null || cell === undefined ? '' : String(cell).trim();
    return text || `Column_${idx + 1}`;
  });

  const out: Record<string, CellPrimitive>[] = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row || row.every((c) => c === '' || c === null || c === undefined)) continue;
    const obj: Record<string, CellPrimitive> = Object.create(null) as Record<string, CellPrimitive>;
    for (let c = 0; c < headers.length; c++) {
      const key = headers[c];
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      obj[key] = c < row.length ? row[c] : '';
    }
    out.push(obj);
  }
  return out;
}

function rowsToHtmlTable(sheetName: string, rows: CellPrimitive[][]): string {
  const safeTitle = escapeHtml(sheetName);
  const bodyRows = rows
    .map((row, rowIdx) => {
      const tag = rowIdx === 0 ? 'th' : 'td';
      const cells = row
        .map((cell) => `<${tag}>${escapeHtml(cell === null || cell === undefined ? '' : String(cell))}</${tag}>`)
        .join('');
      return `<tr>${cells}</tr>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>${safeTitle}</title></head>
<body>
<table>
${bodyRows}
</table>
</body>
</html>`;
}

function getXmlAttr(tagContent: string, attrName: string): string | null {
  const needle = `${attrName}="`;
  const idx = tagContent.indexOf(needle);
  if (idx === -1) return null;
  const start = idx + needle.length;
  const end = tagContent.indexOf('"', start);
  if (end === -1) return null;
  return decodeXmlEntities(tagContent.slice(start, end));
}

/**
 * Linear-time OpenDocument Spreadsheet (.ods) parser using fflate.
 */
function parseOdsWorkbook(buffer: Uint8Array): ParsedWorkbook {
  const entries = unzipSync(buffer);
  const contentEntry = entries['content.xml'];
  if (!contentEntry) {
    throw new Error('Invalid .ods archive: missing content.xml.');
  }

  const xml = strFromU8(contentEntry);
  const sheetNames: string[] = [];
  const sheets: Record<string, CellPrimitive[][]> = Object.create(null) as Record<string, CellPrimitive[][]>;

  let currentSheetName: string | null = null;
  let currentRows: CellPrimitive[][] = [];
  let currentRow: CellPrimitive[] | null = null;
  let inCell = false;
  let cellRepeat = 1;
  let cellValueType: string | null = null;
  let cellNumericVal: string | null = null;
  let cellTextBuf = '';
  let inTextP = false;

  let pos = 0;
  while (pos < xml.length) {
    const lt = xml.indexOf('<', pos);
    if (lt === -1) break;

    if (inCell && inTextP && lt > pos) {
      cellTextBuf += decodeXmlEntities(xml.slice(pos, lt));
    }

    const gt = xml.indexOf('>', lt + 1);
    if (gt === -1) break;

    const rawTag = xml.slice(lt + 1, gt).trim();
    pos = gt + 1;

    if (!rawTag || rawTag.startsWith('?') || rawTag.startsWith('!')) continue;

    const isClosing = rawTag.startsWith('/');
    const isSelfClosing = rawTag.endsWith('/');
    const tagBody = isClosing ? rawTag.slice(1) : isSelfClosing ? rawTag.slice(0, -1) : rawTag;
    const spaceIdx = tagBody.search(/\s/);
    const tagName = spaceIdx === -1 ? tagBody : tagBody.slice(0, spaceIdx);

    if (tagName === 'table:table') {
      if (!isClosing && !isSelfClosing) {
        const name = getXmlAttr(tagBody, 'table:name') || `Sheet${sheetNames.length + 1}`;
        currentSheetName = name;
        currentRows = [];
      } else if (isClosing && currentSheetName) {
        while (currentRows.length > 0 && currentRows[currentRows.length - 1].length === 0) {
          currentRows.pop();
        }
        sheetNames.push(currentSheetName);
        sheets[currentSheetName] = currentRows;
        currentSheetName = null;
      }
    } else if (tagName === 'table:table-row' && currentSheetName) {
      if (!isClosing && !isSelfClosing) {
        currentRow = [];
      } else if (isClosing && currentRow) {
        while (currentRow.length > 0 && currentRow[currentRow.length - 1] === '') {
          currentRow.pop();
        }
        if (currentRow.length > 0) {
          currentRows.push(currentRow);
        }
        currentRow = null;
      }
    } else if ((tagName === 'table:table-cell' || tagName === 'table:covered-table-cell') && currentRow) {
      if (!isClosing) {
        const repeatRaw = getXmlAttr(tagBody, 'table:number-columns-repeated');
        cellRepeat = Math.min(256, Math.max(1, repeatRaw ? Number.parseInt(repeatRaw, 10) || 1 : 1));
        cellValueType = getXmlAttr(tagBody, 'office:value-type');
        cellNumericVal = getXmlAttr(tagBody, 'office:value');
        cellTextBuf = '';

        if (isSelfClosing) {
          if (currentRow.length > 0 || cellRepeat <= 16) {
            for (let r = 0; r < cellRepeat; r++) currentRow.push('');
          }
        } else {
          inCell = true;
        }
      } else {
        let val: CellPrimitive = cellTextBuf;
        if ((cellValueType === 'float' || cellValueType === 'currency' || cellValueType === 'percentage') && cellNumericVal !== null) {
          const parsedNum = Number(cellNumericVal);
          if (!Number.isNaN(parsedNum)) val = parsedNum;
        } else if (cellValueType === 'boolean') {
          const boolAttr = getXmlAttr(tagBody, 'office:boolean-value');
          if (boolAttr === 'true' || cellTextBuf === 'true') val = true;
          else if (boolAttr === 'false' || cellTextBuf === 'false') val = false;
        }
        for (let r = 0; r < cellRepeat; r++) {
          currentRow.push(val);
        }
        inCell = false;
        inTextP = false;
      }
    } else if (tagName === 'text:p' && inCell) {
      if (!isClosing && !isSelfClosing) {
        if (cellTextBuf.length > 0) cellTextBuf += '\n';
        inTextP = true;
      } else if (isClosing) {
        inTextP = false;
      }
    }
  }

  return { sheetNames, sheets };
}

function buildOdsBytes(workbook: ParsedWorkbook): Promise<Uint8Array> {
  const tableXml = workbook.sheetNames
    .map((name) => {
      const rows = workbook.sheets[name] || [];
      const rowXml = rows
        .map((row) => {
          const cellXml = row
            .map((cell) => {
              if (typeof cell === 'number' && Number.isFinite(cell)) {
                return `<table:table-cell office:value-type="float" office:value="${cell}"><text:p>${cell}</text:p></table:table-cell>`;
              }
              if (typeof cell === 'boolean') {
                return `<table:table-cell office:value-type="boolean" office:boolean-value="${cell}"><text:p>${cell}</text:p></table:table-cell>`;
              }
              const text = cell === null || cell === undefined ? '' : String(cell);
              return `<table:table-cell office:value-type="string"><text:p>${escapeXml(text)}</text:p></table:table-cell>`;
            })
            .join('');
          return `<table:table-row>${cellXml}</table:table-row>`;
        })
        .join('');
      return `<table:table table:name="${escapeXml(name)}">${rowXml}</table:table>`;
    })
    .join('');

  const contentXml = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" office:version="1.2">
  <office:body><office:spreadsheet>${tableXml}</office:spreadsheet></office:body>
</office:document-content>`;

  const manifestXml = `<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2">
  <manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.spreadsheet"/>
  <manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
</manifest:manifest>`;

  const files: AsyncZippable = {
    mimetype: [strToU8('application/vnd.oasis.opendocument.spreadsheet'), { level: 0 }],
    'META-INF/manifest.xml': [strToU8(manifestXml), { level: 6 }],
    'content.xml': [strToU8(contentXml), { level: 6 }],
  };

  return new Promise((resolve, reject) => {
    zip(files, (err, data) => {
      if (err) reject(err);
      else resolve(data);
    });
  });
}

export async function buildXlsxBlob(workbook: ParsedWorkbook): Promise<Blob> {
  const sheets: WriteSheet<Blob>[] = workbook.sheetNames.map((name) => {
    const rows = workbook.sheets[name] || [];
    const data: WriteSheetData = rows.map((row) =>
      row.map((cell) => {
        if (typeof cell === 'number' && Number.isFinite(cell)) {
          return { type: Number, value: cell };
        }
        if (typeof cell === 'boolean') {
          return { type: Boolean, value: cell };
        }
        return {
          type: String,
          value: cell === null || cell === undefined ? '' : String(cell),
        };
      })
    );
    return {
      sheet: name.slice(0, 31) || 'Sheet1',
      data,
    };
  });

  const result = writeXlsxFile(sheets);
  return await result.toBlob();
}

/**
 * Parses a spreadsheet Blob/File (.xlsx, .ods, .csv, .tsv, .json) into a ParsedWorkbook.
 */
export async function parseSpreadsheetToWorkbook(
  file: Blob,
  fileName: string
): Promise<ParsedWorkbook> {
  const lowerName = fileName.toLowerCase();

  if (lowerName.endsWith('.xls')) {
    throw new Error(
      'Legacy binary .xls (BIFF8) is not supported in the browser sandbox. Convert to .xlsx, .ods, or .csv, or use Desktop Native Office mode.'
    );
  }

  if (lowerName.endsWith('.json')) {
    const text = await file.text();
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error('Invalid JSON format: unable to parse data structure.');
    }

    const sheetNames: string[] = [];
    const sheets: Record<string, CellPrimitive[][]> = Object.create(null) as Record<string, CellPrimitive[][]>;

    if (Array.isArray(parsed)) {
      sheetNames.push('Sheet1');
      sheets['Sheet1'] = objectsToRows(parsed as Record<string, unknown>[]);
    } else if (typeof parsed === 'object' && parsed !== null) {
      let added = false;
      for (const [key, val] of Object.entries(parsed)) {
        if (Array.isArray(val)) {
          const safeName = key.slice(0, 31) || 'Sheet1';
          sheetNames.push(safeName);
          sheets[safeName] = objectsToRows(val as Record<string, unknown>[]);
          added = true;
        }
      }
      if (!added) {
        sheetNames.push('Sheet1');
        sheets['Sheet1'] = objectsToRows([parsed as Record<string, unknown>]);
      }
    } else {
      throw new Error('JSON data must be an array of objects or records.');
    }

    return { sheetNames, sheets };
  }

  if (lowerName.endsWith('.csv') || lowerName.endsWith('.tsv')) {
    const text = await file.text();
    const delimiter = lowerName.endsWith('.tsv') ? '\t' : ',';
    const rows = parseDelimitedRows(text, delimiter);
    return {
      sheetNames: ['Sheet1'],
      sheets: { Sheet1: rows },
    };
  }

  if (lowerName.endsWith('.ods')) {
    const buf = new Uint8Array(await file.arrayBuffer());
    return parseOdsWorkbook(buf);
  }

  // Default: .xlsx via read-excel-file/universal
  const parsedSheets = await readXlsxFile(file);
  const sheetNames: string[] = [];
  const sheets: Record<string, CellPrimitive[][]> = Object.create(null) as Record<string, CellPrimitive[][]>;

  for (const sheet of parsedSheets) {
    const name = sheet.sheet || `Sheet${sheetNames.length + 1}`;
    sheetNames.push(name);
    sheets[name] = sheet.data.map((row) => row.map((cell) => normalizeCell(cell)));
  }

  return { sheetNames, sheets };
}

/**
 * Parses and inspects an input spreadsheet file (.xlsx, .csv, .tsv, .ods, .json).
 */
export async function inspectSpreadsheet(file: File): Promise<WorkbookInspectionResult> {
  const workbook = await parseSpreadsheetToWorkbook(file, file.name);

  if (!workbook.sheetNames || workbook.sheetNames.length === 0) {
    throw new Error('No valid sheets found in the provided spreadsheet file.');
  }

  const sheetInfos: Record<string, SheetInfo> = {};

  for (const name of workbook.sheetNames) {
    const rows = workbook.sheets[name] || [];
    const rowCount = rows.length;
    let maxCols = 0;
    for (const r of rows) {
      if (r.length > maxCols) {
        maxCols = r.length;
      }
    }

    sheetInfos[name] = {
      name,
      rowCount,
      colCount: maxCols,
      previewRows: rows.slice(0, 25),
    };
  }

  return {
    fileName: file.name,
    originalSize: file.size,
    sheetNames: workbook.sheetNames,
    sheets: sheetInfos,
    rawWorkbook: workbook,
  };
}

/**
 * Converts a single sheet or an entire workbook into the requested format.
 */
export async function convertSpreadsheet(
  inspection: WorkbookInspectionResult,
  targetFormat: SpreadsheetFormat,
  options: {
    selectedSheet?: string;
    exportAllSheetsAsZip?: boolean;
    outputBaseName?: string;
  }
): Promise<SpreadsheetConversionResult> {
  const startTime = performance.now();
  const { rawWorkbook, fileName: originalFileName } = inspection;
  const baseName =
    options.outputBaseName?.trim() ||
    originalFileName.replace(/\.[^/.]+$/, '');

  const activeSheetName = options.selectedSheet || inspection.sheetNames[0];
  const activeRows = rawWorkbook.sheets[activeSheetName];
  if (!activeRows) {
    throw new Error(`Sheet "${activeSheetName}" not found in workbook.`);
  }

  let outputBlob: Blob;
  let finalFileName = '';
  let mimeType = 'application/octet-stream';
  let isZip = false;

  if (
    options.exportAllSheetsAsZip &&
    inspection.sheetNames.length > 1 &&
    ['csv', 'tsv', 'json'].includes(targetFormat)
  ) {
    isZip = true;
    finalFileName = `${baseName}_all_sheets_${targetFormat}.zip`;
    mimeType = 'application/zip';

    const zipFiles: AsyncZippable = {};
    const enc = new TextEncoder();

    for (const sheetName of inspection.sheetNames) {
      const rows = rawWorkbook.sheets[sheetName];
      if (!rows) continue;

      let sheetText = '';
      if (targetFormat === 'csv') {
        sheetText = rowsToDelimitedText(rows, ',');
      } else if (targetFormat === 'tsv') {
        sheetText = rowsToDelimitedText(rows, '\t');
      } else if (targetFormat === 'json') {
        sheetText = JSON.stringify(rowsToObjects(rows), null, 2);
      }

      const cleanSheetName = sheetName.replace(/[/\\?%*:|"<>]/g, '_');
      zipFiles[`${cleanSheetName}.${targetFormat}`] = [enc.encode(sheetText), { level: 6 }];
    }

    const zipBytes = await new Promise<Uint8Array>((resolve, reject) => {
      zip(zipFiles, (err, data) => {
        if (err) return reject(err);
        resolve(data);
      });
    });

    outputBlob = new Blob([zipBytes.buffer as ArrayBuffer], { type: 'application/zip' });
  } else {
    switch (targetFormat) {
      case 'csv': {
        finalFileName = `${baseName}.csv`;
        mimeType = 'text/csv;charset=utf-8;';
        outputBlob = new Blob([rowsToDelimitedText(activeRows, ',')], { type: mimeType });
        break;
      }
      case 'tsv': {
        finalFileName = `${baseName}.tsv`;
        mimeType = 'text/tab-separated-values;charset=utf-8;';
        outputBlob = new Blob([rowsToDelimitedText(activeRows, '\t')], { type: mimeType });
        break;
      }
      case 'json': {
        finalFileName = `${baseName}.json`;
        mimeType = 'application/json;charset=utf-8;';
        outputBlob = new Blob([JSON.stringify(rowsToObjects(activeRows), null, 2)], { type: mimeType });
        break;
      }
      case 'html': {
        finalFileName = `${baseName}.html`;
        mimeType = 'text/html;charset=utf-8;';
        outputBlob = new Blob([rowsToHtmlTable(activeSheetName, activeRows)], { type: mimeType });
        break;
      }
      case 'xlsx': {
        finalFileName = `${baseName}.xlsx`;
        mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
        outputBlob = await buildXlsxBlob(rawWorkbook);
        break;
      }
      case 'ods': {
        finalFileName = `${baseName}.ods`;
        mimeType = 'application/vnd.oasis.opendocument.spreadsheet';
        const odsBytes = await buildOdsBytes(rawWorkbook);
        outputBlob = new Blob([odsBytes.buffer as ArrayBuffer], { type: mimeType });
        break;
      }
      case 'xls':
        throw new Error(
          'Legacy binary .xls export is not supported in browser mode. Export as .xlsx, .ods, or .csv.'
        );
      default:
        throw new Error(`Unsupported target spreadsheet format: ${targetFormat}`);
    }
  }

  const durationMs = Math.round(performance.now() - startTime);

  return {
    blob: outputBlob,
    fileName: finalFileName,
    mimeType,
    size: outputBlob.size,
    durationMs,
    sheetCount: isZip ? inspection.sheetNames.length : 1,
    isZip,
  };
}
