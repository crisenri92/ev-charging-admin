import type { NextRequest } from 'next/server'
import { timingSafeEqual } from 'crypto'

/**
 * Verifica la cookie (o cabecera x-admin-token) contra ADMIN_SECRET.
 * El middleware NO protege /api, así que toda ruta admin debe llamar esto.
 * Sin ADMIN_SECRET configurado, nadie es admin (sin valor por defecto).
 */
export function isAdminRequest(req: NextRequest | Request): boolean {
  const secret = process.env.ADMIN_SECRET
  if (!secret) return false
  const header = req.headers.get('x-admin-token')
  const cookie = 'cookies' in req
    ? (req as NextRequest).cookies.get('admin_token')?.value
    : /(?:^|;\s*)admin_token=([^;]+)/.exec(req.headers.get('cookie') ?? '')?.[1]
  const token = header || cookie
  if (!token) return false
  const a = Buffer.from(token)
  const b = Buffer.from(secret)
  return a.length === b.length && timingSafeEqual(a, b)
}
