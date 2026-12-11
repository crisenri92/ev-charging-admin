'use client'
import { useEffect, useState, useCallback } from 'react'
import { toast } from '@/components/Toast'
import { createClient } from '@supabase/supabase-js'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
)

interface Charger {
  id: string
  name: string | null
  status: string | null
  latitude: number | null
  longitude: number | null
  price_per_kwh: number | null
  firmware: string | null
  serial_number: string | null
  last_heartbeat: string | null
  /** Potencia máxima por conector (kW) y número de conectores (migraciones 20261210_*). */
  max_power_kw?: number | null
  connector_count?: number | null
}

/** Escrituras de cargadores solo vía API de admin (cookie admin_token); la clave anon ya no puede escribir. */
async function adminChargerRequest(path: string, init: RequestInit) {
  const res = await fetch(path, { ...init, headers: { 'Content-Type': 'application/json', ...(init.headers || {}) } })
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Error ${res.status}`)
  return res.json().catch(() => ({}))
}

function StatusBadge({ status }: { status: string | null }) {
  const map: Record<string, { label: string; dot: string; cls: string }> = {
    Available:   { label: 'Disponible',    dot: 'bg-emerald-400', cls: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30' },
    Charging:    { label: 'Cargando',      dot: 'bg-blue-400',    cls: 'bg-blue-500/10 text-blue-400 border-blue-500/30' },
    Faulted:     { label: 'Falla',         dot: 'bg-red-400',     cls: 'bg-red-500/10 text-red-400 border-red-500/30' },
    Offline:     { label: 'Offline',       dot: 'bg-gray-400',    cls: 'bg-gray-500/10 text-gray-400 border-gray-500/30' },
    Unavailable: { label: 'No disponible', dot: 'bg-orange-400',  cls: 'bg-orange-500/10 text-orange-400 border-orange-500/30' },
  }
  const s = status ?? 'Offline'
  const m = map[s] ?? map['Offline']
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${m.cls}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${m.dot} ${s === 'Charging' ? 'animate-pulse' : ''}`} />
      {m.label}
    </span>
  )
}

