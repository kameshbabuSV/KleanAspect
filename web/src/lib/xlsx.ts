// A small Excel (.xlsx) writer: no library, so nothing heavy ships to phones.
// An .xlsx file is a zip of XML parts; this writes the zip uncompressed ("stored"), which every
// spreadsheet app opens. Sheets get a title, a styled header row that stays put while scrolling,
// filters, ₹ amounts, real dates (so they sort and filter as dates) and an optional totals row.

export type CellType = 'text' | 'money' | 'number' | 'date' | 'percent' | 'bool'
export type CellTone = 'good' | 'bad' | 'bold'
export type CellValue = string | number | boolean | null | undefined
/** A value, or a value with its own look (green saved, red over, bold). */
export type Cell = CellValue | { v: CellValue; tone?: CellTone }

export interface Column {
  header: string
  /** How values show. Missing: worked out from the header and the values. */
  type?: CellType
  /** Width in characters. Missing: fitted to the content. */
  width?: number
  /** Adds this column up in the totals row. */
  total?: boolean
}

export interface SheetSpec {
  /** Tab name (cleaned up to Excel's rules: 31 characters, no []:*?/\). */
  name: string
  /** Big first line, e.g. "Monthly report · December 2026". */
  title?: string
  /** Smaller lines under the title (household, who exported it, notes). */
  notes?: string[]
  columns: Column[]
  rows: Cell[][]
  /** Label for the totals row (needs at least one column with `total`). */
  totalLabel?: string
}

// ---------------------------------------------------------------- Cells

const MONEY_HEADER = /amount|price|cost|value|limit|target|total|planned|plan\b|spent|saved|paid|invested|income|salary|over|left|due|budget|instalment|contribution/i
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const ISO_MONTH = /^\d{4}-\d{2}$/

/** Excel stores dates as days since 30 Dec 1899. */
function serial(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number)
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86_400_000)
}

const valueOf = (c: Cell): CellValue => (c !== null && typeof c === 'object' ? c.v : c)
const toneOf = (c: Cell): CellTone | undefined => (c !== null && typeof c === 'object' ? c.tone : undefined)

function typeOf(col: Column, values: CellValue[]): CellType {
  if (col.type) return col.type
  const present = values.filter((v) => v !== null && v !== undefined && v !== '')
  if (present.length && present.every((v) => typeof v === 'string' && ISO_DATE.test(v))) return 'date'
  if (present.length && present.every((v) => typeof v === 'number')) return MONEY_HEADER.test(col.header) ? 'money' : 'number'
  if (present.length && present.every((v) => typeof v === 'boolean')) return 'bool'
  return 'text'
}

