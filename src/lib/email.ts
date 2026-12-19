/**
 * Correo transaccional vía Resend (https://resend.com). Requiere RESEND_API_KEY y un remitente de un
 * dominio verificado en Resend (EMAIL_FROM, por defecto "RecargaT <avisos@recargat.app>").
 * Sin RESEND_API_KEY no envía nada y devuelve false.
 */
export async function sendEmail(to: string, subject: string, html: string): Promise<boolean> {
  const key = process.env.RESEND_API_KEY
  if (!key || !to) return false
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: process.env.EMAIL_FROM || 'RecargaT <avisos@recargat.app>', to, subject, html }),
      signal: AbortSignal.timeout(10000),
    })
    if (!res.ok) console.warn(`[email] Resend HTTP ${res.status}: ${await res.text().catch(() => '')}`)
    return res.ok
  } catch (e) {
    console.warn('[email] error:', e instanceof Error ? e.message : e)
    return false
  }
}
