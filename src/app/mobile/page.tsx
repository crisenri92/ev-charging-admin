'use client'
import { useEffect, useState, Suspense, lazy, useCallback } from 'react'
import { kwhToEstimatedMinutes } from '@/lib/billing'
import { supabase } from '@/lib/supabase'
import { useRouter, useSearchParams } from 'next/navigation'
import { MobileToast } from '@/components/MobileToast'

const ChargerMap = lazy(() => import('@/components/ChargerMap'))
const PWAInstallBanner = lazy(() => import('@/components/PWAInstallBanner'))

interface Charger {
  id: string
  name: string | null
  status: string | null
  is_test?: boolean | null
  price_per_kwh: number | null
  latitude: number | null
  longitude: number | null
  address: string | null
}
interface Receipt { chargerName: string; balance: number; sessionId: string; startedAt: string }
interface ChargeSummary { chargerName: string; energyKwh: number; durationSeconds: number; kwhBalance: number | null; estimated: boolean; powerLoss?: boolean }
interface Reservation { id: string; charger_id: string; charger_name: string; expires_at: string; duration_minutes: number }
interface ActiveSession { id?: string; charger_id: string; charger_name: string; started_at: string; charging_started_at?: string | null; expires_at?: string | null; limit_at?: string | null; charge_completed_at?: string | null }

// OCPP "Preparing" sin transacción = cable conectado esperando autorización: es el flujo
// normal (enchufar y luego iniciar desde la app). Se puede iniciar igual que "Available".
// Si en realidad otro usuario ya tiene una sesión abierta en ese cargador, /api/charging/start
// lo rechaza por el índice único (charger_busy).
const STARTABLE = new Set(['available', 'preparing'])
const isStartable = (status?: string | null) => STARTABLE.has((status || '').toLowerCase())

const STATUS_COLOR: Record<string, string> = {
  available: 'bg-green-500', preparing: 'bg-green-500', charging: 'bg-yellow-500', suspendedev: 'bg-yellow-500', suspendedevse: 'bg-yellow-500', finishing: 'bg-yellow-500', offline: 'bg-red-500', unavailable: 'bg-gray-600', faulted: 'bg-red-500', unknown: 'bg-gray-500',
}
const STATUS_LABEL: Record<string, string> = {
  available: 'Disponible', preparing: 'Cable conectado', charging: 'En uso', suspendedev: 'En uso', suspendedevse: 'En uso', finishing: 'Finalizando', offline: 'Sin conexión', unavailable: 'No disponible', faulted: 'Con falla', unknown: 'Conectando…',
}
const ERROR_MAP: Record<string, string> = {
  insufficient_balance: 'Saldo insuficiente. Recarga energía.',
  'No autenticado': 'Sesión expirada. Vuelve a iniciar sesión.',
  'Charger not found': 'Cargador no encontrado.',
  charger_busy: 'Este cargador ya está en uso por otra persona.',
  charger_rejected: 'El cargador rechazó el inicio. Verifica el cable e inténtalo de nuevo.',
  charger_not_connected: 'El cargador no está conectado. Inténtalo en unos minutos.',
  active_session_exists: 'Ya tienes una carga activa.',
}

function useCountdown(expiresAt: string | null | undefined) {
  const [secs, setSecs] = useState(0)
  useEffect(() => {
    if (!expiresAt) return
    const tick = () => setSecs(Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000)))
    tick()
    const iv = setInterval(tick, 1000)
    return () => clearInterval(iv)
  }, [expiresAt])
  return secs
}

function CountdownBadge({ expiresAt }: { expiresAt: string }) {
  const secs = useCountdown(expiresAt)
  const m = Math.floor(secs / 60)
  const s = secs % 60
  return (
    <span className={`text-xs font-mono px-2 py-0.5 rounded-lg ${secs < 60 ? 'bg-red-900/40 text-red-400' : 'bg-blue-900/40 text-blue-400'}`}>
      {m}:{String(s).padStart(2, '0')}
    </span>
  )
}

