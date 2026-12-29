'use client'
import { useState, useEffect, useCallback, useRef, Suspense } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import { MobileToast } from '@/components/MobileToast'
import { BANK_INFO } from '@/lib/bank-info'
import { looksLikeReceiptNumber } from '@/lib/voucher-code'
import { logReceiptEvent } from '@/lib/receipt-client-log'
import { DEUNA_ENABLED_CLIENT, DEUNA_COMING_SOON_MSG } from '@/lib/deuna-availability'

const QUICK_AMOUNTS = [5, 10, 20, 50]
const CHARGER_POWER_KW = 7.2

interface Transaction {
  id: string
  amount: number
  type: string
  description: string
  balance_after: number
  kwh_amount?: number | null
  kwh_after?: number | null
  created_at: string
}

interface PendingPayment {
  id: string
  paymentId: string
  amount: number
  qrCode?: string
  deeplink?: string
  numericCode?: string
  expiresAt?: string
}

interface OcrResult {
  amount: number | null
  reference_number: string | null
  sender_name: string | null
}

interface ActiveSession {
  id: string
  charger_name: string | null
  started_at: string
  charging_started_at?: string | null
  cost: number
}

type PaymentMethod = 'deuna' | 'transfer'
type TransferStep = 'bank-info' | 'form' | 'success'

function formatChargingTime(minutes: number): string {
  if (minutes < 60) return `~${Math.round(minutes)} min`
  const h = Math.floor(minutes / 60)
  const m = Math.round(minutes % 60)
  return m > 0 ? `~${h}h ${m}min` : `~${h}h`
}

function formatElapsed(seconds: number): string {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  if (h > 0) return `${h.toString().padStart(2,'0')}:${m.toString().padStart(2,'0')}:${s.toString().padStart(2,'0')}`
  return `${m.toString().padStart(2,'0')}:${s.toString().padStart(2,'0')}`
}

/** "10", "10.50" o "10,50" -> número; null si no es un monto válido. */
function parseManualAmount(v: string): number | null {
  const t = v.trim().replace(/^\$\s*/, '')
  if (!/^\d{1,4}([.,]\d{1,2})?$/.test(t)) return null
  const n = Number(t.replace(',', '.'))
  return n > 0 ? n : null
}

/** Botón que abre el selector de archivos del teléfono y deja rastro si se cancela. */
function ReceiptPicker({ onFile, className, children }: { onFile: (f: File) => void; className: string; children: React.ReactNode }) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onCancel = () => logReceiptEvent('picker_cancelled')
    el.addEventListener('cancel', onCancel)
    return () => el.removeEventListener('cancel', onCancel)
  }, [])
  return (
    <>
      <input ref={ref} type="file" accept="image/*,application/pdf" className="sr-only" tabIndex={-1} aria-hidden="true"
        onChange={e => {
          const f = e.target.files?.[0]
          e.target.value = '' // permite volver a elegir el mismo archivo
          if (f) onFile(f)
        }} />
      <button type="button" className={className}
        onClick={() => { logReceiptEvent('picker_opened'); ref.current?.click() }}>
        {children}
      </button>
    </>
  )
}

