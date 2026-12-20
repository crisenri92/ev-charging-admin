/**
 * Protección contra mezclar ambientes (se ejecuta en `next build` y `next start` vía next.config.ts).
 *
 * Railway define RAILWAY_ENVIRONMENT_NAME en cada ambiente. Al duplicar producción para crear
 * staging, Railway copia TODAS las variables: hasta que se cambien, staging escribiría en la base
 * de producción, mandaría órdenes al CSMS de producción y enlaces a recargat.app.
 * Fuera de producción, si algo apunta a producción, el build/arranque falla con un mensaje claro.
 *
 * APP_ENV permite forzar el ambiente fuera de Railway (por ejemplo, en local).
 */

export const PROD_SUPABASE_REF = 'gxuqwjeenjxiljdfegqr'
const PROD_NAMES = ['production', 'prod', 'main']
const PROD_HOSTS = ['recargat.app', 'www.recargat.app', 'ev-charging-admin-production.up.railway.app']

export function currentEnv(env = process.env) {
  return (env.APP_ENV || env.RAILWAY_ENVIRONMENT_NAME || 'production').toLowerCase()
}

export function isProduction(env = process.env) {
  return PROD_NAMES.includes(currentEnv(env))
}

function hostOf(url) {
  try { return new URL(url).hostname.toLowerCase() } catch { return '' }
}

export function checkEnvironment(env = process.env) {
  if (isProduction(env)) return []
  const name = currentEnv(env)
  const problems = []
  const supa = [env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_URL].filter(Boolean)
  if (supa.some((u) => u.includes(PROD_SUPABASE_REF))) problems.push('SUPABASE_URL es la de producción')
  for (const key of ['NEXT_PUBLIC_APP_URL', 'NEXT_PUBLIC_SITE_URL']) {
    if (!env[key]) problems.push(`falta ${key} (por defecto apunta a recargat.app)`)
    else if (PROD_HOSTS.includes(hostOf(env[key]))) problems.push(`${key} apunta a producción`)
  }
  if (!env.OCPP_SERVER_URL) problems.push('falta OCPP_SERVER_URL (por defecto apunta al CSMS de producción)')
  else if (/ev-charging-csms-production/i.test(env.OCPP_SERVER_URL)) problems.push('OCPP_SERVER_URL es el CSMS de producción')
  if ((env.STRIPE_SECRET_KEY || '').startsWith('sk_live')) problems.push('STRIPE_SECRET_KEY es una clave live')
  if (env.DEUNA_ENABLED === 'true' || env.NEXT_PUBLIC_DEUNA_ENABLED === 'true') problems.push('DEUNA activado')
  return problems.map((p) => `ambiente "${name}": ${p}`)
}

export function assertSafeEnvironment(env = process.env) {
  const problems = checkEnvironment(env)
  if (problems.length) {
    throw new Error('[ENV-GUARD] Bloqueado para no tocar producción:\n  - ' + problems.join('\n  - '))
  }
}
