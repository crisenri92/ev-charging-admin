'use client'
import { useState } from 'react'
import Link from 'next/link'

export default function LoginPage() {
const [email, setEmail] = useState('')
const [password, setPassword] = useState('')
const [error, setError] = useState('')
const [loading, setLoading] = useState(false)

const handleSubmit = async (e: React.FormEvent) => {
e.preventDefault()
setLoading(true)
setError('')
const res = await fetch('/api/login', {
method: 'POST',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify({ email, password }),
})
if (res.ok) {
// Navegación completa (no router.push): el router de Next puede reutilizar
// la redirección /dashboard -> /login que guardó antes de tener la cookie
// admin_token, y el usuario se queda en el login aunque la clave sea correcta.
window.location.assign('/dashboard')
return
}
const d = await res.json().catch(() => ({}))
setError(d.error || (res.status >= 500 ? 'Error del servidor. Intenta de nuevo.' : 'Credenciales incorrectas'))
setLoading(false)
}

return (
<div className="min-h-screen bg-gray-950 flex items-center justify-center p-4">
<div className="bg-gray-900 rounded-2xl shadow-2xl p-8 w-full max-w-sm">
<div className="text-center mb-8">
<span className="text-4xl">⚡</span>
<h1 className="text-2xl font-bold text-white mt-2">EV Admin</h1>
<p className="text-gray-400 text-sm mt-1">Panel de administración</p>
</div>
<form onSubmit={handleSubmit} className="space-y-4">
<div>
<label className="block text-sm font-medium text-gray-300 mb-1">Email</label>
<input type="email" value={email} onChange={e => setEmail(e.target.value)}
className="w-full px-4 py-3 bg-gray-800 border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
placeholder="admin@empresa.com" required />
</div>
<div>
<label className="block text-sm font-medium text-gray-300 mb-1">Contraseña</label>
<input type="password" value={password} onChange={e => setPassword(e.target.value)}
className="w-full px-4 py-3 bg-gray-800 border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
placeholder="••••••••" required />
</div>
<div className="text-right">
<Link href="/forgot-password" className="text-xs text-blue-400 hover:underline">
¿Olvidaste tu contraseña?
</Link>
</div>
{error && <p className="text-red-400 text-sm">{error}</p>}
<button type="submit" disabled={loading}
className="w-full py-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold rounded-lg transition-colors">
{loading ? 'Ingresando...' : 'Ingresar'}
</button>
</form>
<div className="flex items-center justify-between mt-4 -mx-2">
<Link href="/mobile" className="text-xs text-gray-500 hover:text-gray-300 py-3 px-2">
← Volver al inicio
</Link>
<Link href="/mobile/login" className="text-sm text-blue-400 hover:text-blue-300 font-medium py-3 px-2">
Acceso para usuarios →
</Link>
</div>
</div>
</div>
)
}