function EditModal({ charger, onClose, onSave }: { charger: Charger; onClose: () => void; onSave: () => void }) {
  const [form, setForm] = useState({
    name: charger.name ?? '',
    price_per_kwh: charger.price_per_kwh ?? '',
    max_power_kw: charger.max_power_kw ?? 7.2,
    connector_count: charger.connector_count ?? 1,
  })
  const [saving, setSaving] = useState(false)

  const save = async () => {
    setSaving(true)
    try {
      await adminChargerRequest(`/api/admin/chargers/${encodeURIComponent(charger.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: form.name || null,
          price_per_kwh: form.price_per_kwh ? Number(form.price_per_kwh) : null,
          max_power_kw: Number(form.max_power_kw),
          connector_count: Number(form.connector_count),
        }),
      })
      toast('Cargador actualizado')
      onSave()
      onClose()
    } catch (e: any) {
      toast(e?.message || 'No se pudo guardar', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-gray-900 border border-gray-700 rounded-2xl p-6 w-full max-w-md shadow-2xl">
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-lg font-semibold text-white">Editar Cargador</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-white text-xl leading-none">&times;</button>
        </div>
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-gray-400 mb-1.5 uppercase tracking-wide">Nombre</label>
            <input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
              placeholder={charger.id}
              className="w-full bg-gray-800 border border-gray-700 text-white rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 placeholder-gray-500" />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-400 mb-1.5 uppercase tracking-wide">Precio por kWh ($)</label>
            <input type="number" step="0.01" value={form.price_per_kwh} onChange={e => setForm(f => ({ ...f, price_per_kwh: e.target.value }))}
              placeholder="0.00"
              className="w-full bg-gray-800 border border-gray-700 text-white rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 placeholder-gray-500" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-400 mb-1.5 uppercase tracking-wide">Potencia por conector (kW)</label>
              <input type="number" step="0.1" min="1" max="350" value={form.max_power_kw} onChange={e => setForm(f => ({ ...f, max_power_kw: e.target.value as any }))}
                className="w-full bg-gray-800 border border-gray-700 text-white rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-400 mb-1.5 uppercase tracking-wide">Conectores</label>
              <select value={form.connector_count} onChange={e => setForm(f => ({ ...f, connector_count: Number(e.target.value) }))}
                className="w-full bg-gray-800 border border-gray-700 text-white rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500">
                {[1, 2, 3, 4].map(n => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
          </div>
          <p className="text-xs text-gray-500">La potencia se usa para el corte de respaldo y los minutos estimados. VESTEL EVC04 = 7,2 kW · BENY 2x22 = 22 kW y 2 conectores.</p>
          <div className="bg-gray-800/50 rounded-lg p-3 space-y-1">
            <p className="text-xs text-gray-500"><span className="text-gray-400">ID:</span> {charger.id}</p>
            {charger.serial_number && <p className="text-xs text-gray-500"><span className="text-gray-400">Serial:</span> {charger.serial_number}</p>}
            {charger.firmware && <p className="text-xs text-gray-500"><span className="text-gray-400">Firmware:</span> {charger.firmware}</p>}
          </div>
        </div>
        <div className="flex gap-3 mt-6">
          <button onClick={onClose} className="flex-1 px-4 py-2.5 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded-lg text-sm transition-colors border border-gray-700">Cancelar</button>
          <button onClick={save} disabled={saving} className="flex-1 px-4 py-2.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white rounded-lg text-sm font-medium transition-colors">
            {saving ? 'Guardando...' : 'Guardar'}
          </button>
        </div>
      </div>
    </div>
  )
}

function LocationModal({ charger, onClose, onSave }: { charger: Charger; onClose: () => void; onSave: () => void }) {
  const [url, setUrl] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const save = async () => {
    setSaving(true)
    setError('')
    const res = await fetch(`/api/chargers/${charger.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ location: url }) })
    if (res.ok) { onSave(); onClose() }
    else { setError('No se pudo parsear la ubicación. Pega el link de Google Maps.'); setSaving(false) }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-gray-900 border border-gray-700 rounded-2xl p-6 w-full max-w-md shadow-2xl">
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-lg font-semibold text-white">Establecer Ubicación</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-white text-xl leading-none">&times;</button>
        </div>
        {charger.latitude && (
          <div className="mb-4 p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-lg text-xs text-emerald-400">
            Ubicación actual: {charger.latitude.toFixed(6)}, {charger.longitude?.toFixed(6)}
          </div>
        )}
        <div>
          <label className="block text-xs font-medium text-gray-400 mb-1.5 uppercase tracking-wide">Link de Google Maps</label>
          <input value={url} onChange={e => setUrl(e.target.value)}
            placeholder="https://maps.app.goo.gl/..."
            className="w-full bg-gray-800 border border-gray-700 text-white rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 placeholder-gray-500" />
          {error && <p className="mt-2 text-xs text-red-400">{error}</p>}
        </div>
        <div className="flex gap-3 mt-6">
          <button onClick={onClose} className="flex-1 px-4 py-2.5 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded-lg text-sm transition-colors border border-gray-700">Cancelar</button>
          <button onClick={save} disabled={saving || !url} className="flex-1 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-lg text-sm font-medium transition-colors">
            {saving ? 'Guardando...' : 'Guardar ubicación'}
          </button>
        </div>
      </div>
    </div>
  )
}