function ReserveModal({ charger, onConfirm, onCancel, loading }: {
  charger: Charger; onConfirm: (mins: number) => void; onCancel: () => void; loading: boolean
}) {
  const [duration, setDuration] = useState(30)
  return (
    <div className="fixed inset-0 bg-black/80 flex items-end justify-center z-50 p-4 pb-8">
      <div className="bg-gray-900 rounded-3xl p-6 w-full max-w-sm text-center border border-gray-800">
        <div className="text-3xl mb-3">🕐</div>
        <h2 className="text-xl font-bold text-white mb-1">Reservar cargador</h2>
        <p className="text-gray-400 text-sm mb-5">{charger.name || charger.id}</p>
        <p className="text-gray-500 text-xs mb-3">¿Cuánto tiempo necesitas?</p>
        <div className="flex gap-2 mb-5">
          {[15, 30, 60].map(m => (
            <button key={m} onClick={() => setDuration(m)}
              className={`flex-1 py-3 rounded-2xl text-sm font-semibold transition-all ${duration === m ? 'bg-blue-600 text-white' : 'bg-gray-800 text-gray-400 hover:bg-gray-700'}`}>
              {m} min
            </button>
          ))}
        </div>
        <p className="text-gray-600 text-xs mb-5">El cargador quedará reservado hasta las {new Date(Date.now() + duration * 60000).toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit' })}</p>
        <div className="flex gap-3">
          <button onClick={onCancel} className="flex-1 py-3 bg-gray-800 hover:bg-gray-700 text-white rounded-2xl text-sm font-medium transition-colors">Cancelar</button>
          <button onClick={() => onConfirm(duration)} disabled={loading}
            className="flex-1 py-3 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-semibold rounded-2xl text-sm transition-all active:scale-[0.98]">
            {loading ? <span className="flex items-center justify-center gap-1"><svg className="animate-spin h-4 w-4" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/></svg></span> : 'Reservar'}
          </button>
        </div>
      </div>
    </div>
  )
}

function StartChargeModal({ charger, onConfirm, onCancel, loading }: {
  charger: Charger; onConfirm: (mins: number | null) => void; onCancel: () => void; loading: boolean
}) {
  const [duration, setDuration] = useState<number | null>(null)
  // null = sin límite de tiempo: el servidor corta igual cuando se agota el saldo en kWh
  const OPTIONS: { label: string; value: number | null }[] = [
    { label: 'Hasta completar la carga', value: null },
    { label: '30 min', value: 30 },
    { label: '1 hora', value: 60 },
    { label: '2 horas', value: 120 },
  ]
  return (
    <div className="fixed inset-0 bg-black/80 flex items-end justify-center z-50 p-4 pb-8">
      <div className="bg-gray-900 rounded-3xl p-6 w-full max-w-sm text-center border border-gray-800">
        <div className="text-3xl mb-3">⚡</div>
        <h2 className="text-xl font-bold text-white mb-1">Iniciar carga</h2>
        <p className="text-gray-400 text-sm mb-5">{charger.name || charger.id}</p>
        <p className="text-gray-500 text-xs mb-3">¿Por cuánto tiempo?</p>
        <div className="grid grid-cols-3 gap-2 mb-5">
          {OPTIONS.map(opt => (
            <button key={String(opt.value)} onClick={() => setDuration(opt.value)}
              className={`${opt.value === null ? 'col-span-3 ' : ''}py-3 rounded-2xl text-sm font-semibold transition-all ${duration === opt.value ? 'bg-green-600 text-white' : 'bg-gray-800 text-gray-400 hover:bg-gray-700'}`}>
              {opt.label}
            </button>
          ))}
        </div>
        {duration !== null ? (
          <p className="text-gray-600 text-xs mb-5">
            Se detendrá automáticamente a las {new Date(Date.now() + duration * 60000).toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit' })}
          </p>
        ) : (
          <p className="text-gray-600 text-xs mb-5">La carga sigue hasta que tu auto se llene, la detengas o se agote tu saldo</p>
        )}
        <div className="flex gap-3">
          <button onClick={onCancel} className="flex-1 py-3 bg-gray-800 hover:bg-gray-700 text-white rounded-2xl text-sm font-medium transition-colors">Cancelar</button>
          <button onClick={() => onConfirm(duration)} disabled={loading}
            className="flex-1 py-3 bg-green-600 hover:bg-green-500 disabled:opacity-50 text-white font-semibold rounded-2xl text-sm transition-all active:scale-[0.98]">
            {loading ? <span className="flex items-center justify-center gap-1"><svg className="animate-spin h-4 w-4" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/></svg></span> : 'Iniciar carga'}
          </button>
        </div>
      </div>
    </div>
  )
}

function ReceiptModal({ receipt, onClose }: { receipt: Receipt; onClose: () => void }) {
  return (
    <div className="fixed inset-0 bg-black/80 flex items-end justify-center z-50 p-4 pb-8">
      <div className="bg-gray-900 rounded-3xl p-6 w-full max-w-sm text-center border border-gray-800">
        <div className="w-16 h-16 rounded-full bg-green-900/60 border-2 border-green-500 flex items-center justify-center text-3xl mx-auto mb-4">⚡</div>
        <h2 className="text-xl font-bold text-white mb-1">¡Carga iniciada!</h2>
        <p className="text-gray-400 text-sm mb-5">Tu sesión está activa</p>
        <div className="bg-gray-800 rounded-2xl p-4 text-left space-y-3 mb-5">
          <div className="flex justify-between"><span className="text-gray-400 text-sm">Cargador</span><span className="text-white text-sm font-semibold">{receipt.chargerName}</span></div>
          <div className="flex justify-between"><span className="text-gray-400 text-sm">Inicio</span><span className="text-white text-sm">{new Date(receipt.startedAt).toLocaleTimeString('es-EC')}</span></div>
          <div className="flex justify-between pt-2 border-t border-gray-700"><span className="text-gray-400 text-sm">Saldo disponible</span><span className="text-green-400 text-lg font-bold">{receipt.balance.toFixed(1)} kWh (≈{kwhToEstimatedMinutes(receipt.balance)} min)</span></div>
        </div>
        <button onClick={onClose} className="w-full py-3.5 bg-green-600 hover:bg-green-500 active:scale-[0.98] text-white font-semibold rounded-2xl transition-all">Entendido</button>
      </div>
    </div>
  )
}

function fmtDuration(sec: number) {
  const h = Math.floor(sec / 3600)
  const m = Math.round((sec % 3600) / 60)
  return h > 0 ? `${h} h ${m} min` : `${m} min`
}

function SummaryModal({ summary, onClose }: { summary: ChargeSummary; onClose: () => void }) {
  // Sin energía medida no hubo cobro (se descuenta energy_kwh): no es una "carga finalizada".
  const cancelled = summary.energyKwh <= 0
  return (
    <div className="fixed inset-0 bg-black/80 flex items-end justify-center z-50 p-4 pb-8">
      <div className="bg-gray-900 rounded-3xl p-6 w-full max-w-sm text-center border border-gray-800">
        {summary.powerLoss ? (
          <div className="w-16 h-16 rounded-full bg-yellow-900/60 border-2 border-yellow-500 flex items-center justify-center text-3xl mx-auto mb-4">⚡</div>
        ) : cancelled ? (
          <div className="w-16 h-16 rounded-full bg-gray-800 border-2 border-gray-600 flex items-center justify-center text-3xl mx-auto mb-4">⏹️</div>
        ) : (
          <div className="w-16 h-16 rounded-full bg-green-900/60 border-2 border-green-500 flex items-center justify-center text-3xl mx-auto mb-4">✅</div>
        )}
        <h2 className="text-xl font-bold text-white mb-1">{summary.powerLoss ? 'Carga interrumpida' : cancelled ? 'Sesión cancelada' : 'Carga finalizada'}</h2>
        <p className="text-gray-400 text-sm mb-1">{summary.chargerName}</p>
        {summary.powerLoss
          ? <p className="text-yellow-300 text-sm mb-4 mt-3 text-left bg-yellow-900/30 border border-yellow-700/50 rounded-xl p-3">Se cortó la energía en el cargador. Si tu auto sigue enchufado, la carga se reanudará sola cuando vuelva la luz (hasta 15 min). Solo se cobró la energía entregada.</p>
          : cancelled
            ? <p className="text-gray-300 text-sm mb-5">El vehículo no recibió energía. No se descontó saldo.</p>
            : <div className="mb-4" />}
        <div className="bg-gray-800 rounded-2xl p-4 text-left space-y-3 mb-5">
          <div className="flex justify-between"><span className="text-gray-400 text-sm">Energía cargada</span><span className="text-white text-sm font-semibold">{summary.energyKwh.toFixed(2)} kWh{summary.estimated ? ' (estimado)' : ''}</span></div>
          <div className="flex justify-between"><span className="text-gray-400 text-sm">Duración</span><span className="text-white text-sm">{fmtDuration(summary.durationSeconds)}</span></div>
          {summary.kwhBalance != null && (
            <div className="flex justify-between pt-2 border-t border-gray-700"><span className="text-gray-400 text-sm">Saldo restante</span><span className="text-green-400 text-lg font-bold">{summary.kwhBalance.toFixed(1)} kWh <span className="text-xs text-gray-400 font-normal">(≈{kwhToEstimatedMinutes(summary.kwhBalance)} min)</span></span></div>
          )}
        </div>
        <button onClick={onClose} className="w-full py-3.5 bg-green-600 hover:bg-green-500 active:scale-[0.98] text-white font-semibold rounded-2xl transition-all">Entendido</button>
      </div>
    </div>
  )
}

function QrConfirmModal({ chargerId, charger, onConfirm, onCancel, loading }: {
  chargerId: string; charger: Charger | undefined; onConfirm: () => void; onCancel: () => void; loading: boolean
}) {
  const st = (charger?.status || '').toLowerCase()
  const available = isStartable(st)
  return (
    <div className="fixed inset-0 bg-black/80 flex items-end justify-center z-50 p-4 pb-8">
      <div className="bg-gray-900 rounded-3xl p-6 w-full max-w-sm text-center border border-gray-800">
        <div className="text-4xl mb-3">📷</div>
        <h2 className="text-xl font-bold text-white mb-1">Cargador detectado</h2>
        <p className="text-gray-400 text-sm mb-4">Escaneaste el código QR de:</p>
        <div className="bg-gray-800 rounded-xl p-3 mb-4">
          <p className="text-white font-semibold">{charger?.name || chargerId}</p>
          <div className="flex items-center justify-center gap-1.5 mt-1">
            <span className={`w-2 h-2 rounded-full ${STATUS_COLOR[st] || 'bg-gray-500'}`} />
            <span className="text-gray-400 text-xs">{STATUS_LABEL[st] || charger?.status}</span>
          </div>
        </div>
        {!available && <p className="text-yellow-400 text-sm mb-4 bg-yellow-900/20 rounded-xl px-3 py-2">Este cargador no está disponible</p>}
        <div className="flex gap-3">
          <button onClick={onCancel} className="flex-1 py-3 bg-gray-800 text-white rounded-2xl text-sm font-medium">Cancelar</button>
          <button onClick={onConfirm} disabled={loading}
            className="flex-1 py-3 bg-green-600 hover:bg-green-500 disabled:opacity-50 text-white font-semibold rounded-2xl text-sm transition-all">
            {loading ? <svg className="animate-spin h-4 w-4 mx-auto" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/></svg> : 'Siguiente'}
          </button>
        </div>
      </div>
    </div>
  )
}

function ChargerCard({ charger, onStart, onReserve, onCancelReservation, loading, dynamicPrice, myReservation, hasOtherReservation }: {
  charger: Charger; onStart: () => void; onReserve: () => void; onCancelReservation: () => void
  loading: boolean; dynamicPrice?: { price: number; ruleName: string } | null
  myReservation?: Reservation | null; hasOtherReservation?: boolean
}) {
  const st = (charger.status || '').toLowerCase()
  const available = isStartable(st)
  const isReservedByMe = !!myReservation
  const isReservedByOther = !isReservedByMe && !!hasOtherReservation

  return (
    <div className={`bg-gray-900 rounded-2xl p-4 border transition-all ${isReservedByMe ? 'border-blue-700/60' : available ? 'border-green-800/40' : 'border-gray-800'}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-lg flex-shrink-0 ${isReservedByMe ? 'bg-blue-900/40' : available ? 'bg-green-900/40' : 'bg-gray-800'}`}>
            {isReservedByMe ? '🔖' : '⚡'}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <p className="text-white font-semibold text-sm">{charger.name || charger.id}</p>
              {isReservedByMe && myReservation && <CountdownBadge expiresAt={myReservation.expires_at} />}
              {isReservedByOther && <span className="text-xs bg-yellow-900/30 text-yellow-500 px-2 py-0.5 rounded-lg">Reservado</span>}
            </div>
            <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
              <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${STATUS_COLOR[st] || 'bg-gray-500'}`} />
              <span className="text-xs text-gray-400">{STATUS_LABEL[st] || charger.status}</span>
              {dynamicPrice && !isReservedByOther && <span className="text-xs text-green-700">· ${dynamicPrice.price.toFixed(2)}/kWh</span>}
            </div>
            {charger.address && <p className="text-xs text-gray-600 mt-0.5 truncate max-w-[180px]">{charger.address}</p>}
            {charger.latitude && charger.longitude && (
              <a href={`https://www.google.com/maps/dir/?api=1&destination=${charger.latitude},${charger.longitude}`} target="_blank" rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-blue-400 mt-0.5 hover:text-blue-300 active:opacity-70">
                <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" /></svg>
                Cómo llegar
              </a>
            )}
            {isReservedByMe && <p className="text-xs text-blue-400 mt-0.5">Tu reserva activa</p>}
          </div>
        </div>
        {available && !isReservedByOther && (
          <div className="flex flex-col gap-2 flex-shrink-0">
            <button onClick={onStart} disabled={loading}
              className="px-3 py-2 bg-green-600 hover:bg-green-500 active:scale-[0.96] disabled:opacity-50 text-white text-sm font-semibold rounded-xl transition-all">
              {loading ? <svg className="animate-spin h-4 w-4" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/></svg> : 'Cargar'}
            </button>
            {!isReservedByMe && st === 'available' && (
              <button onClick={onReserve}
                className="px-3 py-2 bg-blue-900/40 hover:bg-blue-900/60 text-blue-400 text-xs font-medium rounded-xl transition-all border border-blue-800/40">
                Reservar
              </button>
            )}
            {isReservedByMe && (
              <button onClick={onCancelReservation}
                className="px-3 py-1.5 bg-gray-800 hover:bg-gray-700 text-gray-400 text-xs rounded-xl transition-all">
                Cancelar
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}


function ActiveSessionBanner({ session, chargerStatus, onStop, stopping }: { session: ActiveSession; chargerStatus?: string | null; onStop: () => void; stopping: boolean }) {
  const timerStart = session.charging_started_at || session.started_at
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    const tick = () => setElapsed(Math.floor((Date.now() - new Date(timerStart).getTime()) / 1000))
    tick()
    const iv = setInterval(tick, 1000)
    return () => clearInterval(iv)
  }, [timerStart])

  // Sin duración elegida (limit_at vacío) expires_at es solo el corte de respaldo por saldo a potencia
  // máxima, que el CSMS va moviendo con cada lectura: mostrarlo como "restante" sería engañoso.
  const remaining = useCountdown(session.limit_at ? session.expires_at : null)

  const h = Math.floor(elapsed / 3600)
  const m = Math.floor((elapsed % 3600) / 60)
  const s = elapsed % 60

  const rh = Math.floor(remaining / 3600)
  const rm = Math.floor((remaining % 3600) / 60)
  const rs = remaining % 60

  // Hasta que el cargador confirme el inicio real (StartTransaction) la sesión está
  // esperando el cable: se muestra en ámbar para no decir "Cargando" sin energía.
  const waiting = !session.charging_started_at
  // El auto dejó de pedir energía (SuspendedEV). Solo se dice "completa" cuando el CSMS lo confirma
  // tras 10 min; antes puede ser una pausa del auto o una carga programada.
  const completed = !waiting && !!session.charge_completed_at
  const paused = !waiting && !completed && (chargerStatus || '').toLowerCase() === 'suspendedev'
  const amber = waiting || paused
  const title = waiting ? 'Esperando conexión' : completed ? 'Carga completa' : paused ? 'En pausa' : 'Cargando ahora'
  return (
    <div className={`mx-4 mb-3 rounded-2xl p-4 border ${amber ? 'bg-amber-900/20 border-amber-700/40' : 'bg-green-900/20 border-green-700/40'}`}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${amber ? 'bg-amber-900/40' : 'bg-green-900/40'}`}>
            <svg className={`w-5 h-5 ${completed ? '' : 'animate-pulse '}${amber ? 'text-amber-400' : 'text-green-400'}`} fill="currentColor" viewBox="0 0 24 24"><path fillRule="evenodd" d="M14.615 1.595a.75.75 0 01.359.852L12.982 9.75h7.268a.75.75 0 01.548 1.262l-10.5 11.25a.75.75 0 01-1.272-.71l1.992-7.302H3.268a.75.75 0 01-.548-1.262l10.5-11.25a.75.75 0 01.913-.143z" clipRule="evenodd" /></svg>
          </div>
          <div>
            <p className={`text-xs font-semibold uppercase tracking-wide ${amber ? 'text-amber-400' : 'text-green-400'}`}>{title}</p>
            <p className="text-white text-sm font-medium mt-0.5">{session.charger_name}</p>
          </div>
        </div>
        <div className="text-right">
          <p className="text-white font-mono text-xl font-bold">
            {h > 0 ? `${h}:` : ''}{String(m).padStart(2,'0')}:{String(s).padStart(2,'0')}
          </p>
          {session.limit_at && remaining > 0 && !completed ? (
            <p className={`text-xs font-mono ${remaining < 300 ? 'text-red-400' : 'text-gray-400'}`}>
              -{rh > 0 ? `${rh}:` : ''}{String(rm).padStart(2,'0')}:{String(rs).padStart(2,'0')} restante
            </p>
          ) : (
            <p className="text-gray-500 text-xs">{completed ? 'sin tomar energía' : session.limit_at ? 'activo' : 'hasta completar'}</p>
          )}
        </div>
      </div>
      {waiting && (
        <p className="text-amber-400/90 text-xs mt-3">Esperando que el cargador inicie… conecta el cable al vehículo.</p>
      )}
      {completed && (
        <p className="text-green-300 text-xs mt-3">Tu auto dejó de tomar energía. Finaliza y desconecta el cable para liberar el cargador.</p>
      )}
      {paused && (
        <p className="text-amber-400/90 text-xs mt-3">Tu auto no está tomando energía: puede estar lleno, en pausa o con carga programada. Si la retoma, la carga sigue sola.</p>
      )}
      <button onClick={onStop} disabled={stopping}
        className="mt-3 w-full py-2.5 bg-red-600/90 hover:bg-red-500 disabled:opacity-60 text-white text-sm font-semibold rounded-xl transition-all">
        {stopping ? 'Deteniendo…' : completed ? 'Finalizar carga' : 'Detener carga'}
      </button>
    </div>
  )
}

function MapToggle({ mapView, onToggle }: { mapView: boolean; onToggle: () => void }) {
  return (
    <div className="flex bg-gray-800 rounded-xl p-1 gap-1">
      <button onClick={() => mapView && onToggle()}
        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${!mapView ? 'bg-gray-700 text-white' : 'text-gray-500'}`}>
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 10h16M4 14h16M4 18h16" /></svg>
        Lista
      </button>
      <button onClick={() => !mapView && onToggle()}
        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${mapView ? 'bg-gray-700 text-white' : 'text-gray-500'}`}>
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7" /></svg>
        Mapa
      </button>
    </div>
  )
}

function MobileContent() {
  const router = useRouter()
  const params = useSearchParams()
  const [chargers, setChargers] = useState<Charger[]>([])
  const [loading, setLoading] = useState(true)
  const [loadingCharger, setLoadingCharger] = useState<string | null>(null)
  const [receipt, setReceipt] = useState<Receipt | null>(null)
  const [qrConfirm, setQrConfirm] = useState<string | null>(null)
  const [toast, setToast] = useState<{ msg: string; type: 'error'|'success'|'info' } | null>(null)
  const [balance, setBalance] = useState<number | null>(null)
  const [user, setUser] = useState<any>(null)
  const [mapView, setMapView] = useState(true)
  const [currentPricing, setCurrentPricing] = useState<{ price: number; ruleName: string } | null>(null)
  const [myReservations, setMyReservations] = useState<Reservation[]>([])
  const [chargerReservations, setChargerReservations] = useState<Record<string, boolean>>({})
  const [reserveModal, setReserveModal] = useState<Charger | null>(null)
  const [startChargeModal, setStartChargeModal] = useState<Charger | null>(null)
  const [reservingCharger, setReservingCharger] = useState<string | null>(null)
  const [activeSession, setActiveSession] = useState<ActiveSession | null>(null)
  const [stopping, setStopping] = useState(false)
  const [summary, setSummary] = useState<ChargeSummary | null>(null)
  // Sesión cortada por falta de energía: se busca la sesión reanudada durante 20 min
  const [watchResumeFrom, setWatchResumeFrom] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [showOnlyAvailable, setShowOnlyAvailable] = useState(false)

  const fetchReservations = useCallback(async (token: string) => {
    const r = await fetch('/api/reservations', { headers: { Authorization: `Bearer ${token}` } })
    const d = await r.json()
    setMyReservations(Array.isArray(d) ? d : [])
    // Build a map of charger_id -> has reservation (by others)
    // We'll fetch per-charger reservations separately for available chargers
  }, [])

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!session) { router.push('/mobile/login'); return }
      setUser(session.user)
      fetch('/api/wallet/balance', { headers: { Authorization: `Bearer ${session.access_token}` } })
        .then(r => r.json()).then(d => setBalance(Number(d.kwh_balance ?? 0))).catch(() => {})
      fetchReservations(session.access_token)
          supabase.from('charging_sessions').select('*').eq('user_id', session.user.id).eq('status', 'active').maybeSingle().then(({ data }) => {
            if (data) setActiveSession({
              id: data.id,
              charger_id: data.charger_id,
              charger_name: data.charger_name || data.charger_id,
              started_at: data.started_at || new Date().toISOString(),
              charging_started_at: data.charging_started_at,
              expires_at: data.expires_at,
              limit_at: data.limit_at,
              charge_completed_at: data.charge_completed_at,
            })
          })
    })
    fetchChargers()
    fetch('/api/pricing').then(r => r.json()).then(d => setCurrentPricing(d)).catch(() => {})
    const iv = setInterval(async () => {
      fetchChargers()
      const { data: { session } } = await supabase.auth.getSession()
      if (session) {
        fetchReservations(session.access_token)
        // Resincronizar la carga activa: la reanudada tras un corte de luz, una iniciada en otro
        // dispositivo o una que se perdió por un error de red siempre vuelven a aparecer con su botón Detener.
        const { data, error } = await supabase.from('charging_sessions')
          .select('*')
          .eq('user_id', session.user.id).eq('status', 'active')
          .order('started_at', { ascending: false }).limit(1).maybeSingle()
        if (!error && data) {
          setActiveSession(s => s && s.id === data.id ? s : {
            id: data.id,
            charger_id: data.charger_id,
            charger_name: data.charger_name || data.charger_id,
            started_at: data.started_at || new Date().toISOString(),
            charging_started_at: data.charging_started_at,
            expires_at: data.expires_at,
            limit_at: data.limit_at,
            charge_completed_at: data.charge_completed_at,
          })
          setSummary(null)
        }
      }
    }, 15000)
    const qrCharger = params.get('charger')
    if (qrCharger) setQrConfirm(qrCharger)
    return () => clearInterval(iv)
  }, [router, params, fetchReservations])

  async function fetchChargers() {
    let { data } = await supabase
      .from('chargers')
      // '*' en vez de lista de columnas: así no falla si la migración is_test aún no se aplicó.
      .select('*')
      .order('name')
    if (data) {
      // Los cargadores de prueba (chargers.is_test) no se muestran a los clientes.
      data = data.filter((c: Charger) => !c.is_test)
      setChargers(data)
      // Check reservations for available chargers
      const available = data.filter(c => (c.status || '').toLowerCase() === 'available')
      const reservedMap: Record<string, boolean> = {}
      await Promise.all(available.map(async c => {
        const r = await fetch(`/api/reservations?chargerId=${c.id}`)
        const d = await r.json()
        if (d) reservedMap[c.id] = true
      }))
      setChargerReservations(reservedMap)
    }
    setLoading(false)
  }

  // Mientras hay carga activa: refrescar estado cada 10 s. Cuando termina (usuario, saldo agotado
  // o el cargador la cierra) se muestra el resumen con los kWh reales y el saldo restante.
  const activeId = activeSession?.id
  const activeName = activeSession?.charger_name
  const showSummaryFor = useCallback(async (sessionId: string, chargerName: string) => {
    const { data: { session } } = await supabase.auth.getSession()
    const { data: row } = await supabase.from('charging_sessions')
      .select('status, energy_kwh, duration_seconds, stop_reason, ended_at').eq('id', sessionId).maybeSingle()
    let kwhBalance: number | null = null
    if (session) {
      try {
        const d = await fetch('/api/wallet/balance', { headers: { Authorization: `Bearer ${session.access_token}` } }).then(r => r.json())
        kwhBalance = Number(d.kwh_balance ?? 0)
        setBalance(kwhBalance)
      } catch {}
    }
    setActiveSession(null)
    if (row && row.status === 'completed') {
      setSummary({
        chargerName,
        energyKwh: Number(row.energy_kwh ?? 0),
        durationSeconds: Number(row.duration_seconds ?? 0),
        kwhBalance,
        estimated: String(row.stop_reason || '').includes('estimad'),
        powerLoss: /^(PowerLoss|Reboot)/.test(String(row.stop_reason || '')),
      })
      // Corte de luz: el servidor reanuda solo si el cable sigue puesto. Vigilar la sesión nueva.
      if (/^(PowerLoss|Reboot)/.test(String(row.stop_reason || ''))) setWatchResumeFrom(sessionId)
    }
    if (row && row.status === 'failed' && String(row.stop_reason || '').startsWith('NoStartTransaction')) {
      setToast({ msg: 'No se detectó tu vehículo en 5 minutos. La carga se canceló sin cobro; puedes iniciarla otra vez.', type: 'info' })
    }
    fetchChargers()
  }, [])

  useEffect(() => {
    if (!activeId) return
    const iv = setInterval(async () => {
      const { data, error } = await supabase.from('charging_sessions')
        .select('*').eq('id', activeId).maybeSingle()
      // Un error de red no significa que la carga terminó: no ocultar el botón Detener por eso
      if (error) return
      if (!data) { setActiveSession(null); return }
      if (data.status === 'active') {
        // charge_completed_at aparece cuando el auto se llena y se borra si vuelve a cargar
        const completedAt = data.charge_completed_at ?? null
        setActiveSession(s => {
          if (!s || s.id !== activeId) return s
          const startedAt = s.charging_started_at || data.charging_started_at
          if (startedAt === s.charging_started_at && completedAt === (s.charge_completed_at ?? null)) return s
          return { ...s, charging_started_at: startedAt, charge_completed_at: completedAt }
        })
        return
      }
      clearInterval(iv)
      showSummaryFor(activeId, activeName || '')
    }, 10000)
    return () => clearInterval(iv)
  }, [activeId, activeName, showSummaryFor])

  useEffect(() => {
    if (!watchResumeFrom || activeId) return
    const until = Date.now() + 20 * 60 * 1000
    const iv = setInterval(async () => {
      if (Date.now() > until) { clearInterval(iv); setWatchResumeFrom(null); return }
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) return
      const { data } = await supabase.from('charging_sessions')
        .select('*')
        .eq('user_id', session.user.id).eq('status', 'active').maybeSingle()
      if (!data) return
      clearInterval(iv)
      setWatchResumeFrom(null)
      setSummary(null)
      setActiveSession({
        id: data.id,
        charger_id: data.charger_id,
        charger_name: data.charger_name || data.charger_id,
        started_at: data.started_at || new Date().toISOString(),
        charging_started_at: data.charging_started_at,
        expires_at: data.expires_at,
        limit_at: data.limit_at,
        charge_completed_at: data.charge_completed_at,
      })
      setToast({ msg: 'Volvió la luz: tu carga se reanudó automáticamente.', type: 'success' })
    }, 15000)
    return () => clearInterval(iv)
  }, [watchResumeFrom, activeId])

  async function stopCharge() {
    if (!activeSession || stopping) return
    if (!window.confirm(activeSession.charge_completed_at ? '¿Finalizar la carga?' : '¿Detener la carga ahora?')) return
    setStopping(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) { router.push('/mobile/login'); return }
      const res = await fetch('/api/charging/user-stop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ sessionId: activeSession.id }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.status === 404 && activeSession.id) { await showSummaryFor(activeSession.id, activeSession.charger_name); return }
      if (!res.ok) { setToast({ msg: 'No se pudo detener la carga. Intenta de nuevo.', type: 'error' }); return }
      await showSummaryFor(data.sessionId || activeSession.id, activeSession.charger_name)
    } catch { setToast({ msg: 'Error de conexión.', type: 'error' }) }
    finally { setStopping(false) }
  }

  async function startCharge(chargerId: string, durationMinutes?: number | null) {
    setLoadingCharger(chargerId)
    setStartChargeModal(null)
    setQrConfirm(null)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) { router.push('/mobile/login'); return }
      const body: Record<string, unknown> = { chargerId }
      if (durationMinutes) body.durationMinutes = durationMinutes
      const res = await fetch('/api/charging/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify(body),
      })
      const data = await res.json()
      if (res.status === 402) { setToast({ msg: 'Saldo insuficiente.', type: 'error' }); setTimeout(() => router.push('/wallet'), 1800); return }
      if (!res.ok) { setToast({ msg: ERROR_MAP[data.error] || 'Error al iniciar carga', type: 'error' }); return }
      // Cancel any reservation for this charger
      const myRes = myReservations.find(r => r.charger_id === chargerId)
      if (myRes) {
        await fetch('/api/reservations', { method: 'DELETE', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ id: myRes.id }) })
      }
      const now = new Date().toISOString()
      setActiveSession({
        id: data.sessionId,
        charger_id: chargerId,
        charger_name: data.chargerName || chargerId,
        started_at: now,
        charging_started_at: null,
        expires_at: data.expiresAt || null,
        limit_at: data.limitAt || null,
      })
      setReceipt({ chargerName: data.chargerName || chargerId, balance: Number(data.kwhBalance ?? 0), sessionId: data.sessionId, startedAt: now })
      setBalance(Number(data.kwhBalance ?? 0))
      fetchChargers()
      fetchReservations(session.access_token)
    } catch { setToast({ msg: 'Error de conexión.', type: 'error' }) }
    finally { setLoadingCharger(null) }
  }

  async function createReservation(charger: Charger, durationMinutes: number) {
    setReservingCharger(charger.id)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) { router.push('/mobile/login'); return }
      const res = await fetch('/api/reservations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ chargerId: charger.id, durationMinutes }),
      })
      const d = await res.json()
      if (!res.ok) { setToast({ msg: d.error || 'Error al reservar', type: 'error' }); return }
      setToast({ msg: `Cargador reservado por ${durationMinutes} min`, type: 'success' })
      setReserveModal(null)
      await fetchReservations(session.access_token)
      fetchChargers()
    } catch { setToast({ msg: 'Error de conexión.', type: 'error' }) }
    finally { setReservingCharger(null) }
  }

  async function cancelReservation(reservationId: string) {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) return
    await fetch('/api/reservations', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ id: reservationId }),
    })
    setToast({ msg: 'Reserva cancelada', type: 'info' })
    fetchReservations(session.access_token)
    fetchChargers()
  }

  const qrCharger = qrConfirm ? chargers.find(c => c.id === qrConfirm) : null
  const filtered = chargers.filter(c => {
        const matchesSearch = !searchQuery || (c.name || c.id).toLowerCase().includes(searchQuery.toLowerCase()) || (c.address || '').toLowerCase().includes(searchQuery.toLowerCase())
        const matchesFilter = !showOnlyAvailable || isStartable(c.status)
        return matchesSearch && matchesFilter
      })
      const available = filtered.filter(c => isStartable(c.status))
  const unavailable = filtered.filter(c => !isStartable(c.status))
  const mappableChargers = chargers.filter(c => c.latitude && c.longitude)
    .map(c => ({ id: c.id, name: c.name, status: c.status || 'unknown', location: c.address, lat: c.latitude!, lng: c.longitude! }))

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center" style={{ background: '#0f172a' }}>
      <div className="text-center">
        <div className="animate-spin rounded-full h-10 w-10 border-2 border-green-400 border-t-transparent mx-auto mb-3" />
        <p className="text-gray-500 text-sm">Buscando cargadores...</p>
      </div>
    </div>
  )

  return (
    <div className="min-h-screen" style={{ background: '#0f172a', paddingBottom: 'calc(6rem + env(safe-area-inset-bottom, 0px))' }}>
      {toast && <MobileToast message={toast.msg} type={toast.type} onDone={() => setToast(null)} />}
      {qrConfirm && <QrConfirmModal chargerId={qrConfirm} charger={qrCharger} onConfirm={() => { setQrConfirm(null); if (qrCharger) setStartChargeModal(qrCharger) }} onCancel={() => { setQrConfirm(null); router.replace('/mobile') }} loading={false} />}
      {startChargeModal && (
        <StartChargeModal
          charger={startChargeModal}
          loading={loadingCharger === startChargeModal.id}
          onConfirm={mins => startCharge(startChargeModal.id, mins)}
          onCancel={() => setStartChargeModal(null)}
        />
      )}
      {receipt && <ReceiptModal receipt={receipt} onClose={() => setReceipt(null)} />}
      {summary && <SummaryModal summary={summary} onClose={() => setSummary(null)} />}
      {reserveModal && (
        <ReserveModal charger={reserveModal} loading={reservingCharger === reserveModal.id}
          onConfirm={mins => createReservation(reserveModal, mins)}
          onCancel={() => setReserveModal(null)} />
      )}

      {/* Header */}
      <div className="px-4 pt-6 pb-4 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-white">Cargadores</h1>
          <p className="text-gray-500 text-xs mt-0.5">Actualiza cada 15s · {chargers.length} estaciones</p>
        </div>
        <div className="flex items-center gap-2">
          <MapToggle mapView={mapView} onToggle={() => setMapView(v => !v)} />
          <button onClick={() => router.push('/wallet')}
            className="flex items-center gap-1.5 bg-gray-800 border border-gray-700 px-3 py-2 rounded-xl">
            <span className="text-green-400 text-sm font-bold">{balance !== null ? `${balance.toFixed(1)} kWh` : '...'}</span>
          </button>
          <button onClick={() => router.push('/mobile/profile')}
            className="w-9 h-9 rounded-full bg-green-700 flex items-center justify-center text-white text-sm font-bold flex-shrink-0">
            {user?.user_metadata?.full_name?.[0]?.toUpperCase() || user?.email?.[0]?.toUpperCase() || '?'}
          </button>
        </div>
      </div>

      <Suspense fallback={null}><PWAInstallBanner /></Suspense>

      {/* Active reservations banner */}
      {myReservations.length > 0 && (
        <div className="px-4 mb-3">
          {myReservations.map(res => (
            <div key={res.id} className="bg-blue-900/20 border border-blue-800/40 rounded-2xl px-4 py-3 flex items-center justify-between">
              <div>
                <p className="text-blue-400 text-xs font-semibold">🔖 Reserva activa</p>
                <p className="text-white text-sm font-medium mt-0.5">{res.charger_name}</p>
              </div>
              <div className="flex items-center gap-2">
                <CountdownBadge expiresAt={res.expires_at} />
                <button onClick={() => cancelReservation(res.id)}
                  className="text-xs text-gray-500 hover:text-red-400 transition-colors">✕</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Map view */}
      {filtered.length === 0 && !loading && !mapView && (
        <div className="flex flex-col items-center justify-center py-16 px-8 text-center">
          <div className="w-16 h-16 bg-gray-900 rounded-2xl flex items-center justify-center mb-4">
            <svg className="w-8 h-8 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
          </div>
          <p className="text-white font-semibold text-base mb-1">Sin resultados</p>
          <p className="text-gray-500 text-sm mb-4">{showOnlyAvailable ? 'No hay cargadores disponibles ahora' : 'No se encontraron cargadores'}</p>
          {(showOnlyAvailable || searchQuery) && (
            <button onClick={() => { setShowOnlyAvailable(false); setSearchQuery('') }}
              className="text-green-400 text-sm border border-green-700/40 rounded-xl px-4 py-2 active:opacity-70">
              Ver todos los cargadores
            </button>
          )}
        </div>
      )}

      {activeSession && <ActiveSessionBanner session={activeSession} chargerStatus={chargers.find(c => c.id === activeSession.charger_id)?.status} onStop={stopCharge} stopping={stopping} />}

      {mapView && (
        <div className="mb-0">
          {mappableChargers.length > 0 ? (
            <div className="rounded-none overflow-hidden" style={{height:'calc(100vh - 130px - 64px)',minHeight:320}}>
              <Suspense fallback={<div className="h-72 bg-gray-900 flex items-center justify-center"><div className="animate-spin rounded-full h-8 w-8 border-2 border-green-400 border-t-transparent" /></div>}>
                <ChargerMap chargers={mappableChargers} />
              </Suspense>
              <div className="bg-gray-900 px-4 py-2 flex gap-4 text-xs text-gray-500 border-t border-gray-800">
                <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-green-500 inline-block" />Disponible</span>
                <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-blue-500 inline-block" />En uso</span>
                <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-gray-500 inline-block" />Sin conexión</span>
              </div>
            </div>
          ) : (
            <div className="bg-gray-900 rounded-2xl p-8 text-center border border-gray-800">
              <p className="text-gray-500 text-sm">Ningún cargador tiene coordenadas configuradas</p>
            </div>
          )}
        </div>
      )}

      {/* List view */}

      {!mapView && (
        <div className="px-4 mb-3" role="search">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <svg className="absolute left-3 top-3 w-4 h-4 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
              <input value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
                type="search" inputMode="search" autoComplete="off" placeholder="Buscar cargador o dirección..."
                className="w-full bg-gray-900 border border-gray-800 text-white rounded-xl py-2.5 pl-9 pr-3 text-sm placeholder-gray-600 focus:outline-none focus:border-gray-700" />
            </div>
            <button onClick={() => setShowOnlyAvailable(v => !v)}
              className={`flex items-center gap-1.5 text-xs px-3 py-2 rounded-xl border transition-all ${showOnlyAvailable ? 'bg-green-900/40 text-green-400 border-green-700/40' : 'bg-gray-900 text-gray-500 border-gray-800'}`}>
              <span className="w-2 h-2 rounded-full bg-green-500 inline-block" />
              Disponibles
            </button>
          </div>
        </div>
      )}
      {!mapView && (
        <div className="px-4 space-y-6">
          {available.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-green-400 uppercase tracking-widest mb-2">Disponibles · {available.length}</p>
              <div className="space-y-2">
                {available.map(c => {
                  const myRes = myReservations.find(r => r.charger_id === c.id) || null
                  const otherRes = !myRes && chargerReservations[c.id]
                  return (
                    <ChargerCard key={c.id} charger={c}
                      onStart={() => setStartChargeModal(c)}
                      onReserve={() => setReserveModal(c)}
                      onCancelReservation={() => myRes && cancelReservation(myRes.id)}
                      loading={loadingCharger === c.id}
                      dynamicPrice={currentPricing}
                      myReservation={myRes}
                      hasOtherReservation={otherRes}
                    />
                  )
                })}
              </div>
            </div>
          )}

          {/* Si el usuario tiene una carga activa, su tarjeta ya explica el estado: no
              mostrar "Sin cargadores disponibles" por el cargador que él mismo ocupa. */}
          {available.length === 0 && !activeSession && (
            <div className="bg-gray-900 rounded-2xl p-8 text-center border border-gray-800">
              <p className="text-3xl mb-3">🔌</p>
              <p className="text-white font-medium mb-1">
                {unavailable.some(c => (c.status || '').toLowerCase() === 'charging')
                  ? 'Todos los cargadores están en uso'
                  : 'Sin cargadores disponibles'}
              </p>
              <p className="text-gray-500 text-sm">El sistema verifica automáticamente cada 15 segundos</p>
            </div>
          )}

          {unavailable.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-widest mb-2">No disponibles · {unavailable.length}</p>
              <div className="space-y-2 opacity-50">
                {unavailable.map(c => (
                  <ChargerCard key={c.id} charger={c} onStart={() => {}} onReserve={() => {}} onCancelReservation={() => {}} loading={false} />
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export default function MobilePage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center" style={{ background: '#0f172a' }}><div className="animate-spin rounded-full h-10 w-10 border-2 border-green-400 border-t-transparent" /></div>}>
      <MobileContent />
    </Suspense>
  )
}
