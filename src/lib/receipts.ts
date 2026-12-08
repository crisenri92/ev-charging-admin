import type { SupabaseClient } from '@supabase/supabase-js'

export const RECEIPTS_BUCKET = 'transfer-receipts'

/**
 * Extrae la ruta dentro del bucket a partir de una URL de Supabase Storage
 * (pública o firmada) o de una ruta ya relativa. Devuelve null si no es del bucket.
 */
export function receiptPath(urlOrPath: string | null | undefined): string | null {
  if (!urlOrPath) return null
  const s = String(urlOrPath)
  if (!/^https?:\/\//i.test(s)) return s.replace(/^\/+/, '')
  const base = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').replace(/\/+$/, '')
  if (!base || !s.startsWith(base + '/storage/v1/object/')) return null
  const m = s.slice(base.length).match(/^\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/([^?#]+)/)
  if (!m || m[1] !== RECEIPTS_BUCKET) return null
  return decodeURIComponent(m[2])
}

/** Descarga el comprobante con service role (funciona aunque el bucket sea privado). */
export async function downloadReceipt(db: SupabaseClient, path: string): Promise<{ data: string; mediaType: string }> {
  const { data, error } = await db.storage.from(RECEIPTS_BUCKET).download(path)
  if (error || !data) throw new Error('No se pudo descargar el comprobante: ' + (error?.message ?? 'vacío'))
  const buf = Buffer.from(await data.arrayBuffer())
  const ext = path.split('.').pop()?.toLowerCase()
  const byExt: Record<string, string> = { pdf: 'application/pdf', png: 'image/png', webp: 'image/webp', gif: 'image/gif', jpg: 'image/jpeg', jpeg: 'image/jpeg' }
  const mediaType = (data.type && data.type !== 'application/octet-stream' ? data.type : byExt[ext ?? '']) || 'image/jpeg'
  return { data: buf.toString('base64'), mediaType }
}

/** URL firmada temporal para que el admin vea el comprobante. */
export async function signedReceiptUrl(db: SupabaseClient, urlOrPath: string | null, seconds = 3600): Promise<string | null> {
  const path = receiptPath(urlOrPath)
  if (!path) return urlOrPath
  const { data } = await db.storage.from(RECEIPTS_BUCKET).createSignedUrl(path, seconds)
  return data?.signedUrl ?? urlOrPath
}
