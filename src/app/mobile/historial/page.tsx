'use client'
import { useEffect, useState, useCallback } from 'react'
import { supabase } from '@/lib/supabase'
import { useMobileAuth } from '@/hooks/useMobileAuth'
import { BottomNav } from '../components/BottomNav'

interface Session {
  id: string; started_at: string; ended_at: string | null
  energy_kwh: number | null; cost: number | null; status: string
  duration_seconds?: number | null; charging_started_at?: string | null
  charger_id: string; charger_name?: string | null
}

const PAGE_SIZE = 20

function duration(r: Session) {
  if (!r.ended_at) return 'En curso'
  const s = r.duration_seconds != null
    ? Math.round(r.duration_seconds)
    : Math.floor((new Date(r.ended_at).getTime() - new Date(r.charging_started_at || r.started_at).getTime()) / 1000)
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ${s % 60}s`
  return `${Math.floor(m / 60)}h ${m % 60}m`
}

function relDate(d: string) {
  const diff = Math.floor((Date.now() - new Date(d).getTime()) / 1000)
  if (diff < 60) return 'Ahora'
  if (diff < 3600) return `Hace ${Math.floor(diff / 60)}m`
  if (diff < 86400) return `Hace ${Math.floor(diff / 3600)}h`
  if (diff < 172800) return 'Ayer'
  return new Date(d).toLocaleDateString('es-EC', { day: 'numeric', month: 'short' })
}

export default function HistorialPage() {
  const { user, loading } = useMobileAuth()
  const [sessions, setSessions] = useState<Session[]>([])
  const [dataLoading, setDataLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [hasMore, setHasMore] = useState(false)
  const [offset, setOffset] = useState(0)

  const fetchSessions = useCallback(async (uid: string, from: number) => {
    const { data } = await supabase
      .from('charging_sessions')
      .select('*')
      .eq('user_id', uid)
      .order('started_at', { ascending: false })
      .range(from, from + PAGE_SIZE - 1)
    return data || []
  }, [])

  useEffect(() => {
    if (!user) return
    fetchSessions(user.id, 0).then(data => {
      setSessions(data)
      setHasMore(data.length === PAGE_SIZE)
      setDataLoading(false)
    })
  }, [user, fetchSessions])

  const loadMore = async () => {
    if (!user || loadingMore) return
    setLoadingMore(true)
    const next = offset + PAGE_SIZE
    const data = await fetchSessions(user.id, next)
    setSessions(prev => [...prev, ...data])
    setOffset(next)
    setHasMore(data.length === PAGE_SIZE)
    setLoadingMore(false)
  }

  if (loading || dataLoading) return (
    <div className="min-h-screen flex items-center justify-center" style={{ background: '#0f172a' }}>
      <div className="animate-spin rounded-full h-10 w-10 border-2 border-green-400 border-t-transparent" />
    </div>
  )

  // Al usuario no se le muestra dinero: solo energía (kWh). Las sesiones fallidas no suman.
  // Una sesión cerrada sin energía (sin cable, cancelada) no es una carga: no se cobró.
  const isNoCharge = (r: Session) => r.status === 'failed' || (r.status === 'completed' && !((r.energy_kwh || 0) > 0))
  const done = sessions.filter(r => r.status === 'completed' && (r.energy_kwh || 0) > 0)
  const totalKwh = done.reduce((s, r) => s + (r.energy_kwh || 0), 0)

  return (
    <div className="min-h-screen" style={{ background: '#0f172a', paddingBottom: 'calc(6rem + env(safe-area-inset-bottom, 0px))' }}>
      <div className="px-4 pt-6 pb-4">
        <h1 className="text-xl font-bold text-white">Historial</h1>
        <p className="text-gray-500 text-xs mt-0.5">{sessions.length} {sessions.length === 1 ? 'sesión' : 'sesiones'}</p>
      </div>

      {sessions.length > 0 && (
        <div className="mx-4 mb-5 grid grid-cols-2 gap-3">
          <div className="bg-gray-900 border border-gray-800 rounded-2xl p-4 text-center">
            <p className="text-2xl font-bold text-green-400">{totalKwh.toFixed(1)}</p>
            <p className="text-gray-500 text-xs mt-0.5">kWh total</p>
          </div>
          <div className="bg-gray-900 border border-gray-800 rounded-2xl p-4 text-center">
            <p className="text-2xl font-bold text-white">{done.length}</p>
            <p className="text-gray-500 text-xs mt-0.5">cargas completadas</p>
          </div>
        </div>
      )}

      <div className="px-4 space-y-2">
        {sessions.length === 0 ? (
          <div className="bg-gray-900 rounded-2xl p-8 text-center border border-gray-800">
            <p className="text-3xl mb-3">⚡</p>
            <p className="text-white font-medium mb-1">Sin sesiones aún</p>
            <p className="text-gray-500 text-sm">Inicia tu primera carga desde la pantalla principal</p>
          </div>
        ) : sessions.map(s => (
          <div key={s.id} className="bg-gray-900 rounded-2xl p-4 border border-gray-800">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center text-base shrink-0 ${s.status === 'active' ? 'bg-yellow-900/40' : isNoCharge(s) ? 'bg-gray-800 grayscale opacity-60' : 'bg-green-900/30'}`}>⚡</div>
                <div>
                  <p className="text-white text-sm font-semibold">{s.charger_name || s.charger_id}</p>
                  <p className="text-gray-500 text-xs mt-0.5">{relDate(s.started_at)} · {s.status === 'failed' ? 'No se realizó' : isNoCharge(s) ? 'Cancelada' : duration(s)}</p>
                </div>
              </div>
              <div className="text-right shrink-0 ml-2">
                {s.status === 'active' || s.status === 'pending_ocpp'
                  ? <span className="text-xs font-semibold text-yellow-400 bg-yellow-900/30 px-2 py-0.5 rounded-full">En curso</span>
                  : isNoCharge(s)
                    ? <span className="text-xs text-gray-400 bg-gray-800 px-2 py-0.5 rounded-full">Sin carga</span>
                    : <p className="text-white text-sm font-bold">{(s.energy_kwh || 0).toFixed(2)} kWh</p>
                }
              </div>
            </div>
          </div>
        ))}

        {hasMore && (
          <button
            onClick={loadMore}
            disabled={loadingMore}
            className="w-full mt-3 py-3 rounded-2xl border border-gray-700 bg-gray-900 text-gray-300 text-sm font-medium hover:bg-gray-800 disabled:opacity-50 transition-colors"
          >
            {loadingMore ? (
              <span className="flex items-center justify-center gap-2">
                <span className="w-4 h-4 border-2 border-gray-500 border-t-green-400 rounded-full animate-spin" />
                Cargando...
              </span>
            ) : 'Ver más sesiones'}
          </button>
        )}
      </div>
      <BottomNav />
    </div>
  )
}
