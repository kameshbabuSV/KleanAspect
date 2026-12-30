import type { AppData, Id, ISODate } from '../types'
import { formatDateLong, formatMonth } from './dates'
import { money } from './format'
import { categoryMessage, headline, monthReport, planCategory, planRatio, savedTrend, type PlanCategory } from './plan'

// The monthly report as a picture: one tidy page drawn on a canvas, shared as a PNG (WhatsApp and the like) or
// wrapped in a one-page A4 PDF. Drawn by hand, so nothing heavy ships to phones.

const W = 1080
const PAD = 64
const FONT = '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif'
const C = {
  navy: '#0f2238',
  text: '#1e293b',
  muted: '#64748b',
  faint: '#94a3b8',
  line: '#e2e8f0',
  soft: '#f1f5f9',
  brand: '#2563eb',
  green: '#059669',
  greenSoft: '#6ee7b7',
  red: '#e11d48',
  amber: '#f59e0b',
}

/** Each plan category's colour (the app's Tailwind colours). */
const colour: Record<PlanCategory, string> = {
  housing: '#0284c7', utilities: '#06b6d4', groceries: '#10b981', food: '#f97316', transport: '#f59e0b', shopping: '#8b5cf6',
  health: '#f43f5e', loans: '#6366f1', insurance: '#3b82f6', education: '#0d9488', subscriptions: '#d946ef', entertainment: '#ec4899',
  family: '#ea580c', kids: '#eab308', household: '#65a30d', personal: '#a855f7', other: '#94a3b8',
}

export interface ReportPicture {
  canvas: HTMLCanvasElement
  /** "KleanAspect - Monthly report - Household - December 2026" (no extension). */
  baseName: string
  title: string
  /** Where a page may end (in px of the drawing, before the 2× scale): between sections and rows. */
  breaks: number[]
}

