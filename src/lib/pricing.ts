import { PRICE_PER_KWH } from '@/lib/billing'


/**
 * Tarifa vigente. Decisión 7 dic 2026: tarifa ÚNICA ($0,15/kWh, BILLING_PRICE_PER_KWH),
 * la misma con la que se convierten los pagos a kWh. Las reglas por franja horaria
 * (tabla pricing_rules) NO se aplican: mostrarlas haría que el usuario vea un precio
 * distinto al que realmente se le cobra.
 */
export async function getCurrentPrice(
  _serviceRoleKey?: string,
  _date = new Date()
): Promise<{ price: number; ruleName: string }> {
  return { price: PRICE_PER_KWH, ruleName: 'Tarifa única' }
}
