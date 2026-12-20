// Franja visible en todo el panel y la app cuando NO es producción, para no confundir ambientes.
export default function EnvBanner() {
  const env = process.env.NEXT_PUBLIC_APP_ENV || 'production'
  if (['production', 'prod', 'main'].includes(env)) return null
  return (
    <div
      role="status"
      className="fixed top-0 inset-x-0 z-[9999] bg-amber-400 text-black text-center text-xs font-bold py-1 pointer-events-none"
    >
      AMBIENTE DE PRUEBAS ({env.toUpperCase()}) · los datos y cobros no son reales
    </div>
  )
}
