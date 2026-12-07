import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Dinero realmente recibido (USD), con la misma regla que la columna "Pagado" de Usuarios:
 * - movimientos 'recharge' con monto > 0, excepto [TEST] y vouchers;
 * - antes del 7 dic 2026 13:30 UTC, DEUNA y transferencias no dejaban movimiento 'recharge':
 *   se toman de payments / transfer_requests aprobados (fecha = updated_at).
 * Excluye cuentas de prueba (profiles.is_test).
 */
export const LEGACY_CUTOFF = '2026-12-07T13:30:00Z'

export interface Receipt { userId: string; amount: number; at: string }

export async function getReceipts(db: SupabaseClient, testIds: Set<string>): Promise<Receipt[]> {
  const [txs, pays, transfers] = await Promise.all([
    db.from('balance_transactions').select('user_id, amount, description, created_at').eq('type', 'recharge').gt('amount', 0),
    db.from('payments').select('user_id, amount, updated_at').eq('status', 'approved').lt('updated_at', LEGACY_CUTOFF),
    db.from('transfer_requests').select('user_id, amount, updated_at').eq('status', 'approved').lt('updated_at', LEGACY_CUTOFF),
  ])
  const out: Receipt[] = []
  for (const t of txs.data ?? []) {
    const desc = String(t.description ?? '')
    if (desc.includes('[TEST]') || desc.startsWith('Voucher canjeado')) continue
    out.push({ userId: t.user_id, amount: Number(t.amount), at: t.created_at })
  }
  for (const p of [...(pays.data ?? []), ...(transfers.data ?? [])]) {
    out.push({ userId: p.user_id, amount: Number(p.amount ?? 0), at: p.updated_at })
  }
  return out.filter(r => r.userId && !testIds.has(r.userId))
}