/** Text Excel accepts: no control characters, at most 32,767 characters. */
const clean = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').slice(0, 32_000)
const esc = (s: string) => clean(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function colName(i: number): string {
  let s = ''
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}

// Style ids, in the order of cellXfs in styles.xml below.
const S = {
  text: 0,
  title: 1,
  note: 2,
  header: 3,
  money: 4,
  number: 5,
  date: 6,
  percent: 7,
  totalLabel: 8,
  totalMoney: 9,
  totalNumber: 10,
  moneyGood: 11,
  moneyBad: 12,
  textGood: 13,
  textBad: 14,
  textBold: 15,
  month: 16,
} as const

function styleFor(type: CellType, tone?: CellTone): number {
  if (type === 'money') return tone === 'good' ? S.moneyGood : tone === 'bad' ? S.moneyBad : tone === 'bold' ? S.totalMoney : S.money
  if (type === 'number') return tone === 'bold' ? S.totalNumber : S.number
  if (type === 'date') return S.date
  if (type === 'percent') return S.percent
  return tone === 'good' ? S.textGood : tone === 'bad' ? S.textBad : tone === 'bold' ? S.textBold : S.text
}

function cellXml(ref: string, value: CellValue, type: CellType, style: number): string {
  if (value === null || value === undefined || value === '') return style === S.text ? '' : `<c r="${ref}" s="${style}"/>`
  if (typeof value === 'number') return Number.isFinite(value) ? `<c r="${ref}" s="${style}"><v>${value}</v></c>` : ''
  if (typeof value === 'boolean') return `<c r="${ref}" s="${S.text}" t="inlineStr"><is><t>${value ? 'Yes' : 'No'}</t></is></c>`
  if (type === 'date' && ISO_DATE.test(value)) return `<c r="${ref}" s="${style}"><v>${serial(value)}</v></c>`
  if (ISO_MONTH.test(value) && type === 'text') return `<c r="${ref}" s="${S.month}"><v>${serial(`${value}-01`)}</v></c>`
  return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${esc(value)}</t></is></c>`
}

function sheetXml(sheet: SheetSpec): string {
  const types = sheet.columns.map((c, i) => typeOf(c, sheet.rows.map((r) => valueOf(r[i]))))
  const rows: string[] = []
  let r = 0
  const row = (cells: string, extra = '') => rows.push(`<row r="${++r}"${extra}>${cells}</row>`)

  if (sheet.title) row(cellXml(`A${r + 1}`, sheet.title, 'text', S.title), ' ht="22" customHeight="1"')
  for (const n of sheet.notes ?? []) row(cellXml(`A${r + 1}`, n, 'text', S.note))
  if (sheet.title || sheet.notes?.length) row('')
  const headerRow = r + 1
  row(sheet.columns.map((c, i) => cellXml(`${colName(i)}${headerRow}`, c.header, 'text', S.header)).join(''), ' ht="20" customHeight="1"')
  const first = r + 1
  for (const data of sheet.rows) {
    const n = r + 1
    row(sheet.columns.map((_, i) => cellXml(`${colName(i)}${n}`, valueOf(data[i]), types[i], styleFor(types[i], toneOf(data[i])))).join(''))
  }
  const last = r
  const hasTotals = sheet.columns.some((c) => c.total) && sheet.rows.length > 0
  if (hasTotals) {
    const n = r + 1
    row(
      sheet.columns
        .map((c, i) => {
          const ref = `${colName(i)}${n}`
          if (i === 0) return cellXml(ref, sheet.totalLabel ?? 'Total', 'text', S.totalLabel)
          if (!c.total) return `<c r="${ref}" s="${S.totalLabel}"/>`
          const sum = sheet.rows.reduce((s, x) => s + (typeof valueOf(x[i]) === 'number' ? (valueOf(x[i]) as number) : 0), 0)
          const col = colName(i)
          return `<c r="${ref}" s="${types[i] === 'money' ? S.totalMoney : S.totalNumber}"><f>SUM(${col}${first}:${col}${last})</f><v>${Math.round(sum * 100) / 100}</v></c>`
        })
        .join(''),
    )
  }

  const widths = sheet.columns.map((c, i) => {
    if (c.width) return c.width
    const longest = Math.max(
      c.header.length,
      ...sheet.rows.slice(0, 500).map((x) => {
        const v = valueOf(x[i])
        if (v === null || v === undefined) return 0
        if (types[i] === 'date') return 11
        if (types[i] === 'money') return String(Math.round(Number(v))).length + 4
        return String(v).length
      }),
    )
    return Math.min(60, Math.max(8, longest + 2))
  })
  const lastCol = colName(Math.max(0, sheet.columns.length - 1))
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${headerRow}" topLeftCell="A${headerRow + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
    `<sheetFormatPr defaultRowHeight="16"/>` +
    `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` +
    `<sheetData>${rows.join('')}</sheetData>` +
    (sheet.rows.length ? `<autoFilter ref="A${headerRow}:${lastCol}${last}"/>` : '') +
    `<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>` +
    `<pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/>` +
    `</worksheet>`
  )
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="4">
<numFmt numFmtId="164" formatCode="&quot;₹&quot;#,##0.00;[Red]-&quot;₹&quot;#,##0.00;&quot;₹&quot;0"/>
<numFmt numFmtId="165" formatCode="dd mmm yyyy"/>
<numFmt numFmtId="166" formatCode="0.0%"/>
<numFmt numFmtId="167" formatCode="mmmm yyyy"/>
</numFmts>
<fonts count="7">
<font><sz val="11"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="15"/><color rgb="FF16324F"/><name val="Calibri"/><family val="2"/></font>
<font><i/><sz val="10"/><color rgb="FF64748B"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font>
<font><sz val="11"/><color rgb="FF047857"/><name val="Calibri"/><family val="2"/></font>
<font><sz val="11"/><color rgb="FFBE123C"/><name val="Calibri"/><family val="2"/></font>
</fonts>
<fills count="4">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF16324F"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFEEF2F7"/><bgColor indexed="64"/></patternFill></fill>
</fills>
<borders count="3">
<border><left/><right/><top/><bottom/><diagonal/></border>
<border><left/><right/><top/><bottom style="thin"><color rgb="FF16324F"/></bottom><diagonal/></border>
<border><left/><right/><top style="thin"><color rgb="FF94A3B8"/></top><bottom style="double"><color rgb="FF94A3B8"/></bottom><diagonal/></border>
</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="17">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"><alignment vertical="top" wrapText="0"/></xf>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="3" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment vertical="center"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"><alignment horizontal="left"/></xf>
<xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="0" fontId="4" fillId="3" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="164" fontId="4" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="3" fontId="4" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="164" fontId="5" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
<xf numFmtId="164" fontId="6" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
<xf numFmtId="0" fontId="5" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="6" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="167" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"><alignment horizontal="left"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`

/** Excel's tab-name rules, and no two tabs with the same name. */
export function sheetNames(names: string[]): string[] {
  const used = new Set<string>()
  return names.map((raw) => {
    const base = (raw.replace(/[[\]:*?/\\]/g, ' ').replace(/\s+/g, ' ').trim() || 'Sheet').slice(0, 31).replace(/^'|'$/g, '')
    let name = base
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base.slice(0, 31 - String(i).length - 3)} (${i})`
    used.add(name.toLowerCase())
    return name
  })
}

/** The workbook's bytes. */
export function buildXlsx(sheets: SheetSpec[], meta: { title?: string; author?: string } = {}): Uint8Array {
  const list = sheets.length ? sheets : [{ name: 'Sheet', columns: [{ header: 'Nothing to export' }], rows: [] }]
  const names = sheetNames(list.map((s) => s.name))
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z')
  const files: [string, string][] = [
    [
      '[Content_Types].xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${list.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`,
    ],
    [
      '_rels/.rels',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`,
    ],
    [
      'docProps/core.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(meta.title ?? 'KleanAspect export')}</dc:title><dc:creator>${esc(meta.author ?? 'KleanAspect')}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created></cp:coreProperties>`,
    ],
    [
      'docProps/app.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>KleanAspect</Application></Properties>`,
    ],
    [
      'xl/workbook.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${definedNames(list, names)}</workbook>`,
    ],
    [
      'xl/_rels/workbook.xml.rels',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${list.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    ],
    ['xl/styles.xml', STYLES],
    ...list.map((s, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]),
  ]
  return zip(files.map(([name, text]) => [name, new TextEncoder().encode(text)]))
}

/** Filters need a hidden name per sheet in some Excel versions. */
function definedNames(list: SheetSpec[], names: string[]): string {
  const parts = list
    .map((s, i) => {
      if (!s.rows.length) return ''
      const headerRow = (s.title ? 1 : 0) + (s.notes?.length ?? 0) + (s.title || s.notes?.length ? 1 : 0) + 1
      const last = headerRow + s.rows.length
      const lastCol = colName(Math.max(0, s.columns.length - 1))
      return `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${esc(names[i].replace(/'/g, "''"))}'!$A$${headerRow}:$${lastCol}$${last}</definedName>`
    })
    .join('')
  return parts ? `<definedNames>${parts}</definedNames>` : ''
}

/** "KleanAspect - Bills - 28 Dec 2026.xlsx": readable, and safe on every phone and computer. */
export function excelFileName(...parts: string[]): string {
  const name = ['KleanAspect', ...parts]
    .map((p) => p.replace(/[<>:"/\\|?*\u0000-\u001F]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(' - ')
  return `${name.slice(0, 150)}.xlsx`
}

export function downloadXlsx(fileName: string, sheets: SheetSpec[], meta?: { title?: string; author?: string }) {
  const bytes = buildXlsx(sheets, { title: meta?.title ?? fileName.replace(/\.xlsx$/, ''), author: meta?.author })
  const blob = new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// ---------------------------------------------------------------- Zip (stored, no compression)

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function zip(entries: [string, Uint8Array][]): Uint8Array {
  const enc = new TextEncoder()
  const chunks: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  const d = new Date()
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2)
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
  for (const [name, data] of entries) {
    const nameBytes = enc.encode(name)
    const crc = crc32(data)
    const local = new Uint8Array(30 + nameBytes.length)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, 0x04034b50, true)
    lv.setUint16(4, 20, true)
    lv.setUint16(6, 0x0800, true) // UTF-8 names
    lv.setUint16(8, 0, true) // stored
    lv.setUint16(10, time, true)
    lv.setUint16(12, date, true)
    lv.setUint32(14, crc, true)
    lv.setUint32(18, data.length, true)
    lv.setUint32(22, data.length, true)
    lv.setUint16(26, nameBytes.length, true)
    local.set(nameBytes, 30)
    chunks.push(local, data)

    const cen = new Uint8Array(46 + nameBytes.length)
    const cv = new DataView(cen.buffer)
    cv.setUint32(0, 0x02014b50, true)
    cv.setUint16(4, 20, true)
    cv.setUint16(6, 20, true)
    cv.setUint16(8, 0x0800, true)
    cv.setUint16(10, 0, true)
    cv.setUint16(12, time, true)
    cv.setUint16(14, date, true)
    cv.setUint32(16, crc, true)
    cv.setUint32(20, data.length, true)
    cv.setUint32(24, data.length, true)
    cv.setUint16(28, nameBytes.length, true)
    cv.setUint32(42, offset, true)
    cen.set(nameBytes, 46)
    central.push(cen)
    offset += local.length + data.length
  }
  const centralSize = central.reduce((s, c) => s + c.length, 0)
  const end = new Uint8Array(22)
  const ev = new DataView(end.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(8, entries.length, true)
  ev.setUint16(10, entries.length, true)
  ev.setUint32(12, centralSize, true)
  ev.setUint32(16, offset, true)
  const all = [...chunks, ...central, end]
  const out = new Uint8Array(all.reduce((s, c) => s + c.length, 0))
  let p = 0
  for (const c of all) {
    out.set(c, p)
    p += c.length
  }
  return out
}