/** Draws the month's report. `userId`: one person's view. */
export function drawReport(data: AppData, month: string, today: ISODate, userId?: Id): ReportPicture {
  const r = monthReport(data, month, today, userId)
  const scope = userId ? (data.users.find((u) => u.id === userId)?.name ?? 'One person') : 'Household'
  const monthName = formatMonth(`${month}-01`)
  const hasIncome = r.income > 0
  const cats = r.categories.slice().sort((a, b) => b.spent - a.spent || (b.planned ?? 0) - (a.planned ?? 0))
  const shown = cats.slice(0, 14)
  const trend = savedTrend(data, month, today, 6, userId).filter((t) => t.started)

  const height = 520 + (hasIncome ? 150 : 0) + 110 + shown.length * 118 + (cats.length > shown.length ? 40 : 0) + (trend.length > 1 ? 330 : 0) + 110
  const canvas = document.createElement('canvas')
  const scale = 2
  canvas.width = W * scale
  canvas.height = height * scale
  const g = canvas.getContext('2d')!
  g.scale(scale, scale)
  g.fillStyle = '#ffffff'
  g.fillRect(0, 0, W, height)

  const text = (s: string, x: number, y: number, size: number, weight = 400, color = C.text, align: CanvasTextAlign = 'left') => {
    g.font = `${weight} ${size}px ${FONT}`
    g.fillStyle = color
    g.textAlign = align
    g.textBaseline = 'alphabetic'
    g.fillText(s, x, y)
  }
  const box = (x: number, y: number, w: number, h: number, radius: number, fill: string, stroke?: string) => {
    g.beginPath()
    g.roundRect(x, y, w, h, radius)
    g.fillStyle = fill
    g.fill()
    if (stroke) {
      g.strokeStyle = stroke
      g.lineWidth = 2
      g.stroke()
    }
  }
  /** Wraps text into lines that fit `width`. */
  const wrap = (s: string, width: number, size: number, weight = 400) => {
    g.font = `${weight} ${size}px ${FONT}`
    const lines: string[] = []
    let line = ''
    for (const word of s.split(' ')) {
      const next = line ? `${line} ${word}` : word
      if (g.measureText(next).width > width && line) {
        lines.push(line)
        line = word
      } else line = next
    }
    if (line) lines.push(line)
    return lines
  }
  const fit = (s: string, width: number, size: number, weight = 400) => {
    g.font = `${weight} ${size}px ${FONT}`
    if (g.measureText(s).width <= width) return s
    let t = s
    while (t.length > 1 && g.measureText(`${t}…`).width > width) t = t.slice(0, -1)
    return `${t}…`
  }

  // Header band.
  g.fillStyle = C.navy
  g.fillRect(0, 0, W, 210)
  text('KleanAspect', PAD, 70, 26, 700, '#93c5fd')
  text(`Monthly report · ${monthName}`, PAD, 128, 46, 700, '#ffffff')
  text([scope === 'Household' ? data.household?.name || 'Household' : scope, r.current ? 'month still running' : 'full month'].join(' · '), PAD, 172, 24, 400, '#cbd5e1')

  // Headline.
  let y = 250
  const top = headline(r, money, hasIncome)
  const toneColour = top.tone === 'over' ? C.red : top.tone === 'warn' ? C.amber : top.tone === 'saved' ? C.green : C.brand
  const headLines = wrap(top.text.replace(/[\u{1F300}-\u{1FAFF}]\s?/gu, ''), W - PAD * 2 - 48, 28, 600).slice(0, 2)
  const headH = 40 + headLines.length * 38
  box(PAD, y, W - PAD * 2, headH, 18, '#f8fafc', C.line)
  g.fillStyle = toneColour
  g.fillRect(PAD, y + 14, 6, headH - 28)
  headLines.forEach((l, i) => text(l, PAD + 30, y + 52 + i * 38, 28, 600, C.text))
  y += headH + 32

  // Tiles.
  const tiles: [string, string, string, string][] = []
  if (hasIncome) tiles.push(['Income', money(Math.round(r.income)), '', C.text])
  tiles.push([r.current ? 'Spent so far' : 'Spent', money(Math.round(r.spent)), hasIncome ? `${Math.round((r.spent / r.income) * 100)}% of income` : '', C.text])
  if (hasIncome) {
    if (r.current) tiles.push([r.left >= 0 ? 'Left this month' : 'Short this month', money(Math.abs(Math.round(r.left))), r.due > 0 ? `after ${money(Math.round(r.due))} still due` : '', r.left >= 0 ? C.green : C.red])
    else tiles.push([r.saved >= 0 ? 'Saved' : 'Short', money(Math.abs(Math.round(r.saved))), r.income ? `${Math.round((r.saved / r.income) * 100)}% of income` : '', r.saved >= 0 ? C.green : C.red])
  }
  const gap = 20
  const tw = (W - PAD * 2 - gap * (tiles.length - 1)) / tiles.length
  tiles.forEach(([label, value, sub, color], i) => {
    const x = PAD + i * (tw + gap)
    box(x, y, tw, 150, 18, '#ffffff', C.line)
    text(label, x + 24, y + 44, 22, 500, C.muted)
    text(value, x + 24, y + 96, 40, 700, color)
    if (sub) text(fit(sub, tw - 48, 19), x + 24, y + 130, 19, 400, C.faint)
  })
  y += 150 + 40

  // Where the money went.
  if (hasIncome && r.spent > 0) {
    text('Where the money went', PAD, y + 24, 24, 600, C.text)
    text(`${money(Math.round(r.spent))} of ${money(Math.round(r.income))}`, W - PAD, y + 24, 20, 400, C.muted, 'right')
    const bx = PAD
    const bw = W - PAD * 2
    const total = Math.max(r.income, r.spent)
    let x = bx
    g.save()
    g.beginPath()
    g.roundRect(bx, y + 44, bw, 22, 11)
    g.clip()
    g.fillStyle = C.soft
    g.fillRect(bx, y + 44, bw, 22)
    for (const c of cats.filter((c) => c.spent > 0)) {
      const w = (c.spent / total) * bw
      g.fillStyle = colour[c.category]
      g.fillRect(x, y + 44, w, 22)
      x += w
    }
    const rest = r.current ? r.left : r.saved
    if (rest > 0) {
      g.fillStyle = C.greenSoft
      g.fillRect(x, y + 44, (rest / total) * bw, 22)
    }
    g.restore()
    y += 110
  } else y += 10

  // Categories.
  const breaks = [y]
  text('By category', PAD, y + 8, 28, 700, C.text)
  text(userId ? 'Against the month before' : 'Spent against the plan', W - PAD, y + 8, 20, 400, C.muted, 'right')
  y += 36
  for (const c of shown) {
    breaks.push(y)
    const info = planCategory[c.category]
    const msg = categoryMessage(c, month, r.progress, money)
    g.fillStyle = C.line
    g.fillRect(PAD, y, W - PAD * 2, 1)
    g.beginPath()
    g.arc(PAD + 10, y + 34, 8, 0, Math.PI * 2)
    g.fillStyle = colour[c.category]
    g.fill()
    text(info.label, PAD + 32, y + 42, 25, 600, C.text)
    const over = c.planned !== undefined && planRatio(c) > 1
    const right = c.period ? `${money(Math.round(c.spent))} this month` : c.planned !== undefined ? `${money(Math.round(c.spent))} / ${money(Math.round(c.planned))}` : `${money(Math.round(c.spent))}`
    text(right, W - PAD, y + 42, 24, 600, over ? C.red : C.text, 'right')
    if (c.planned !== undefined) {
      const bw = 300
      const bx = W - PAD - bw
      box(bx, y + 56, bw, 10, 5, C.soft)
      const ratio = Math.min(1, planRatio(c))
      if (ratio > 0) box(bx, y + 56, Math.max(10, bw * ratio), 10, 5, over ? C.red : ratio >= 0.8 ? C.amber : C.brand)
    }
    let lines = 1
    if (msg) {
      const width = c.planned !== undefined ? W - PAD * 2 - 380 : W - PAD * 2 - 40
      const all = wrap(msg.text.replace(/[\u{1F300}-\u{1FAFF}]\s?/gu, ''), width, 19)
      const two = all.length > 2 ? [all[0], fit(all.slice(1).join(' '), width, 19)] : all
      lines = two.length
      two.forEach((l, i) => text(l, PAD + 32, y + 74 + i * 26, 19, 400, msg.tone === 'over' ? C.red : msg.tone === 'saved' || msg.tone === 'less' ? C.green : C.muted))
    }
    y += 92 + (lines - 1) * 26
  }
  if (cats.length > shown.length) {
    text(`and ${cats.length - shown.length} more in the app`, PAD + 32, y + 26, 19, 400, C.faint)
    y += 40
  }

  // The last few months.
  breaks.push(y)
  if (trend.length > 1) {
    y += 30
    text(hasIncome ? 'Saved each month' : 'Spent each month', PAD, y + 8, 28, 700, C.text)
    y += 40
    const value = (t: (typeof trend)[number]) => (hasIncome ? t.saved : t.spent)
    const max = Math.max(1, ...trend.map((t) => Math.abs(value(t))))
    const slot = (W - PAD * 2) / trend.length
    const base = y + 220
    trend.forEach((t, i) => {
      const v = value(t)
      const h = t.hasData ? Math.max(6, (Math.abs(v) / max) * 170) : 0
      const x = PAD + i * slot + slot * 0.2
      const w = slot * 0.6
      box(x, base - h, w, h, 8, !hasIncome ? '#fb923c' : v >= 0 ? (t.month === month ? C.green : '#34d399') : C.red)
      text(t.hasData ? short(v) : '–', x + w / 2, base - h - 12, 19, 600, v < 0 ? C.red : C.muted, 'center')
      text(formatMonth(`${t.month}-01`).slice(0, 3), x + w / 2, base + 30, 20, t.month === month ? 700 : 400, t.month === month ? C.text : C.muted, 'center')
    })
    y = base + 50
  }

  // Footer, then trim the page to what was drawn.
  breaks.push(y)
  const end = Math.min(height, y + 110)
  breaks.push(end)
  g.fillStyle = C.line
  g.fillRect(PAD, end - 70, W - PAD * 2, 1)
  text(`Made with KleanAspect on ${formatDateLong(today)}`, PAD, end - 32, 19, 400, C.faint)
  text(`${monthName} · ${scope}`, W - PAD, end - 32, 19, 400, C.faint, 'right')
  const page = document.createElement('canvas')
  page.width = W * scale
  page.height = end * scale
  page.getContext('2d')!.drawImage(canvas, 0, 0)

  const baseName = `KleanAspect - Monthly report - ${scope} - ${monthName}`.replace(/[\\/:*?"<>|]/g, '')
  return { canvas: page, baseName, breaks, title: `Monthly report · ${monthName} · ${scope}` }
}

/** ₹26.6k, −₹1.2k */
function short(n: number) {
  const a = Math.abs(n)
  const s = a >= 100000 ? `${(a / 100000).toFixed(a >= 1000000 ? 0 : 1)}L` : a >= 1000 ? `${(a / 1000).toFixed(a >= 10000 ? 0 : 1)}k` : String(Math.round(a))
  return `${n < 0 ? '−' : ''}₹${s}`
}

const blobOf = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not draw the report.'))), type, quality))

function download(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Shares the report picture (the phone's share sheet), or downloads it where sharing files isn't possible. */
export async function shareReportImage(data: AppData, month: string, today: ISODate, userId?: Id) {
  const pic = drawReport(data, month, today, userId)
  const blob = await blobOf(pic.canvas, 'image/png')
  const file = new File([blob], `${pic.baseName}.png`, { type: 'image/png' })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: pic.title })
      return
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return
    }
  }
  download(blob, file.name)
}

