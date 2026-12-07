'use client'
import { useEffect, useState, useCallback } from 'react'

interface User {
  id: string
  email: string
  balance: number
  currency: string
  paid_usd: number
  bonus_usd: number
  credited_kwh: number
  consumed_kwh: number
  consumed_usd?: number
  is_test?: boolean
  role: string
  created_at: string
  last_sign_in_at: string | null
}
type Mode = null | 'balance' | 'role' | 'delete' | 'reset'

export default function UsersPage() {
  const [users, setUsers] = useState<User[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<User | null>(null)
  const [mode, setMode] = useState<Mode>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  // balance form
  const [balanceAmount, setBalanceAmount] = useState('')
  const [balanceOp, setBalanceOp] = useState<'add' | 'subtract' | 'set'>('add')
  const [balanceReason, setBalanceReason] = useState('')
  // role form
  const [newRole, setNewRole] = useState<'admin' | 'user'>('user')

  const loadUsers = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/admin/users')
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Error cargando usuarios')
      setUsers(data.users ?? [])
    } catch (e: any) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { loadUsers() }, [loadUsers])

  const openModal = (user: User, m: Mode) => {
    setSelected(user)
    setMode(m)
    setMsg('')
    setBalanceAmount('')
    setBalanceReason('')
    setBalanceOp('add')
    setNewRole(user.role === 'admin' ? 'admin' : 'user')
  }

  const closeModal = () => { setSelected(null); setMode(null); setMsg('') }

  const doBalance = async () => {
    if (!selected || !balanceAmount) return
    setBusy(true)
    try {
      const res = await fetch('/api/admin/users/balance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: selected.id, amount: Number(balanceAmount), operation: balanceOp, reason: balanceReason }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setMsg('Saldo actualizado correctamente')
      await loadUsers()
      setTimeout(closeModal, 1200)
    } catch (e: any) {
      setMsg('Error: ' + e.message)
    } finally {
      setBusy(false)
    }
  }

  const doRole = async () => {
    if (!selected) return
    setBusy(true)
    try {
      const res = await fetch('/api/admin/users/role', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: selected.id, role: newRole }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setMsg('Rol actualizado correctamente')
      await loadUsers()
      setTimeout(closeModal, 1200)
    } catch (e: any) {
      setMsg('Error: ' + e.message)
    } finally {
      setBusy(false)
    }
  }

  const doDelete = async () => {
    if (!selected) return
    setBusy(true)
    try {
      const res = await fetch('/api/admin/users/delete', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: selected.id }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setMsg('Usuario eliminado')
      await loadUsers()
      setTimeout(closeModal, 1200)
    } catch (e: any) {
      setMsg('Error: ' + e.message)
    } finally {
      setBusy(false)
    }
  }

  const doReset = async () => {
    if (!selected) return
    setBusy(true)
    try {
      const res = await fetch('/api/admin/users/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: selected.email }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setMsg('Email de reset enviado a ' + selected.email)
      setTimeout(closeModal, 2000)
    } catch (e: any) {
      setMsg('Error: ' + e.message)
    } finally {
      setBusy(false)
    }
  }

  const realUsers = users.filter(u => !u.is_test)

  return (
    <div>
      <div className="flex items-center justify-between mb-8">
        <div>
          <h2 className="text-2xl font-bold text-white">Usuarios</h2>
          <p className="text-gray-400 mt-1">{users.length} usuarios registrados</p>
        </div>
        <button onClick={loadUsers} className="px-4 py-2 bg-gray-700 hover:bg-gray-600 text-white rounded-lg text-sm font-medium transition-colors">
          Actualizar
        </button>
      </div>

      {error && <div className="mb-4 p-3 bg-red-900/30 border border-red-700 rounded-lg text-red-300 text-sm">{error}</div>}

      {loading ? (
        <div className="text-gray-400 text-center py-12">Cargando usuarios...</div>
      ) : (
        <>
          {/* Totales generales (sin cuentas de prueba) */}
          <p className="text-xs text-gray-500 mb-2">Totales sin cuentas de prueba ({users.length - realUsers.length} excluidas)</p>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
            {[
              { label: 'Total pagado', value: `$${realUsers.reduce((s, u) => s + Number(u.paid_usd || 0), 0).toFixed(2)}`, color: 'text-gray-200', sub: `+$${realUsers.reduce((s, u) => s + Number(u.bonus_usd || 0), 0).toFixed(2)} en cortesías` },
              { label: 'kWh recargados', value: `${realUsers.reduce((s, u) => s + Number(u.credited_kwh || 0), 0).toFixed(1)} kWh`, color: 'text-blue-400' },
              { label: 'kWh consumidos', value: `${realUsers.reduce((s, u) => s + Number(u.consumed_kwh || 0), 0).toFixed(1)} kWh`, color: 'text-orange-400', sub: `$${realUsers.reduce((s, u) => s + Number(u.consumed_usd || 0), 0).toFixed(2)} en energía` },
              { label: 'kWh restantes', value: `${realUsers.reduce((s, u) => s + Number(u.balance || 0), 0).toFixed(1)} kWh`, color: 'text-green-400' },
            ].map(t => (
              <div key={t.label} className="rounded-xl border border-gray-800 bg-gray-900 p-4">
                <p className="text-[10px] md:text-xs text-gray-500 uppercase">{t.label}</p>
                <p className={`text-lg md:text-xl font-semibold tabular-nums ${t.color}`}>{t.value}</p>
                {'sub' in t && t.sub && <p className="text-[10px] text-gray-500 mt-0.5">{t.sub}</p>}
              </div>
            ))}
          </div>

          {/* Desktop table — hidden on mobile */}
          <div className="hidden md:block rounded-xl border border-gray-800 bg-gray-900 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-gray-500 border-b border-gray-800 text-xs uppercase">
                  <th className="text-left px-4 py-3">Email</th>
                  <th className="text-right px-4 py-3" title="Total pagado en recargas (USD)">Pagado</th>
                  <th className="text-right px-4 py-3" title="kWh acreditados (recargas, transferencias, vouchers, ajustes)">Recargado</th>
                  <th className="text-right px-4 py-3" title="kWh entregados en sesiones completadas">Consumido</th>
                  <th className="text-right px-4 py-3" title="Saldo de energía disponible">Restante</th>
                  <th className="text-left px-4 py-3">Rol</th>
                  <th className="text-left px-4 py-3">Registro</th>
                  <th className="text-left px-4 py-3">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} className="border-b border-gray-800 hover:bg-gray-800/50">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <div className="w-7 h-7 rounded-full bg-green-600/20 text-green-400 flex items-center justify-center text-xs font-bold">
                          {(u.email?.[0] ?? '?').toUpperCase()}
                        </div>
                        <span className="text-white text-xs">{u.email}</span>
                        {u.is_test && <span className="text-[10px] px-1.5 py-0.5 rounded bg-yellow-500/15 text-yellow-400">prueba</span>}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right text-gray-300 tabular-nums">${Number(u.paid_usd).toFixed(2)}{Number(u.bonus_usd) > 0 && <div className="text-[10px] text-gray-500" title="Ajustes manuales del admin y vouchers (no es dinero recibido)">+${Number(u.bonus_usd).toFixed(2)} cortesía</div>}</td>
                    <td className="px-4 py-3 text-right text-blue-400 tabular-nums">{Number(u.credited_kwh).toFixed(1)} kWh</td>
                    <td className="px-4 py-3 text-right text-orange-400 tabular-nums">{Number(u.consumed_kwh).toFixed(1)} kWh{Number(u.consumed_usd) > 0 && <div className="text-[10px] text-gray-500">${Number(u.consumed_usd).toFixed(2)}</div>}</td>
                    <td className="px-4 py-3 text-right text-green-400 font-medium tabular-nums">{Number(u.balance).toFixed(1)} kWh</td>
                    <td className="px-4 py-3">
                      <span className={`text-xs px-2 py-1 rounded-full ${u.role === 'admin' ? 'bg-purple-500/20 text-purple-400' : 'bg-gray-500/20 text-gray-400'}`}>
                        {u.role}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-gray-400 text-xs">
                      {u.created_at ? new Date(u.created_at).toLocaleDateString('es-MX') : '-'}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex gap-1">
                        <button onClick={() => openModal(u, 'balance')} className="px-2 py-1 bg-green-600/20 hover:bg-green-600/40 text-green-400 rounded text-xs">Saldo</button>
                        <button onClick={() => openModal(u, 'role')} className="px-2 py-1 bg-purple-600/20 hover:bg-purple-600/40 text-purple-400 rounded text-xs">Rol</button>
                        <button onClick={() => openModal(u, 'reset')} className="px-2 py-1 bg-blue-600/20 hover:bg-blue-600/40 text-blue-400 rounded text-xs">Reset</button>
                        <button onClick={() => openModal(u, 'delete')} className="px-2 py-1 bg-red-600/20 hover:bg-red-600/40 text-red-400 rounded text-xs">Eliminar</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile cards — hidden on desktop */}
          <div className="md:hidden space-y-3">
            {users.map((u) => (
              <div key={u.id} className="bg-gray-900 border border-gray-800 rounded-xl p-4">
                <div className="flex items-center gap-3 mb-3">
                  <div className="w-9 h-9 rounded-full bg-green-600/20 text-green-400 flex items-center justify-center text-sm font-bold flex-shrink-0">
                    {(u.email?.[0] ?? '?').toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="text-white text-sm truncate">{u.email}{u.is_test && <span className="ml-1 text-[10px] px-1.5 py-0.5 rounded bg-yellow-500/15 text-yellow-400">prueba</span>}</p>
                    <p className="text-gray-500 text-xs">{u.created_at ? new Date(u.created_at).toLocaleDateString('es-MX') : '-'}</p>
                  </div>
                </div>
                <div className="grid grid-cols-4 gap-2 mb-3 text-center">
                  <div><p className="text-[10px] text-gray-500 uppercase">Pagado</p><p className="text-gray-300 text-xs tabular-nums">${Number(u.paid_usd).toFixed(2)}</p>{Number(u.bonus_usd) > 0 && <p className="text-[10px] text-gray-500">+${Number(u.bonus_usd).toFixed(2)} cort.</p>}</div>
                  <div><p className="text-[10px] text-gray-500 uppercase">Recargado</p><p className="text-blue-400 text-xs tabular-nums">{Number(u.credited_kwh).toFixed(1)}</p></div>
                  <div><p className="text-[10px] text-gray-500 uppercase">Consumido</p><p className="text-orange-400 text-xs tabular-nums">{Number(u.consumed_kwh).toFixed(1)}</p></div>
                  <div><p className="text-[10px] text-gray-500 uppercase">Restante</p><p className="text-green-400 text-xs font-semibold tabular-nums">{Number(u.balance).toFixed(1)}</p></div>
                </div>
                <div className="flex items-center justify-end mb-3">
                  <span className={`text-xs px-2 py-1 rounded-full ${u.role === 'admin' ? 'bg-purple-500/20 text-purple-400' : 'bg-gray-500/20 text-gray-400'}`}>
                    {u.role}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  <button onClick={() => openModal(u, 'balance')} className="py-2 bg-green-600/20 hover:bg-green-600/40 text-green-400 rounded-lg text-xs font-medium transition-colors">Saldo</button>
                  <button onClick={() => openModal(u, 'role')} className="py-2 bg-purple-600/20 hover:bg-purple-600/40 text-purple-400 rounded-lg text-xs font-medium transition-colors">Rol</button>
                  <button onClick={() => openModal(u, 'reset')} className="py-2 bg-blue-600/20 hover:bg-blue-600/40 text-blue-400 rounded-lg text-xs font-medium transition-colors">Reset</button>
                  <button onClick={() => openModal(u, 'delete')} className="py-2 bg-red-600/20 hover:bg-red-600/40 text-red-400 rounded-lg text-xs font-medium transition-colors">Eliminar</button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Modal */}
      {mode && selected && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50">
          <div className="bg-gray-900 border border-gray-700 rounded-xl p-6 w-full max-w-md mx-4">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-white font-semibold">
                {mode === 'balance' && 'Modificar Saldo'}
                {mode === 'role' && 'Cambiar Rol'}
                {mode === 'reset' && 'Resetear Contraseña'}
                {mode === 'delete' && 'Eliminar Usuario'}
              </h3>
              <button onClick={closeModal} className="text-gray-400 hover:text-white">✕</button>
            </div>
            <p className="text-gray-400 text-sm mb-4">{selected.email}</p>

            {mode === 'balance' && (
              <div className="space-y-3">
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Operación</label>
                  <select value={balanceOp} onChange={e => setBalanceOp(e.target.value as any)}
                    className="w-full bg-gray-800 border border-gray-700 rounded px-3 py-2 text-white text-sm">
                    <option value="add">Agregar</option>
                    <option value="subtract">Restar</option>
                    <option value="set">Establecer</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Energía (kWh)</label>
                  <input type="number" value={balanceAmount} onChange={e => setBalanceAmount(e.target.value)} min="0" step="0.01"
                    className="w-full bg-gray-800 border border-gray-700 rounded px-3 py-2 text-white text-sm" placeholder="0.00" />
                </div>
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Motivo (opcional)</label>
                  <input type="text" value={balanceReason} onChange={e => setBalanceReason(e.target.value)}
                    className="w-full bg-gray-800 border border-gray-700 rounded px-3 py-2 text-white text-sm" placeholder="Ajuste manual..." />
                </div>
                <p className="text-xs text-gray-500">Saldo actual: {Number(selected.balance).toFixed(1)} kWh · $1 = {(1 / 0.15).toFixed(2)} kWh</p>
              </div>
            )}

            {mode === 'role' && (
              <div className="space-y-3">
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Nuevo rol</label>
                  <select value={newRole} onChange={e => setNewRole(e.target.value as any)}
                    className="w-full bg-gray-800 border border-gray-700 rounded px-3 py-2 text-white text-sm">
                    <option value="user">user</option>
                    <option value="admin">admin</option>
                  </select>
                </div>
                <p className="text-xs text-gray-500">Rol actual: {selected.role}</p>
              </div>
            )}

            {mode === 'reset' && (
              <p className="text-gray-300 text-sm">Se enviará un email de restablecimiento de contraseña a <strong>{selected.email}</strong>.</p>
            )}

            {mode === 'delete' && (
              <div className="bg-red-900/20 border border-red-800 rounded-lg p-3">
                <p className="text-red-300 text-sm">Esta acción es irreversible. El usuario y todos sus datos serán eliminados permanentemente.</p>
              </div>
            )}

            {msg && (
              <div className={`mt-3 p-2 rounded text-sm ${msg.startsWith('Error') ? 'bg-red-900/30 text-red-300' : 'bg-green-900/30 text-green-300'}`}>
                {msg}
              </div>
            )}

            <div className="flex gap-3 mt-5">
              <button onClick={closeModal} disabled={busy}
                className="flex-1 px-4 py-2 bg-gray-700 hover:bg-gray-600 text-white rounded-lg text-sm">
                Cancelar
              </button>
              <button
                onClick={mode === 'balance' ? doBalance : mode === 'role' ? doRole : mode === 'delete' ? doDelete : doReset}
                disabled={busy}
                className={`flex-1 px-4 py-2 rounded-lg text-sm font-medium text-white ${
                  mode === 'delete' ? 'bg-red-600 hover:bg-red-700' :
                  mode === 'balance' ? 'bg-green-600 hover:bg-green-700' :
                  mode === 'role' ? 'bg-purple-600 hover:bg-purple-700' :
                  'bg-blue-600 hover:bg-blue-700'
                } disabled:opacity-50`}>
                {busy ? 'Procesando...' : mode === 'balance' ? 'Aplicar' : mode === 'role' ? 'Cambiar' : mode === 'delete' ? 'Eliminar' : 'Enviar email'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
