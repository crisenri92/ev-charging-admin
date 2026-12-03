import { NextRequest, NextResponse } from 'next/server'

const CSMS = process.env.OCPP_SERVER_URL || ''
const SECRET = process.env.OCPP_API_SECRET || 'admin'

export async function GET() {
  if (!CSMS) return NextResponse.json({ error: 'OCPP_SERVER_URL not set' }, { status: 500 })
  try {
    // Try /api/chargers first (backward compat), then /chargers
    let res = await fetch(`${CSMS}/api/chargers`, {
      cache: 'no-store',
      headers: { 'x-api-secret': SECRET },
    })
    if (!res.ok) {
      res = await fetch(`${CSMS}/chargers`, {
        cache: 'no-store',
        headers: { 'x-api-secret': SECRET },
      })
    }
    const data = await res.json()
    // Normalize: if data has a chargers array, return that; else return data
    return NextResponse.json(Array.isArray(data) ? data : (data.chargers ?? data))
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : 'Unknown error'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  if (!CSMS) return NextResponse.json({ error: 'OCPP_SERVER_URL not set' }, { status: 500 })
  const body = await req.json()
  const { chargerId, action, payload } = body

  const knownActions: Record<string, string> = {
    'remote-start': '/remote-start',
    'remote-stop': '/remote-stop',
    'reset': '/reset',
    'unlock': '/unlock',
    'get-configuration': '/get-configuration',
    'change-configuration': '/change-configuration',
  }

  const path = knownActions[action]
  if (!path) return NextResponse.json({ error: `Unknown action: ${action}` }, { status: 400 })

  try {
    const res = await fetch(`${CSMS}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-secret': SECRET,
      },
      body: JSON.stringify({ chargerId, ...(payload || {}) }),
    })
    const data = await res.json().catch(() => ({}))
    return NextResponse.json({ ok: res.ok, status: res.status, data })
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : 'Unknown error'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
