/**
 * Notificaciones web (Web Push) a los dispositivos que el usuario activó en Cuenta.
 * Funciona en Android y en iPhone solo si la app está instalada en la pantalla de inicio (iOS 16.4+).
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import webpush from 'web-push'

let configured = false
function configure(): boolean {
  if (configured) return true
  if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY) return false
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || 'mailto:soporte@recargat.app',
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY
  )
  configured = true
  return true
}

export interface PushMessage { title: string; body?: string; url?: string; tag?: string }

/** Envía a todas las suscripciones del usuario. Devuelve cuántas recibieron el aviso. */
export async function sendPushToUser(db: SupabaseClient, userId: string, msg: PushMessage): Promise<number> {
  if (!configure()) return 0
  const { data: subs } = await db.from('push_subscriptions').select('subscription').eq('user_id', userId)
  if (!subs?.length) return 0
  const payload = JSON.stringify({ title: msg.title, body: msg.body || '', url: msg.url || '/mobile', tag: msg.tag || 'ev-' + Date.now() })
  let sent = 0
  await Promise.allSettled(subs.map(async (row: { subscription: webpush.PushSubscription }) => {
    try {
      await webpush.sendNotification(row.subscription, payload)
      sent++
    } catch (e) {
      const code = (e as { statusCode?: number })?.statusCode
      if (code === 410 || code === 404) {
        await db.from('push_subscriptions').delete().eq('endpoint', row.subscription?.endpoint)
      }
    }
  }))
  return sent
}
