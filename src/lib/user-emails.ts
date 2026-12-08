import type { SupabaseClient } from '@supabase/supabase-js'

/** Mapa user_id -> email (requiere cliente con service role). */
export async function getUserEmails(db: SupabaseClient): Promise<Map<string, string>> {
  const map = new Map<string, string>()
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 })
    if (error || !data?.users?.length) break
    for (const u of data.users) if (u.email) map.set(u.id, u.email)
    if (data.users.length < 1000) break
  }
  return map
}