function WalletContent() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const [balance, setBalance] = useState<number | null>(null)
  const [transactions, setTransactions] = useState<Transaction[]>([])
  const [myTransfers, setMyTransfers] = useState<{ id: string; amount: number; status: string; created_at: string }[]>([])
  const [loading, setLoading] = useState(true)
  const [recharging, setRecharging] = useState(false)
  const [waitingPayment, setWaitingPayment] = useState(false)
  const [pendingPayment, setPendingPayment] = useState<PendingPayment | null>(null)
  const [customAmount, setCustomAmount] = useState('')
  const [toast, setToast] = useState<{ msg: string; type: 'error'|'success'|'info' } | null>(null)
  const [pricePerKwh, setPricePerKwh] = useState<number>(0.15)
  const cancelledRef = useRef(false)

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(DEUNA_ENABLED_CLIENT ? 'deuna' : 'transfer')

  // Active session state
  const [activeSession, setActiveSession] = useState<ActiveSession | null>(null)
  const [sessionElapsed, setSessionElapsed] = useState(0)

  // Transfer state
  const [transferStep, setTransferStep] = useState<TransferStep>('bank-info')
  const [transferFile, setTransferFile] = useState<File | null>(null)
  const [transferLoading, setTransferLoading] = useState(false)
  const [ocrLoading, setOcrLoading] = useState(false)
  const [ocrResult, setOcrResult] = useState<OcrResult | null>(null)
  const [ocrError, setOcrError] = useState<string | null>(null)
  // Si la lectura automática falla, el usuario escribe el monto y el comprobante va a revisión manual
  const [manualAmount, setManualAmount] = useState('')
  const [manualReference, setManualReference] = useState('')
  const [copiedField, setCopiedField] = useState<string | null>(null)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [transferApproved, setTransferApproved] = useState(false)

  const [voucherCode, setVoucherCode] = useState('')
  const [redeeming, setRedeeming] = useState(false)
  const [voucherOpen, setVoucherOpen] = useState(false)
  const [voucherHint, setVoucherHint] = useState(false)

  useEffect(() => {
    if (searchParams.get('recharge') === 'success') {
      setToast({ msg: '✅ Recarga exitosa. Tu saldo fue actualizado.', type: 'success' })
    }
  }, [searchParams])

  const getToken = async () => {
    const { data: { session } } = await supabase.auth.getSession()
    return session?.access_token || null
  }

  const loadData = useCallback(async () => {
    const token = await getToken()
    if (!token) { router.push('/mobile/login'); return }
    const headers: Record<string, string> = { Authorization: 'Bearer ' + token }
    const [balRes, histRes, trRes] = await Promise.all([
      fetch('/api/wallet/balance', { headers }),
      fetch('/api/wallet/history', { headers }),
      fetch('/api/transfer-requests', { headers }).catch(() => null),
    ])
    const { kwh_balance: balance } = await balRes.json()
    const { transactions } = await histRes.json()
    const trJson = trRes && trRes.ok ? await trRes.json() : { transfer_requests: [] }
    setBalance(balance ?? 0)
    setTransactions(transactions || [])
    // Solo las de los últimos 7 días que siguen pendientes o fueron rechazadas (las aprobadas ya salen en movimientos)
    const weekAgo = Date.now() - 7 * 86400_000
    setMyTransfers((trJson.transfer_requests || []).filter((t: { status: string; created_at: string }) =>
      t.status !== 'approved' && new Date(t.created_at).getTime() > weekAgo))
    setLoading(false)
  }, [router])

  useEffect(() => {
    loadData()
    fetch('/api/pricing').then(r => r.json()).then(d => {
      if (d && d.price) setPricePerKwh(d.price)
    }).catch(() => {})
  }, [loadData])

  // Poll for active charging session
  useEffect(() => {
    let interval: ReturnType<typeof setInterval>
    const checkActiveSession = async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser()
        if (!user) return
        const { data } = await supabase
          .from('charging_sessions')
          .select('id, charger_name, started_at, charging_started_at, cost')
          .eq('user_id', user.id)
          .eq('status', 'active')
          .maybeSingle()
        setActiveSession(data || null)
        // Refresh balance while charging
        if (data) loadData()
      } catch {}
    }
    checkActiveSession()
    interval = setInterval(checkActiveSession, 30000)
    return () => clearInterval(interval)
  }, [loadData])

  // Update elapsed seconds every second for active session
  useEffect(() => {
    if (!activeSession) { setSessionElapsed(0); return }
    const update = () => {
      setSessionElapsed(Math.max(0, Math.round((Date.now() - new Date(activeSession.charging_started_at || activeSession.started_at).getTime()) / 1000)))
    }
    update()
    const interval = setInterval(update, 1000)
    return () => clearInterval(interval)
  }, [activeSession])

  const pollPayment = async (paymentId: string, token: string) => {
    setWaitingPayment(true)
    try {
      const pollRes = await fetch('/api/payments/poll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ paymentId }),
      })
      const pollData = await pollRes.json()
      if (cancelledRef.current) return
      if (pollData.status === 'approved') {
        setPendingPayment(null)
        setToast({ msg: '✅ Recarga confirmada. Tu saldo fue actualizado.', type: 'success' })
        loadData()
        return
      }
      if (pollData.status === 'failed' || pollData.status === 'expired') {
        setToast({ msg: 'El pago expiró o falló. Intenta de nuevo.', type: 'error' })
        return
      }
      setToast({ msg: 'Aún no se confirma el pago. Puedes seguir esperando.', type: 'info' })
    } catch {
      if (!cancelledRef.current) {
        setToast({ msg: 'No se pudo consultar el pago. Intenta de nuevo.', type: 'error' })
      }
    } finally {
      setWaitingPayment(false)
    }
  }

  const handleRecharge = async (amount: number) => {
    if (recharging || waitingPayment || amount < 1) return
    cancelledRef.current = false
    setRecharging(true)
    try {
      const token = await getToken()
      if (!token) { router.push('/mobile/login'); return }
      const res = await fetch('/api/payments/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ provider: 'deuna', context: 'wallet_recharge', amount }),
      })
      const data = await res.json()
      if (!res.ok || !data.success) {
        setToast({ msg: data.error || 'No se pudo crear el pago', type: 'error' })
        return
      }
      const payment = data.payment as PendingPayment
      setPendingPayment(payment)
      pollPayment(payment.paymentId, token)
    } catch {
      setToast({ msg: 'Error de conexión. Intenta de nuevo.', type: 'error' })
    } finally {
      setRecharging(false)
    }
  }

  const closePaymentModal = () => {
    cancelledRef.current = true
    setPendingPayment(null)
    setWaitingPayment(false)
  }

  const copyToClipboard = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopiedField(label)
      setTimeout(() => setCopiedField(null), 2000)
    } catch {
      setToast({ msg: 'No se pudo copiar', type: 'error' })
    }
  }

  const uploadReceipt = async (file: File): Promise<string> => {
    const { data: { user } } = await supabase.auth.getUser()
    const ext = file.name.split('.').pop() || 'jpg'
    const path = `${user?.id}/${Date.now()}.${ext}`
    setUploadProgress(30)
    const { error } = await supabase.storage
      .from('transfer-receipts')
      .upload(path, file, { contentType: file.type, upsert: false })
    if (error) throw new Error('Error subiendo comprobante: ' + error.message)
    setUploadProgress(80)
    const { data: urlData } = supabase.storage.from('transfer-receipts').getPublicUrl(path)
    setUploadProgress(100)
    return urlData.publicUrl
  }

  const handleTransferSubmit = async () => {
    if (!transferFile) return
    const manual = !ocrResult
    const amount = ocrResult ? ocrResult.amount : parseManualAmount(manualAmount)
    if (!amount || amount <= 0) { setToast({ msg: 'Escribe el monto que transferiste.', type: 'error' }); return }
    let step: 'upload_failed' | 'submit_failed' = 'upload_failed'
    setTransferLoading(true)
    setUploadProgress(0)
    try {
      const token = await getToken()
      if (!token) { router.push('/mobile/login'); return }
      const receiptUrl = await uploadReceipt(transferFile)
      step = 'submit_failed'
      const res = await fetch('/api/transfer-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({
          amount,
          reference_number: (ocrResult ? ocrResult.reference_number : manualReference.trim()) || undefined,
          sender_name: ocrResult?.sender_name || undefined,
          manual,
          receipt_url: receiptUrl,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Error al enviar la solicitud')
      const status = data.transfer_request?.status
      setTransferApproved(status === 'approved')
      if (status === 'approved') {
        setToast({ msg: 'Transferencia aprobada automáticamente. ¡Saldo acreditado!', type: 'success' })
        loadData()
      } else if (status === 'rejected') {
        setToast({ msg: 'El comprobante no fue válido. Revisa la imagen y vuelve a intentar.', type: 'error' })
        return
      }
      setTransferStep('success')
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error desconocido'
      logReceiptEvent(step, { file: transferFile, detail: msg })
      setToast({ msg, type: 'error' })
    } finally {
      setTransferLoading(false)
      setUploadProgress(0)
    }
  }

  const resetTransfer = () => {
    setTransferFile(null)
    setOcrResult(null)
    setOcrError(null)
    setOcrLoading(false)
    setManualAmount('')
    setManualReference('')
    setTransferStep('bank-info')
    setUploadProgress(0)
  }

  // El archivo se conserva aunque falle la lectura: el usuario puede reintentar o enviarlo a revisión manual.
  const handleFileSelect = async (file: File) => {
    setTransferStep('form')
    setTransferFile(file)
    setOcrResult(null)
    setOcrError(null)
    setManualAmount('')
    setManualReference('')
    setOcrLoading(true)
    logReceiptEvent('file_selected', { file })
    try {
      const token = await getToken()
      if (!token) { router.push('/mobile/login'); return }
      const fd = new FormData()
      fd.append('image', file)
      const res = await fetch('/api/ocr', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        body: fd,
      })
      if (!res.ok) throw new Error('OCR HTTP ' + res.status)
      const json = await res.json()
      const data: OcrResult = json.data ?? {}
      if (typeof data.amount !== 'number' || data.amount <= 0) {
        setManualReference(data.reference_number ?? '')
        setOcrError('No pudimos leer el monto de tu comprobante.')
        logReceiptEvent('ocr_failed', { file, detail: 'sin monto' })
      } else {
        setOcrResult(data)
      }
    } catch (err: unknown) {
      setOcrError('No pudimos leer tu comprobante automáticamente.')
      logReceiptEvent('ocr_failed', { file, detail: err instanceof Error ? err.message : String(err) })
    } finally {
      setOcrLoading(false)
    }
  }

  // Texto del movimiento para el usuario: sin montos en dinero ni etiquetas internas.
  function txLabel(t: Transaction): string {
    const d = String(t.description || '')
    const credit = (t.kwh_amount ?? t.amount) > 0
    if (credit) {
      if (/voucher/i.test(d)) return 'Código canjeado'
      if (/transferencia/i.test(d)) return 'Recarga por transferencia'
      if (/deuna/i.test(d)) return 'Recarga con DEUNA'
      if (/stripe|tarjeta/i.test(d)) return 'Recarga con tarjeta'
      if (t.type === 'refund') return 'Devolución de energía'
      if (t.type === 'manual_adjustment') return 'Ajuste de saldo'
      return 'Recarga'
    }
    if (t.type === 'manual_adjustment') return 'Ajuste de saldo'
    const clean = d.replace(/\[TEST\]\s*/g, '').replace(/\s*[—-]?\s*\$\s?[\d.,]+(\s*USD)?/gi, '').replace(/\s*→.*$/, '').trim()
    return clean || 'Carga eléctrica'
  }

  function txIcon(type: string, amount: number) {
    if (type === 'voucher') return '🎁'
    if (type === 'transfer') return '🏦'
    if (type === 'balance_recharge' || type === 'topup' || type === 'recharge' || amount > 0) return '💸'
    if (type === 'charge' || type === 'charge_deduction') return '⚡'
    return '💸'
  }

  function formatDate(iso: string) {
    const d = new Date(iso)
    const now = new Date()
    const diff = now.getTime() - d.getTime()
    if (diff < 86400000) return d.toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit' })
    return d.toLocaleDateString('es-EC', { day: '2-digit', month: 'short' })
  }

  const customAmt = parseFloat(customAmount)
  const busy = recharging || waitingPayment
  // balance = saldo de energía en kWh (BD). Al terminar la carga se descuentan los kWh medidos;
  // mientras carga se estima en vivo la energía usada a potencia nominal. Minutos = estimado.
  const liveKwh = activeSession ? (sessionElapsed / 3600) * CHARGER_POWER_KW : 0
  const availableKwh = Math.max(0, (balance ?? 0) - liveKwh)
  const minutesRemaining = balance !== null ? (availableKwh / CHARGER_POWER_KW) * 60 : 0

  async function redeemVoucher() {
    if (!voucherCode.trim() || redeeming) return
    if (looksLikeReceiptNumber(voucherCode)) {
      setVoucherHint(true)
      logReceiptEvent('receipt_number_in_voucher')
      return
    }
    setRedeeming(true)
    try {
      const token = await getToken()
      if (!token) { router.push('/mobile/login'); return }
      const res = await fetch('/api/vouchers/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ code: voucherCode }),
      })
      const d = await res.json()
      if (!res.ok) { setToast({ msg: d.error || 'Código inválido', type: 'error' }); return }
      setToast({ msg: `+${(Number(d.kwh ?? 0) || d.amount / pricePerKwh).toFixed(1)} kWh agregados a tu saldo 🎉`, type: 'success' })
      setVoucherCode('')
      loadData()
    } catch { setToast({ msg: 'Error de conexión', type: 'error' }) }
    finally { setRedeeming(false) }
  }

  return (
    <div className="min-h-screen pb-24" style={{ background: '#0f172a' }}>
      {toast && <MobileToast message={toast.msg} type={toast.type} onDone={() => setToast(null)} />}

      {pendingPayment && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-end sm:items-center justify-center p-4">
          <div className="bg-gray-900 w-full max-w-md rounded-2xl p-5 border border-gray-700">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-white font-bold">Paga ${pendingPayment.amount.toFixed(2)}</h2>
              <button onClick={closePaymentModal} className="text-gray-400 hover:text-white text-xl">✕</button>
            </div>
            {pendingPayment.qrCode && (
              <div className="bg-white rounded-xl p-3 flex justify-center mb-4">
                <img src={pendingPayment.qrCode} alt="QR de pago Deuna" className="w-56 h-56 object-contain" />
              </div>
            )}
            {pendingPayment.deeplink && (
              <a href={pendingPayment.deeplink} target="_blank" rel="noreferrer"
                className="block text-center bg-green-600 hover:bg-green-500 text-white font-semibold py-3 rounded-xl mb-3">
                Abrir en Deuna
              </a>
            )}
            {pendingPayment.numericCode && (
              <p className="text-center text-gray-300 text-sm mb-3">
                Código: <span className="font-mono text-white text-lg">{pendingPayment.numericCode}</span>
              </p>
            )}
            <div className="flex items-center justify-center gap-2 text-sm text-gray-400 mb-4">
              {waitingPayment && <div className="h-4 w-4 border-2 border-green-400 border-t-transparent rounded-full animate-spin" />}
              {waitingPayment ? 'Esperando confirmación de pago…' : 'Si ya pagaste, vuelve a consultar'}
            </div>
            <div className="flex gap-2">
              <button onClick={closePaymentModal} className="flex-1 py-3 rounded-xl border border-gray-700 text-gray-300">Cancelar</button>
              <button disabled={waitingPayment}
                onClick={async () => {
                  const token = await getToken()
                  if (!token || !pendingPayment) return
                  cancelledRef.current = false
                  pollPayment(pendingPayment.paymentId, token)
                }}
                className="flex-1 py-3 rounded-xl bg-green-600 text-white font-semibold disabled:opacity-40">
                {waitingPayment ? 'Consultando…' : 'Ya pagué'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Saldo: energía (kWh) como valor principal; minutos solo como estimado. Nunca dinero. */}
      <div className="relative overflow-hidden px-4 pt-10 pb-8">
        <div className="absolute inset-0 bg-gradient-to-br from-green-700/40 via-green-800/20 to-transparent" />
        <div className="relative text-center">
          <p className="text-green-400/80 text-sm font-medium uppercase tracking-widest mb-2">Energía disponible</p>
          {loading
            ? <div className="h-14 w-40 bg-gray-700/50 rounded-xl animate-pulse mx-auto" />
            : (
              <div>
                <p className="text-7xl font-bold text-white tracking-tight tabular-nums">
                  {availableKwh.toFixed(1)}
                  <span className="text-3xl text-green-400 ml-2 font-semibold">kWh</span>
                </p>
                <p className="text-gray-400 text-xs mt-2">≈ {Math.floor(minutesRemaining)} min de carga (estimado a {CHARGER_POWER_KW} kW; depende de tu vehículo)</p>
              </div>
            )
          }
          {!loading && balance !== null && (
            <div className="mt-4 inline-flex items-center gap-3 bg-gray-800/60 border border-gray-700/50 rounded-2xl px-5 py-3">
              <div className="text-center">
                <p className="text-xs text-gray-500 uppercase tracking-wide mb-0.5">Tiempo aprox.</p>
                <p className="text-blue-400 font-bold text-lg">
                  {minutesRemaining > 0 ? '≈' + Math.floor(minutesRemaining) + ' min' : '—'}
                </p>
                <p className="text-gray-600 text-xs">a {CHARGER_POWER_KW} kW</p>
              </div>
              <div className="w-px h-10 bg-gray-700" />
              <div className="text-center">
                <p className="text-xs text-gray-500 uppercase tracking-wide mb-0.5">Tarifa</p>
                <p className="text-purple-400 font-bold text-lg">${pricePerKwh.toFixed(2)}</p>
                <p className="text-gray-600 text-xs">por kWh</p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Active session banner */}
      {activeSession && (
        <div className="mx-4 mb-5 bg-green-900/30 border border-green-500/40 rounded-2xl p-4">
          <div className="flex items-center gap-3">
            <div className="relative flex-shrink-0">
              <div className="w-3 h-3 rounded-full bg-green-400 animate-pulse" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-green-300 font-semibold text-sm">⚡ Cargando ahora</p>
              <p className="text-gray-400 text-xs truncate">{activeSession.charger_name || 'Cargador activo'}</p>
            </div>
            <div className="text-right flex-shrink-0">
              <p className="text-white font-bold text-xl font-mono tabular-nums">{formatElapsed(sessionElapsed)}</p>
              <p className="text-gray-500 text-xs">transcurrido</p>
            </div>
          </div>
          <div className="mt-3 pt-3 border-t border-green-800/40">
            <div className="flex justify-between text-xs text-gray-400">
              <span>Energía usada (estimada):</span>
              <span className="text-orange-400 font-semibold">{liveKwh.toFixed(2)} kWh</span>
            </div>
            <div className="mt-1 flex justify-between text-xs text-gray-400">
              <span>Tiempo restante aprox.:</span>
              <span className="text-green-400 font-semibold">{minutesRemaining > 0 ? formatChargingTime(minutesRemaining) : '—'}</span>
            </div>
          </div>
        </div>
      )}

      {/* Payment method selector */}
      <div className="px-4 mb-5">
        <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3">Método de recarga</p>
        <div className="flex gap-2 bg-gray-800/50 p-1 rounded-xl border border-gray-700">
          <button onClick={() => { setPaymentMethod('deuna'); resetTransfer() }}
            className={`flex-1 py-2.5 rounded-lg text-sm font-semibold transition-all flex items-center justify-center gap-2 ${paymentMethod === 'deuna' ? 'bg-green-600 text-white shadow' : 'text-gray-400 hover:text-white'}`}>
            <span>💸</span> Deuna
            {!DEUNA_ENABLED_CLIENT && <span className="text-[10px] font-normal bg-yellow-500/20 text-yellow-300 px-1.5 py-0.5 rounded-full">Pronto</span>}
          </button>
          <button onClick={() => { setPaymentMethod('transfer'); resetTransfer() }}
            className={`flex-1 py-2.5 rounded-lg text-sm font-semibold transition-all flex items-center justify-center gap-2 ${paymentMethod === 'transfer' ? 'bg-blue-600 text-white shadow' : 'text-gray-400 hover:text-white'}`}>
            <span>🏦</span> Transferencia
          </button>
        </div>
      </div>

      {/* Deuna en pausa: aviso "pronto disponible" */}
      {paymentMethod === 'deuna' && !DEUNA_ENABLED_CLIENT && (
        <div className="px-4 mb-6">
          <div className="bg-gray-800/60 border border-yellow-600/40 rounded-2xl p-5 text-center">
            <div className="text-3xl mb-2">🚧</div>
            <p className="text-white font-semibold mb-1">Pagos con Deuna: muy pronto</p>
            <p className="text-gray-400 text-sm mb-4">{DEUNA_COMING_SOON_MSG}</p>
            <button onClick={() => { setPaymentMethod('transfer'); resetTransfer() }}
              className="px-5 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-semibold rounded-xl text-sm transition-all">
              🏦 Recargar por transferencia
            </button>
          </div>
        </div>
      )}

      {/* Deuna section */}
      {paymentMethod === 'deuna' && DEUNA_ENABLED_CLIENT && (
        <div className="px-4 mb-6">
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3">Recargar saldo</p>
          <div className="grid grid-cols-4 gap-2 mb-3">
            {QUICK_AMOUNTS.map(amt => {
              const mins = (amt / pricePerKwh / CHARGER_POWER_KW) * 60
              return (
                <button key={amt} onClick={() => handleRecharge(amt)} disabled={busy}
                  className="bg-gray-800 hover:bg-gray-700 active:scale-95 disabled:opacity-40 text-white font-bold py-3 rounded-xl text-sm transition-all border border-gray-700 hover:border-green-600 flex flex-col items-center gap-0.5">
                  <span>${amt}</span>
                  <span className="text-gray-400 text-xs font-normal">{(amt / pricePerKwh).toFixed(1)} kWh</span>
                  <span className="text-gray-600 text-[10px] font-normal">{formatChargingTime(mins)}</span>
                </button>
              )
            })}
          </div>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 font-medium text-sm">$</span>
              <input
                type="number" min="1" max="500" step="0.01"
                placeholder="Otro monto"
                value={customAmount}
                onChange={e => setCustomAmount(e.target.value)}
                className="w-full pl-7 pr-3 py-3 bg-gray-800 border border-gray-700 rounded-xl text-white placeholder-gray-600 focus:outline-none focus:border-green-500 text-sm transition-all"
                inputMode="decimal"
              />
            </div>
            <button
              onClick={() => handleRecharge(customAmt)}
              disabled={busy || !customAmount || customAmt < 1}
              className="px-5 py-3 bg-green-600 hover:bg-green-500 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed text-white font-semibold rounded-xl text-sm transition-all whitespace-nowrap">
              {recharging ? '...' : 'Recargar'}
            </button>
          </div>
          {customAmount && customAmt >= 1 && (
            <p className="text-gray-500 text-xs mt-2 text-center">
              Con ${customAmt.toFixed(2)} obtienes {(customAmt / pricePerKwh).toFixed(1)} kWh ({formatChargingTime((customAmt / pricePerKwh / CHARGER_POWER_KW) * 60)} de carga estimada)
            </p>
          )}
        </div>
      )}

      {/* Transfer section */}
      {paymentMethod === 'transfer' && (
        <div className="px-4 mb-5">
          {transferStep === 'bank-info' && (
            <div>
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3">Datos para la transferencia</p>
              <div className="bg-gray-800/50 rounded-2xl border border-gray-700 overflow-hidden mb-4">
                <div className="bg-blue-600/20 border-b border-gray-700 px-4 py-3 flex items-center gap-2">
                  <span className="text-blue-400 text-lg">🏦</span>
                  <span className="text-white font-semibold text-sm">{BANK_INFO.bank}</span>
                  <span className="ml-auto text-xs text-gray-400 bg-gray-700 px-2 py-0.5 rounded-full">{BANK_INFO.type}</span>
                </div>
                <div className="divide-y divide-gray-700/50">
                  {[
                    { label: 'Titular', value: BANK_INFO.name },
                    { label: 'Nº de cuenta', value: BANK_INFO.account },
                    { label: 'Cédula', value: BANK_INFO.id },
                    { label: 'Email', value: BANK_INFO.email },
                  ].map(({ label, value }) => (
                    <div key={label} className="flex items-center justify-between px-4 py-3">
                      <span className="text-gray-500 text-xs w-24">{label}</span>
                      <div className="flex items-center gap-2 flex-1 justify-end">
                        <span className="text-white text-sm font-mono">{value}</span>
                        <button onClick={() => copyToClipboard(value, label)}
                          className="text-gray-500 hover:text-blue-400 active:scale-90 transition-all p-1 rounded">
                          {copiedField === label
                            ? <span className="text-green-400 text-xs">Copiado</span>
                            : <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                              </svg>
                          }
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <p className="text-gray-500 text-xs text-center mb-4">
                1. Transfiere a esta cuenta. 2. Sube aquí tu comprobante y acreditamos tu energía.
              </p>
              <ReceiptPicker onFile={handleFileSelect}
                className="w-full py-4 bg-blue-600 hover:bg-blue-500 active:scale-[0.98] text-white font-bold rounded-xl transition-all text-base">
                📎 Subir comprobante
              </ReceiptPicker>
              <p className="text-gray-500 text-xs text-center mt-2">Captura de pantalla, foto o PDF de tu transferencia</p>
            </div>
          )}

          {transferStep === 'form' && (
            <div>
              <button onClick={() => resetTransfer()} className="flex items-center gap-1.5 text-gray-400 hover:text-white mb-4 text-sm">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                </svg>
                Ver datos bancarios
              </button>
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-4">Subir comprobante</p>

              {!transferFile && !ocrLoading && (
                <ReceiptPicker onFile={handleFileSelect}
                  className="w-full border-2 border-dashed border-gray-600 bg-gray-800/50 hover:border-blue-500/50 rounded-xl transition-all py-8 text-center px-4">
                  <span className="block text-white text-sm font-medium mb-1">📎 Toca para elegir tu comprobante</span>
                  <span className="block text-gray-500 text-xs">JPG, PNG o PDF</span>
                </ReceiptPicker>
              )}

              {ocrLoading && (
                <div className="text-center py-10">
                  <div className="relative mx-auto w-14 h-14 mb-4">
                    <div className="absolute inset-0 rounded-full border-2 border-blue-500/20" />
                    <div className="absolute inset-0 rounded-full border-2 border-blue-500 border-t-transparent animate-spin" />
                    <div className="absolute inset-0 flex items-center justify-center text-xl">🏦</div>
                  </div>
                  <p className="text-white font-medium text-sm">Analizando comprobante...</p>
                  <p className="text-gray-500 text-xs mt-1">La IA está leyendo los datos</p>
                </div>
              )}

              {/* Falló la lectura automática: el comprobante no se pierde, va a revisión manual */}
              {!ocrResult && ocrError && transferFile && !ocrLoading && (
                <div>
                  <div className="bg-yellow-900/20 border border-yellow-500/30 rounded-xl px-4 py-3 mb-4">
                    <p className="text-yellow-200 text-sm font-semibold">{ocrError}</p>
                    <p className="text-yellow-200/80 text-xs mt-1">Escribe el monto y envíalo igual: lo revisaremos nosotros.</p>
                  </div>
                  <p className="text-gray-400 text-xs mb-3 truncate">📎 {transferFile.name}</p>
                  <label className="block mb-3">
                    <span className="block text-gray-400 text-xs mb-1">Monto transferido (USD)</span>
                    <input type="text" inputMode="decimal" placeholder="10.00" value={manualAmount}
                      onChange={e => setManualAmount(e.target.value)}
                      className="w-full px-4 py-3 bg-gray-800 border border-gray-700 rounded-xl text-white placeholder-gray-600 focus:outline-none focus:border-blue-500 text-base" />
                  </label>
                  <label className="block mb-4">
                    <span className="block text-gray-400 text-xs mb-1">N.º de comprobante (opcional)</span>
                    <input type="text" value={manualReference} onChange={e => setManualReference(e.target.value)}
                      className="w-full px-4 py-3 bg-gray-800 border border-gray-700 rounded-xl text-white focus:outline-none focus:border-blue-500 text-base" />
                  </label>
                  <button onClick={handleTransferSubmit} disabled={transferLoading || !parseManualAmount(manualAmount)}
                    className="w-full py-3.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white font-semibold rounded-xl transition-all text-sm mb-2">
                    {transferLoading ? 'Enviando...' : 'Enviar para revisión'}
                  </button>
                  <div className="flex gap-2">
                    <button onClick={() => handleFileSelect(transferFile)} disabled={transferLoading}
                      className="flex-1 py-2.5 text-gray-400 hover:text-gray-200 text-sm">Reintentar lectura</button>
                    <button onClick={() => { setTransferFile(null); setOcrError(null) }} disabled={transferLoading}
                      className="flex-1 py-2.5 text-gray-400 hover:text-gray-200 text-sm">Cambiar imagen</button>
                  </div>
                </div>
              )}

              {ocrResult && transferFile && !ocrLoading && (
                <div>
                  <div className="bg-blue-900/20 border border-blue-500/30 rounded-2xl p-4 mb-4">
                    <div className="flex items-center gap-2 mb-3">
                      <span className="text-blue-400 text-lg">✅</span>
                      <p className="text-white font-semibold text-sm">Comprobante detectado</p>
                    </div>
                    <div className="space-y-2">
                      {ocrResult.amount != null && (
                        <div className="flex justify-between items-center">
                          <span className="text-gray-400 text-xs">Monto</span>
                          <span className="text-white font-bold text-base">${ocrResult.amount.toFixed(2)}</span>
                        </div>
                      )}
                      {ocrResult.reference_number && (
                        <div className="flex justify-between items-center">
                          <span className="text-gray-400 text-xs">Referencia</span>
                          <span className="text-gray-200 text-xs font-mono">{ocrResult.reference_number}</span>
                        </div>
                      )}
                      {ocrResult.sender_name && (
                        <div className="flex justify-between items-center">
                          <span className="text-gray-400 text-xs">Titular</span>
                          <span className="text-gray-200 text-xs">{ocrResult.sender_name}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {uploadProgress > 0 && uploadProgress < 100 && (
                    <div className="mb-4">
                      <div className="flex justify-between text-xs text-gray-400 mb-1">
                        <span>Subiendo imagen...</span>
                        <span>{uploadProgress}%</span>
                      </div>
                      <div className="h-1.5 bg-gray-700 rounded-full overflow-hidden">
                        <div className="h-full bg-blue-500 rounded-full transition-all" style={{ width: `${uploadProgress}%` }} />
                      </div>
                    </div>
                  )}

                  <p className="text-gray-600 text-xs text-center mb-3">
                    La imagen será verificada por IA. El saldo se acreditará en segundos si es válida.
                  </p>

                  <button onClick={handleTransferSubmit} disabled={transferLoading}
                    className="w-full py-3.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 active:scale-[0.98] text-white font-semibold rounded-xl transition-all text-sm flex items-center justify-center gap-2 mb-2">
                    {transferLoading && <div className="h-4 w-4 border-2 border-white border-t-transparent rounded-full animate-spin" />}
                    {transferLoading ? 'Verificando con IA...' : 'Enviar comprobante'}
                  </button>

                  <button onClick={() => { setTransferFile(null); setOcrResult(null); setOcrError(null) }}
                    className="w-full py-2.5 text-gray-500 hover:text-gray-300 text-sm transition-all">
                    Cambiar imagen
                  </button>
                </div>
              )}
            </div>
          )}

          {transferStep === 'success' && (
            <div className="text-center py-8">
              <div className="text-5xl mb-4">{transferApproved ? '✅' : '⏳'}</div>
              <p className="text-white font-bold text-lg mb-2">{transferApproved ? '¡Recarga acreditada!' : 'Comprobante en revisión'}</p>
              <p className="text-gray-400 text-sm mb-6">
                {transferApproved
                  ? 'Tu transferencia fue verificada y la energía ya está en tu saldo.'
                  : 'Lo revisaremos manualmente y te avisaremos cuando se acredite. Tu saldo no cambia hasta entonces.'}
              </p>
              <button onClick={() => { resetTransfer(); loadData() }}
                className="px-6 py-3 bg-gray-700 hover:bg-gray-600 text-white rounded-xl font-medium text-sm">
                Ver mi saldo
              </button>
            </div>
          )}
        </div>
      )}

      {/* Código promocional: plegado para que no se confunda con el número de comprobante */}
      <div className="px-4 mb-6">
        <button onClick={() => setVoucherOpen(o => !o)} aria-expanded={voucherOpen}
          className="w-full flex items-center justify-between py-2 text-gray-400 hover:text-gray-200 text-sm">
          <span>🎁 ¿Tienes un código promocional?</span>
          <span className="text-xs">{voucherOpen ? '▲' : '▼'}</span>
        </button>
        {voucherOpen && (
          <div className="mt-2">
            <div className="flex gap-2">
              <input type="text" placeholder="Ej: BIENVENIDA"
                value={voucherCode}
                onChange={e => { setVoucherCode(e.target.value.toUpperCase()); setVoucherHint(false) }}
                onKeyDown={e => e.key === 'Enter' && redeemVoucher()}
                className="flex-1 min-w-0 px-4 py-3 bg-gray-800 border border-gray-700 rounded-xl text-white placeholder-gray-600 focus:outline-none focus:border-purple-500 text-sm font-mono tracking-widest transition-all uppercase"
              />
              <button onClick={redeemVoucher} disabled={redeeming || !voucherCode.trim()}
                className="px-5 py-3 bg-purple-700 hover:bg-purple-600 active:scale-95 disabled:opacity-40 text-white font-semibold rounded-xl text-sm transition-all whitespace-nowrap">
                {redeeming ? '...' : 'Canjear'}
              </button>
            </div>
            {voucherHint && (
              <div className="mt-3 bg-yellow-900/20 border border-yellow-500/30 rounded-xl px-4 py-3" role="alert">
                <p className="text-yellow-200 text-sm mb-3">Ese parece el número de una transferencia. Para acreditarla, sube la captura del comprobante.</p>
                <ReceiptPicker onFile={f => { setPaymentMethod('transfer'); setVoucherOpen(false); setVoucherHint(false); setVoucherCode(''); handleFileSelect(f); window.scrollTo({ top: 0, behavior: 'smooth' }) }}
                  className="w-full py-3 bg-blue-600 hover:bg-blue-500 text-white font-semibold rounded-xl text-sm">
                  📎 Subir comprobante
                </ReceiptPicker>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Transferencias en revisión / rechazadas */}
      {myTransfers.length > 0 && (
        <div className="px-4 mb-4">
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3">Transferencias enviadas</p>
          <div className="bg-gray-900 rounded-2xl overflow-hidden divide-y divide-gray-800">
            {myTransfers.map(t => (
              <div key={t.id} className="flex items-center gap-3 px-4 py-3">
                <span className="text-xl w-8 text-center flex-shrink-0">🏦</span>
                <div className="flex-1 min-w-0">
                  <p className="text-white text-sm">Recarga por transferencia</p>
                  <p className="text-gray-500 text-xs">{formatDate(t.created_at)}</p>
                </div>
                <span className={`text-xs font-semibold px-2 py-1 rounded-full ${t.status === 'pending' ? 'bg-yellow-500/15 text-yellow-400' : 'bg-red-500/15 text-red-400'}`}>
                  {t.status === 'pending' ? 'En revisión' : 'No aprobada'}
                </span>
              </div>
            ))}
          </div>
          {myTransfers.some(t => t.status === 'pending') && (
            <p className="text-gray-600 text-xs mt-2">La revisamos manualmente y te avisaremos cuando se acredite.</p>
          )}
        </div>
      )}

      {/* History */}
      <div className="px-4">
        <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3">Movimientos recientes</p>
        {loading
          ? <div className="space-y-2">{[1,2,3].map(i => <div key={i} className="h-14 bg-gray-800/50 rounded-xl animate-pulse" />)}</div>
          : transactions.length === 0
          ? (
            <div className="bg-gray-900 rounded-xl p-8 text-center">
              <p className="text-3xl mb-2">💸</p>
              <p className="text-gray-500 text-sm">Sin movimientos aún</p>
            </div>
          )
          : (
            <div className="bg-gray-900 rounded-2xl overflow-hidden divide-y divide-gray-800">
              {transactions.slice(0, 20).map((t: Transaction) => (
                <div key={t.id} className="flex items-center gap-3 px-4 py-3">
                  <span className="text-xl w-8 text-center flex-shrink-0">{txIcon(t.type, t.amount)}</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-white text-sm truncate">{txLabel(t)}</p>
                    <p className="text-gray-500 text-xs">{formatDate(t.created_at)}</p>
                  </div>
                  <div className="text-right flex-shrink-0">
                    {t.kwh_amount != null ? (
                      <>
                        <p className={`font-bold text-sm ${t.kwh_amount >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                          {t.kwh_amount > 0 ? '+' : ''}{Number(t.kwh_amount).toFixed(2)} kWh
                        </p>
                        <p className="text-gray-600 text-xs">{Number(t.kwh_after ?? 0).toFixed(1)} kWh</p>
                      </>
                    ) : (
                      <p className={`font-bold text-sm ${t.amount > 0 ? 'text-green-400' : 'text-red-400'}`}>
                        {t.amount > 0 ? 'Recarga' : 'Carga'}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )
        }
      </div>
    </div>
  )
}

export default function WalletPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center" style={{ background: '#0f172a' }}><div className="animate-spin rounded-full h-10 w-10 border-2 border-green-400 border-t-transparent" /></div>}>
      <WalletContent />
    </Suspense>
  )
}