/** The report as an A4 PDF: the picture at full page width, split between rows onto as many pages as it needs. */
export async function downloadReportPdf(data: AppData, month: string, today: ISODate, userId?: Id) {
  const pic = drawReport(data, month, today, userId)
  const scale = pic.canvas.width / W
  const pageHeight = W * (PAGE.h - PAGE.margin * 2) / (PAGE.w - PAGE.margin * 2)
  const pages: Uint8Array[] = []
  const sizes: [number, number][] = []
  let top = 0
  const end = pic.canvas.height / scale
  while (top < end - 1) {
    // The last break that still fits on this page (or a hard cut if a single row is taller than a page).
    const fits = pic.breaks.filter((b) => b > top + 1 && b - top <= pageHeight)
    const bottom = end - top <= pageHeight ? end : fits.length ? fits[fits.length - 1] : top + pageHeight
    const slice = document.createElement('canvas')
    slice.width = pic.canvas.width
    slice.height = Math.round((bottom - top) * scale)
    const g = slice.getContext('2d')!
    g.fillStyle = '#ffffff'
    g.fillRect(0, 0, slice.width, slice.height)
    g.drawImage(pic.canvas, 0, Math.round(top * scale), slice.width, slice.height, 0, 0, slice.width, slice.height)
    pages.push(new Uint8Array(await (await blobOf(slice, 'image/jpeg', 0.92)).arrayBuffer()))
    sizes.push([slice.width, slice.height])
    top = bottom
  }
  const pdf = pdfWithImages(pages.map((jpeg, i) => ({ jpeg, width: sizes[i][0], height: sizes[i][1] })), pic.title)
  download(new Blob([pdf], { type: 'application/pdf' }), `${pic.baseName}.pdf`)
}

