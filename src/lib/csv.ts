/**
 * CSV para Excel en español: BOM UTF-8 (tildes correctas), separador ';'
 * (Excel con configuración regional de Ecuador usa coma decimal), comillas escapadas
 * y protección contra fórmulas inyectadas (=, +, -, @).
 */
export function toCsv(headers: string[], rows: unknown[][]): string {
  const cell = (v: unknown): string => {
    if (v == null) return ''
    let s = typeof v === 'number' ? String(v).replace('.', ',') : String(v)
    if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s)) s = "'" + s
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const lines = [headers, ...rows].map(r => r.map(cell).join(';'))
  return '﻿' + lines.join('\r\n') + '\r\n'
}

export function csvResponseHeaders(filename: string): Record<string, string> {
  return {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${filename}"`,
  }
}

/** Fecha ISO -> 'YYYY-MM-DD HH:mm' en hora de Ecuador (UTC-5). */
export function ecuadorDateTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(new Date(iso).getTime() - 5 * 3600_000)
  return d.toISOString().slice(0, 16).replace('T', ' ')
}
