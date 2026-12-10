/**
 * DEUNA está en pausa (10 dic 2026) hasta tener cuenta de producción y verificación de firma del webhook.
 * El código del flujo se conserva; para reactivarlo:
 *   DEUNA_ENABLED=true + DEUNA_WEBHOOK_SECRET (servidor) y NEXT_PUBLIC_DEUNA_ENABLED=true (app, requiere nuevo build).
 * Sin DEUNA_WEBHOOK_SECRET nunca se habilita: sin firma, cualquiera podría marcar un pago como aprobado.
 */
export const DEUNA_COMING_SOON_MSG = 'Estamos trabajando en los pagos con Deuna. ¡Muy pronto estarán disponibles! Mientras tanto, recarga por transferencia.'

export function isDeunaEnabled(): boolean {
  return process.env.DEUNA_ENABLED === 'true' && !!process.env.DEUNA_WEBHOOK_SECRET
}

/** Para la app (variable pública, se fija en el build). */
export const DEUNA_ENABLED_CLIENT = process.env.NEXT_PUBLIC_DEUNA_ENABLED === 'true'