export default function ChargersPage() {
  const [chargers, setChargers] = useState<Charger[]>([])
  const [loading, setLoading] = useState(true)
  const [editTarget, setEditTarget] = useState<Charger | null>(null)
  const [locationTarget, setLocationTarget] = useState<Charger | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
  const [showAdd, setShowAdd] = useState(false)
  const [newId, setNewId] = useState('')
  const [adding, setAdding] = useState(false)
  const [stoppingCharger, setStoppingCharger] = useState<string | null>(null)
  const [activeChargerIds, setActiveChargerIds] = useState<Set<string>>(new Set())

  const fetchChargers = useCallback(async () => {
    // charging_sessions tiene RLS por usuario: las sesiones activas vienen del servidor
    const [{ data }, stats] = await Promise.all([
      supabase.from('chargers').select('*').order('created_at'),
      fetch('/api/admin/dashboard-stats', { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)).catch(() => null),
    ])
    setChargers(data ?? [])
    setActiveChargerIds(new Set<string>(stats?.activeChargerIds ?? []))
    setLoading(false)
  }, [])

  useEffect(() => {
    fetchChargers()
    const interval = setInterval(fetchChargers, 30000)
    return () => clearInterval(interval)
  }, [fetchChargers])

  const handleDelete = async (id: string) => {
    try {
      await adminChargerRequest(`/api/admin/chargers/${encodeURIComponent(id)}`, { method: 'DELETE' })
      toast('Cargador eliminado')
    } catch (e: any) {
      toast(e?.message || 'No se pudo eliminar', 'error')
    }
    setDeleteTarget(null)
    fetchChargers()
  }

  const handleAdd = async () => {
    if (!newId.trim()) return
    setAdding(true)
    try {
      await adminChargerRequest('/api/admin/chargers', { method: 'POST', body: JSON.stringify({ id: newId.trim() }) })
      toast('Cargador agregado')
      setNewId('')
      setShowAdd(false)
    } catch (e: any) {
      toast(e?.message || 'No se pudo agregar', 'error')
    } finally {
      setAdding(false)
      fetchChargers()
    }
  }

  const forceStop = async (chargerId: string) => {
    if (stoppingCharger) return
    setStoppingCharger(chargerId)
    try {
      // force-stop envía RemoteStop de la transacción de cada sesión y la cierra/cobra en el servidor.
      // Con varios conectores se detienen TODAS las cargas abiertas del cargador.
      const list = await fetch('/api/admin/sessions?limit=50', { cache: 'no-store' }).then(r => r.json()).catch(() => ({}))
      const active = (list.sessions ?? []).filter((s: any) => s.charger_id === chargerId && s.status === 'active' && !s.ended_at)
      for (const s of active) {
        const res = await fetch(`/api/admin/sessions/${s.id}/force-stop`, { method: 'POST' })
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Error ${res.status}`)
      }
      toast('Carga terminada')
      fetchChargers()
    } catch (e: any) {
      toast(e?.message || 'Error al terminar la carga', 'error')
    } finally {
      setStoppingCharger(null)
    }
  }

  return (
    <div>
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-white">Cargadores</h1>
          <p className="text-sm text-gray-400 mt-0.5">{chargers.length} cargador{chargers.length !== 1 ? 'es' : ''} registrado{chargers.length !== 1 ? 's' : ''}</p>
        </div>
        <button onClick={() => setShowAdd(true)} className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium rounded-lg transition-colors">
          + Agregar cargador
        </button>
      </div>

      {/* Table */}
      <div className="bg-gray-900 border border-gray-800 rounded-xl shadow overflow-x-auto">
        {loading ? (
          <div className="p-8 space-y-3">
            {[1,2,3].map(i => <div key={i} className="h-14 bg-gray-800 rounded-lg animate-pulse" />)}
          </div>
        ) : chargers.length === 0 ? (
          <div className="text-center py-16 text-gray-500">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-12 h-12 mx-auto mb-3 opacity-20"><path fillRule="evenodd" d="M14.615 1.595a.75.75 0 01.359.852L12.982 9.75h7.268a.75.75 0 01.548 1.262l-10.5 11.25a.75.75 0 01-1.272-.71l1.992-7.302H3.268a.75.75 0 01-.548-1.262l10.5-11.25a.75.75 0 01.913-.143z" clipRule="evenodd" /></svg>
            <p className="font-medium text-gray-400 mb-1">No hay cargadores</p>
            <p className="text-sm">Agrega tu primer cargador para comenzar</p>
          </div>
        ) : (
          <table className="min-w-full">
            <thead>
              <tr className="border-b border-gray-800">
                {['ID / Nombre', 'Estado', 'Ubicación', 'Precio/kWh', 'Firmware', 'Acciones'].map(h => (
                  <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-400 uppercase tracking-wider">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800/50">
              {chargers.map(c => {
                const liveStatus = activeChargerIds.has(c.id) ? 'Charging' : c.status
                return (
                  <tr key={c.id} className="hover:bg-gray-800/30 transition-colors">
                    <td className="px-4 py-3.5">
                      <p className="font-medium text-white text-sm">{c.name || c.id}</p>
                      {c.name && <p className="text-xs text-gray-500 mt-0.5">{c.id}</p>}
                      <p className="text-xs text-gray-500 mt-0.5">{(c.connector_count ?? 1) > 1 ? `${c.connector_count} conectores · ` : ''}{c.max_power_kw ?? 7.2} kW</p>
                    </td>
                    <td className="px-4 py-3.5"><StatusBadge status={liveStatus} /></td>
                    <td className="px-4 py-3.5 text-sm text-gray-400">
                      {c.latitude ? `${c.latitude.toFixed(4)}, ${c.longitude?.toFixed(4)}` : <span className="text-gray-600">Sin coordenadas</span>}
                    </td>
                    <td className="px-4 py-3.5 text-sm text-gray-300">
                      {c.price_per_kwh ? `$${c.price_per_kwh.toFixed(2)}` : <span className="text-gray-600">—</span>}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-gray-500">{c.firmware ?? <span className="text-gray-600">—</span>}</td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <button onClick={() => setEditTarget(c)} className="text-xs px-2.5 py-1 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded-md border border-gray-700 transition-colors">Editar</button>
                        <button onClick={() => setLocationTarget(c)} className="inline-flex items-center gap-1 text-xs px-2.5 py-1 bg-gray-800 hover:bg-gray-700 text-emerald-400 rounded-md border border-gray-700 transition-colors">
                          <svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='currentColor' className='w-3 h-3'><path fillRule='evenodd' d='M11.54 22.351l.07.04.028.016a.76.76 0 00.723 0l.028-.015.071-.041a16.975 16.975 0 001.144-.742 19.58 19.58 0 002.683-2.282c1.944-2.083 3.964-5.129 3.964-8.827a8.25 8.25 0 00-16.5 0c0 3.698 2.02 6.744 3.964 8.827a19.58 19.58 0 002.683 2.282 16.975 16.975 0 001.144.742zM12 13.5a3 3 0 100-6 3 3 0 000 6z' clipRule='evenodd' /></svg>
                          Ubicación
                        </button>
                        {liveStatus === 'Charging' && (
                          <button
                            onClick={() => forceStop(c.id)}
                            disabled={stoppingCharger === c.id}
                            className="text-xs px-2.5 py-1 bg-red-900/30 hover:bg-red-900/50 text-red-400 rounded-md border border-red-500/30 hover:border-red-400/50 transition-colors disabled:opacity-50"
                          >
                            {stoppingCharger === c.id ? 'Deteniendo...' : '⚠ Detener'}
                          </button>
                        )}
                        <button onClick={() => setDeleteTarget(c.id)} className="text-xs px-2.5 py-1 bg-gray-800 hover:bg-red-900/40 text-red-400 rounded-md border border-gray-700 hover:border-red-500/30 transition-colors">Eliminar</button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Add Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-gray-900 border border-gray-700 rounded-2xl p-6 w-full max-w-sm shadow-2xl">
            <h2 className="text-lg font-semibold text-white mb-4">Agregar Cargador</h2>
            <label className="block text-xs font-medium text-gray-400 mb-1.5 uppercase tracking-wide">ID del Cargador (OCPP)</label>
            <input value={newId} onChange={e => setNewId(e.target.value)} onKeyDown={e => e.key === 'Enter' && handleAdd()}
              placeholder="CHARGER_001"
              className="w-full bg-gray-800 border border-gray-700 text-white rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-blue-500 placeholder-gray-500 mb-4" />
            <div className="flex gap-3">
              <button onClick={() => setShowAdd(false)} className="flex-1 px-4 py-2.5 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded-lg text-sm border border-gray-700">Cancelar</button>
              <button onClick={handleAdd} disabled={adding || !newId.trim()} className="flex-1 px-4 py-2.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white rounded-lg text-sm font-medium">
                {adding ? 'Agregando...' : 'Agregar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirm */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-gray-900 border border-gray-700 rounded-2xl p-6 w-full max-w-sm shadow-2xl">
            <h2 className="text-lg font-semibold text-white mb-2">¿Eliminar cargador?</h2>
            <p className="text-sm text-gray-400 mb-6">Esta acción no se puede deshacer. El cargador <span className="text-white font-mono">{deleteTarget}</span> será eliminado permanentemente.</p>
            <div className="flex gap-3">
              <button onClick={() => setDeleteTarget(null)} className="flex-1 px-4 py-2.5 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded-lg text-sm border border-gray-700">Cancelar</button>
              <button onClick={() => handleDelete(deleteTarget)} className="flex-1 px-4 py-2.5 bg-red-600 hover:bg-red-500 text-white rounded-lg text-sm font-medium">
                Eliminar
              </button>
            </div>
          </div>
        </div>
      )}

      {editTarget && <EditModal charger={editTarget} onClose={() => setEditTarget(null)} onSave={fetchChargers} />}
      {locationTarget && <LocationModal charger={locationTarget} onClose={() => setLocationTarget(null)} onSave={fetchChargers} />}
    </div>
  )
}
