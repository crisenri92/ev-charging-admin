/**
 * Modelo de saldo (decidido 2026-12-07): el usuario compra ENERGÍA prepagada.
 *  - El saldo vive en user_balances.kwh_balance (kWh). No se muestra dinero al usuario.
 *  - Cada pago en USD se convierte a kWh con la tarifa vigente ($0.15/kWh).
 *  - Cada carga descuenta los kWh medidos por el cargador.
 *  - Los minutos son solo un ESTIMADO (kWh ÷ potencia nominal).
 * user_balances.balance (USD) y minutes_balance quedan como columnas heredadas, sin uso.
 */

export const PRICE_PER_KWH = Number(process.env.BILLING_PRICE_PER_KWH || 0.15)
export const CHARGER_POWER_KW = Number(process.env.BILLING_CHARGER_POWER_KW || 7.2)

export const round3 = (n: number) => Math.round(n * 1000) / 1000

/** kWh que se compran con un monto en USD. */
export function usdToKwh(amountUsd: number): number {
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) return 0
  return round3(amountUsd / PRICE_PER_KWH)
}

/** Minutos ESTIMADOS de carga para una cantidad de kWh a potencia nominal. */
export function kwhToEstimatedMinutes(kwh: number, powerKw: number = CHARGER_POWER_KW): number {
  if (!Number.isFinite(kwh) || kwh <= 0) return 0
  const p = Number.isFinite(powerKw) && powerKw > 0 ? powerKw : CHARGER_POWER_KW
  return Math.floor((kwh / p) * 60)
}

/**
 * Valida el secreto compartido entre el CSMS y el admin.
 * El CSMS envía su ADMIN_SECRET, que en el admin está guardado como CSMS_WEBHOOK_SECRET
 * (verificado en Railway el 2026-12-07). ADMIN_SECRET del admin se acepta también para llamadas internas.
 */
export function isInternalRequest(authHeader: string | null): boolean {
  const accepted = [process.env.CSMS_WEBHOOK_SECRET, process.env.ADMIN_SECRET].filter(
    (s): s is string => !!s && s.length >= 16
  )
  return accepted.some(secret => authHeader === `Bearer ${secret}`)
}
