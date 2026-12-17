import Papa from 'papaparse';

export const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50MB

export const DELIMITERS = {
  comma: { char: ',', label: 'Comma (,)' },
  semicolon: { char: ';', label: 'Semicolon (;)' },
  tab: { char: '\t', label: 'Tab' },
  pipe: { char: '|', label: 'Pipe (|)' },
};

export const EXPORT_FORMATS = {
  csv: { label: 'CSV', mime: 'text/csv;charset=utf-8' },
  json: { label: 'JSON', ext: 'json', mime: 'application/json;charset=utf-8' },
  sql: { label: 'SQL', ext: 'sql', mime: 'text/plain;charset=utf-8' },
  markdown: { label: 'Markdown', ext: 'md', mime: 'text/markdown;charset=utf-8' },
  html: { label: 'HTML', ext: 'html', mime: 'text/html;charset=utf-8' },
};

export const isXlsx = (file) => /\.xlsx$/i.test(file?.name || '');
export const baseName = (name) => name.replace(/\.xlsx$/i, '');

const pad = (n) => String(n).padStart(2, '0');

// ExcelJS represents Excel dates as UTC instants of the wall-clock value, so
// read UTC parts; local getters shift dates by a day west of UTC.
export const formatDate = (d) => {
  const date = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  const h = d.getUTCHours(), m = d.getUTCMinutes(), s = d.getUTCSeconds();
  return h || m || s ? `${date} ${pad(h)}:${pad(m)}:${pad(s)}` : date;
};

const richTextToString = (rt) => (rt?.richText || []).map((t) => t.text).join('');

const scalarToString = (v) => {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return formatDate(v);
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (typeof v === 'object') {
    if ('error' in v) return String(v.error);
    if ('richText' in v) return richTextToString(v);
  }
  return String(v);
};

export const cellToString = (value) => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object' && !(value instanceof Date)) {
    // Formula (regular or shared): use the cached result
    if ('formula' in value || 'sharedFormula' in value) {
      return scalarToString(value.result).trim();
    }
    if ('hyperlink' in value) {
      const text = typeof value.text === 'string' ? value.text : richTextToString(value.text);
      if (text.trim()) return text.trim();
      return String(value.hyperlink || '').replace(/^mailto:/i, '').trim();
    }
  }
  return scalarToString(value).trim();
};

// Returns a 2D array of strings. Keeps blank rows inside the data range (like
// Excel's own "Save as CSV") and pads every row to the sheet's column count.
export const sheetToRows = (worksheet) => {
  const rowCount = worksheet.rowCount;
  const colCount = worksheet.columnCount;
  const rows = [];
  for (let r = 1; r <= rowCount; r++) {
    const row = worksheet.getRow(r);
    const out = new Array(colCount);
    for (let c = 1; c <= colCount; c++) {
      let text = '';
      try {
        text = cellToString(row.getCell(c).value);
      } catch (err) {
        console.warn('Error reading cell', r, c, err);
      }
      out[c - 1] = text;
    }
    rows.push(out);
  }
  return rows;
};

export const workbookToSheets = async (file) => {
  const mod = await import('exceljs');
  const ExcelJS = mod.default ?? mod;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await file.arrayBuffer());
  return workbook.worksheets.map((ws) => {
    const data = sheetToRows(ws);
    return { name: ws.name, data, rowCount: data.length };
  });
};

const toCSV = (data, delimiter) =>
  Papa.unparse(data, { delimiter, quoteChar: '"', escapeChar: '"', newline: '\r\n' });

const toJSON = (data) => {
  if (data.length === 0) return '[]';
  const seen = {};
  const headers = data[0].map((h, i) => {
    const key = h || `column_${i + 1}`;
    seen[key] = (seen[key] || 0) + 1;
    return seen[key] > 1 ? `${key}_${seen[key]}` : key;
  });
  const rows = data.slice(1).map((row) =>
    Object.fromEntries(headers.map((h, i) => [h, row[i] ?? '']))
  );
  return JSON.stringify(rows, null, 2);
};

const sqlIdent = (name, fallback) => {
  const id = String(name || '').trim().replace(/[^a-zA-Z0-9_]/g, '_').toLowerCase();
  if (!id) return fallback;
  return /^[0-9]/.test(id) ? `_${id}` : id;
};

const toSQL = (data, table) => {
  if (data.length === 0) return '';
  const tableName = sqlIdent(table, 'data');
  const columns = data[0].map((h, i) => sqlIdent(h, `column_${i + 1}`));
  const val = (v) => (v === '' || v == null ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`);
  let sql = `-- SQL INSERT statements for ${tableName}\n\n`;
  for (const row of data.slice(1)) {
    sql += `INSERT INTO ${tableName} (${columns.join(', ')}) VALUES (${row.map(val).join(', ')});\n`;
  }
  return sql;
};

const mdCell = (v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

const toMarkdown = (data) => {
  if (data.length === 0) return '';
  return data
    .map((row, i) => {
      const line = `| ${row.map(mdCell).join(' | ')} |`;
      return i === 0 ? `${line}\n| ${row.map(() => '---').join(' | ')} |` : line;
    })
    .join('\n') + '\n';
};

const htmlEscape = (v) =>
  String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const toHTML = (data) => {
  if (data.length === 0) return '';
  const rows = data.map((row, i) => {
    const tag = i === 0 ? 'th' : 'td';
    return `  <tr>\n${row.map((c) => `    <${tag}>${htmlEscape(c)}</${tag}>`).join('\n')}\n  </tr>`;
  });
  return `<table border="1" cellpadding="5" cellspacing="0">\n${rows.join('\n')}\n</table>\n`;
};

export const exportData = (data, format, { delimiter = ',', tableName = 'data' } = {}) => {
  switch (format) {
    case 'json': return toJSON(data);
    case 'sql': return toSQL(data, tableName);
    case 'markdown': return toMarkdown(data);
    case 'html': return toHTML(data);
    default: return toCSV(data, delimiter);
  }
};

export const fileExtension = (format, delimiter = ',') =>
  format === 'csv' || !EXPORT_FORMATS[format] ? (delimiter === '\t' ? 'tsv' : 'csv') : EXPORT_FORMATS[format].ext;

export const mimeType = (format) => (EXPORT_FORMATS[format] || EXPORT_FORMATS.csv).mime;

export const saveBlob = (blob, filename) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};

export const makeZip = async (entries) => {
  const mod = await import('jszip');
  const JSZip = mod.default ?? mod;
  const zip = new JSZip();
  const used = new Set();
  for (const { name, content } of entries) {
    let n = name, i = 2;
    while (used.has(n)) n = name.replace(/(\.[^.]+)$/, `_${i++}$1`);
    used.add(n);
    zip.file(n, content);
  }
  return zip.generateAsync({ type: 'blob' });
};

export const sizeBucket = (bytes) => {
  const mb = bytes / (1024 * 1024);
  if (mb < 1) return '<1MB';
  if (mb < 5) return '1-5MB';
  if (mb < 20) return '5-20MB';
  if (mb <= 50) return '20-50MB';
  return '>50MB';
};
