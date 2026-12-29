import { supabase } from '@/lib/supabase'

export const RECEIPT_EVENTS = [
  'picker_opened', 'picker_cancelled', 'file_selected',
  'ocr_failed', 'upload_failed', 'submit_failed', 'receipt_number_in_voucher',
] as const
export type ReceiptEvent = typeof RECEIPT_EVENTS[number]

/**
 * Deja rastro en los logs del servidor de lo que pasa en el teléfono al subir un comprobante.
 * No envía el nombre del archivo ni datos del comprobante. Nunca interrumpe al usuario.
 */
export async function logReceiptEvent(event: ReceiptEvent, info: { file?: File | null; detail?: string } = {}): Promise<void> {
  try {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) return
    await fetch('/api/transfer-requests/client-log', {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
      body: JSON.stringify({ event, detail: info.detail?.slice(0, 200), fileType: info.file?.type, fileSize: info.file?.size }),
    })
  } catch {}
}
