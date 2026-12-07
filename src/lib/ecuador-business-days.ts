// src/lib/ecuador-business-days.ts
// Días hábiles bancarios en Ecuador (zona America/Guayaquil, UTC-5 sin horario de verano).
// Los bancos ecuatorianos fechan las transferencias hechas en fin de semana o feriado
// con el siguiente día hábil, así que la fecha impresa puede ser "futura" respecto
// al momento real del pago. La fecha NUNCA es motivo de rechazo automático.

// Feriados nacionales de descanso obligatorio (fechas ya trasladadas según el
// calendario oficial 2026–2030 del Viceministerio de Turismo). Se incluyen también
// las fechas originales de los feriados trasladados por si algún banco no labora.
// Actualizar cada año; fuera de estos años solo se consideran fines de semana.
const HOLIDAYS = new Set<string>([
  // 2026
  '2026-01-01', '2026-01-02', '2026-02-16', '2026-02-17', '2026-04-03', '2026-05-01',
  '2026-05-24', '2026-05-25', '2026-08-10', '2026-10-09', '2026-11-02', '2026-11-03',
  '2026-12-25',
  // 2027
  '2027-01-01', '2027-02-08', '2027-02-09', '2027-03-26', '2027-04-30', '2027-05-01',
  '2027-05-24', '2027-08-09', '2027-08-10', '2027-10-08', '2027-10-09', '2027-11-01',
  '2027-11-02', '2027-11-03', '2027-12-25',
])

export const HOLIDAY_YEARS_COVERED = [2026, 2027]

const EC_OFFSET_MS = -5 * 60 * 60 * 1000

/** Fecha de hoy en Ecuador como 'YYYY-MM-DD'. */
export function todayInEcuador(now: Date = new Date()): string {
  return new Date(now.getTime() + EC_OFFSET_MS).toISOString().slice(0, 10)
}

function parseYmd(ymd: string): Date {
  return new Date(`${ymd}T00:00:00Z`)
}

function toYmd(d: Date): string {
  return d.toISOString().slice(0, 10)
}

function addDays(ymd: string, n: number): string {
  const d = parseYmd(ymd)
  d.setUTCDate(d.getUTCDate() + n)
  return toYmd(d)
}

export function isBusinessDay(ymd: string): boolean {
  const dow = parseYmd(ymd).getUTCDay()
  return dow !== 0 && dow !== 6 && !HOLIDAYS.has(ymd)
}

/** Suma n días hábiles (n >= 0) a una fecha. */
export function addBusinessDays(ymd: string, n: number): string {
  let cur = ymd
  let left = n
  while (left > 0) {
    cur = addDays(cur, 1)
    if (isBusinessDay(cur)) left--
  }
  return cur
}

export interface ReceiptDateCheck {
  ok: boolean
  reason: string
}

/** Días hábiles hacia adelante que se toleran (fin de semana + feriado puente). */
export const FORWARD_BUSINESS_DAYS = 2
/** Antigüedad máxima (días calendario) antes de pasar a revisión manual. */
export const MAX_AGE_DAYS = 10

/**
 * Valida la fecha impresa en el comprobante con tolerancia de días hábiles.
 * - Sin fecha legible: ok (no es motivo de descarte).
 * - Hasta FORWARD_BUSINESS_DAYS días hábiles después de hoy: ok (banco fechó al siguiente hábil).
 * - Más antigua que MAX_AGE_DAYS o más futura que la tolerancia: no ok → revisión manual, nunca rechazo.
 */
export function checkReceiptDate(receiptYmd: string | null | undefined, now: Date = new Date()): ReceiptDateCheck {
  if (!receiptYmd || !/^\d{4}-\d{2}-\d{2}$/.test(receiptYmd)) {
    return { ok: true, reason: 'Fecha no detectada; no se usa como criterio' }
  }
  const today = todayInEcuador(now)
  const latest = addBusinessDays(today, FORWARD_BUSINESS_DAYS)
  const earliest = addDays(today, -MAX_AGE_DAYS)
  if (receiptYmd > latest) {
    return { ok: false, reason: `Fecha del comprobante (${receiptYmd}) posterior a ${latest}, fuera de la tolerancia por feriados` }
  }
  if (receiptYmd < earliest) {
    return { ok: false, reason: `Comprobante con más de ${MAX_AGE_DAYS} días de antigüedad (${receiptYmd})` }
  }
  return { ok: true, reason: `Fecha ${receiptYmd} dentro de la tolerancia (hoy ${today}, máximo ${latest})` }
}

/** Normaliza un número de comprobante para comparar duplicados. */
export function normalizeReference(ref: string | null | undefined): string | null {
  if (!ref) return null
  const n = String(ref).toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^0+(?=\d)/, '')
  return n.length >= 4 ? n : null
}
