/**
 * Único punto de escritura del saldo de energía (user_balances.kwh_balance).
 * Toda acreditación (pagos, transferencias, vouchers, ajustes) y todo débito (cargas,
 * devoluciones) pasa por aquí y deja registro en balance_transactions.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import { round3, usdToKwh } from '@/lib/billing'

export interface WalletMovement {
  type: string
  description: string
  /** Monto en USD asociado (pago recibido, devolución). Se guarda solo para contabilidad interna. */
  amountUsd?: number
  chargingSessionId?: string
  stripeSessionId?: string
}

export interface WalletResult {
  kwhBefore: number
  kwhAfter: number
  kwhDelta: number
}

export async function getKwhBalance(db: SupabaseClient, userId: string): Promise<number> {
  const { data } = await db.from('user_balances').select('kwh_balance').eq('user_id', userId).maybeSingle()
  return Number(data?.kwh_balance ?? 0)
}

/**
 * Suma (kwhDelta > 0) o resta (kwhDelta < 0) energía. Nunca deja saldo negativo:
 * si se intenta restar más de lo disponible, resta solo lo disponible.
 */
export async function adjustKwh(
  db: SupabaseClient,
  userId: string,
  kwhDelta: number,
  mov: WalletMovement
): Promise<WalletResult> {
  let kwhBefore: number
  let applied: number
  let kwhAfter: number

  // Actualización atómica en la BD (bloquea la fila): evita perder movimientos concurrentes.
  const { data: rpc, error: rpcErr } = await db.rpc('adjust_kwh', { p_user_id: userId, p_delta: kwhDelta })
  if (!rpcErr && rpc) {
    const row = Array.isArray(rpc) ? rpc[0] : rpc
    kwhBefore = Number(row.kwh_before)
    applied = Number(row.kwh_applied)
    kwhAfter = Number(row.kwh_after)
  } else {
    // Respaldo mientras la migración 20261208_seguridad no esté aplicada (función inexistente).
    if (rpcErr && rpcErr.code !== 'PGRST202') throw new Error('Error actualizando saldo de energía: ' + rpcErr.message)
    kwhBefore = await getKwhBalance(db, userId)
    applied = kwhDelta < 0 ? -Math.min(-kwhDelta, Math.max(0, kwhBefore)) : kwhDelta
    kwhAfter = round3(kwhBefore + applied)
    const { error } = await db.from('user_balances').upsert(
      { user_id: userId, kwh_balance: kwhAfter, updated_at: new Date().toISOString() },
      { onConflict: 'user_id' }
    )
    if (error) throw new Error('Error actualizando saldo de energía: ' + error.message)
  }

  const { error: txErr } = await db.from('balance_transactions').insert({
    user_id: userId,
    amount: mov.amountUsd ?? 0,
    type: mov.type,
    description: mov.description,
    charging_session_id: mov.chargingSessionId ?? null,
    stripe_session_id: mov.stripeSessionId ?? null,
    kwh_amount: round3(applied),
    kwh_before: kwhBefore,
    kwh_after: kwhAfter,
  })
  if (txErr) console.error('[wallet] balance_transactions insert failed:', txErr.message)

  return { kwhBefore, kwhAfter, kwhDelta: round3(applied) }
}

/** Acredita un pago en USD como kWh a la tarifa vigente. */
export async function creditPurchase(
  db: SupabaseClient,
  userId: string,
  amountUsd: number,
  mov: Omit<WalletMovement, 'amountUsd'>
): Promise<WalletResult> {
  const kwh = usdToKwh(amountUsd)
  return adjustKwh(db, userId, kwh, {
    ...mov,
    amountUsd,
    description: `${mov.description} → ${kwh.toFixed(2)} kWh`,
  })
}