const PAGE = { w: 595.28, h: 841.89, margin: 28 }

/** An A4 PDF with one JPEG per page, each at the page's width (less a margin), from the top. */
export function pdfWithImages(images: { jpeg: Uint8Array; width: number; height: number }[], title: string): Uint8Array<ArrayBuffer> {
  const { w: pageW, h: pageH, margin } = PAGE
  const enc = new TextEncoder()
  const parts: Uint8Array[] = []
  const offsets: number[] = []
  let length = 0
  const push = (p: Uint8Array | string) => {
    const bytes = typeof p === 'string' ? enc.encode(p) : p
    parts.push(bytes)
    length += bytes.length
  }
  const object = (n: number, body: (string | Uint8Array)[]) => {
    offsets[n] = length
    push(`${n} 0 obj\n`)
    body.forEach(push)
    push('\nendobj\n')
  }
  const pdfText = (t: string) => `(${t.replace(/·/g, '-').replace(/[\\()]/g, (c) => `\\${c}`).replace(/[^\x20-\x7e]/g, '')})`
  const n = images.length
  // 1 catalog, 2 pages, 3 info, then for each page: page, image, contents.
  const pageObj = (i: number) => 4 + i * 3

  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')
  object(1, ['<< /Type /Catalog /Pages 2 0 R >>'])
  object(2, [`<< /Type /Pages /Kids [${images.map((_, i) => `${pageObj(i)} 0 R`).join(' ')}] /Count ${n} >>`])
  object(3, [`<< /Title ${pdfText(title)} /Producer (KleanAspect) >>`])
  images.forEach(({ jpeg, width, height }, i) => {
    const s = Math.min((pageW - margin * 2) / width, (pageH - margin * 2) / height)
    const w = width * s
    const h = height * s
    const x = (pageW - w) / 2
    const y = pageH - margin - h
    const content = `q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)} cm /Im0 Do Q`
    const at = pageObj(i)
    object(at, [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 ${at + 1} 0 R >> >> /Contents ${at + 2} 0 R >>`])
    object(at + 1, [`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, jpeg, '\nendstream'])
    object(at + 2, [`<< /Length ${content.length} >>\nstream\n${content}\nendstream`])
  })
  const xref = length
  push(`xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`)
  push(`trailer\n<< /Size ${offsets.length} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
  const out = new Uint8Array(length)
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}
