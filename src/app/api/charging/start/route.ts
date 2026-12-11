/**
 * POST /api/charging/start
 * Inicia una sesión de carga.
 * Acepta Bearer token (móvil) o cookies de sesión (web).
 */

import { NextRequest, NextResponse } from 'next/server'
import { kwhToEstimatedMinutes, CHARGER_POWER_KW } from '@/lib/billing'
import { requireAuth, supabaseAdmin, apiError } from '@/lib/api-helpers'
import { getCurrentPrice } from '@/lib/pricing'
import { getPaymentRepository } from '@/lib/database/payment-repository'

/** Verifica auth por Bearer token (móvil) o cookies (web). */
async function getAuthUser(req: NextRequest) {
  const authHeader = req.headers.get('authorization')
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice(7)
    const admin = supabaseAdmin()
    const { data: { user }, error } = await admin.auth.getUser(token)
    if (error || !user) throw apiError('No autorizado', 401)
    return user
  }
  const { user } = await requireAuth()
  return user
}

/** Envía RemoteStartTransaction al servidor OCPP (ev-charging-csms). Lanza si el cargador no acepta. */
async function sendRemoteStart(chargerId: string, idTag: string, connectorId: number): Promise<void> {
  const ocppServerUrl = process.env.OCPP_SERVER_URL
  if (!ocppServerUrl) {
    console.warn('[Charging Start] OCPP_SERVER_URL not set – skipping RemoteStart')
    return
  }
  const res = await fetch(`${ocppServerUrl}/api/admin/chargers/${chargerId}/remote-start`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${process.env.OCPP_API_SECRET || 'ev-admin-2024'}`,
    },
    body: JSON.stringify({ connectorId, idTag: idTag.substring(0, 20) }),
    // El CSMS espera hasta 30 s la respuesta del cargador
    signal: AbortSignal.timeout(35000),
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    // 404 = cargador no conectado al CSMS
    const errorCode = res.status === 404 ? 'charger_not_connected' : (body.error || 'ocpp_error')
    throw Object.assign(new Error(errorCode), { body, status: res.status })
  }
  // OCPP 1.6: el cargador responde Accepted o Rejected (HTTP 200 en ambos casos)
  const body = await res.json().catch(() => ({}))
  if (body?.status && body.status !== 'Accepted') {
    throw Object.assign(new Error('charger_rejected'), { body, status: 409 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const { chargerId, durationMinutes, connectorId: rawConnector } = await req.json()
    const user = await getAuthUser(req)
    if (!chargerId || typeof chargerId !== 'string') {
      return NextResponse.json({ error: 'charger_not_found', message: 'Cargador no encontrado.' }, { status: 404 })
    }
    const supabase = supabaseAdmin()

    // Validar que el usuario no tenga ya una sesión activa
    const { data: existingSession } = await supabase
      .from('charging_sessions')
      .select('id, charger_id, charger_name')
      .eq('user_id', user.id)
      .eq('status', 'active')
      .is('ended_at', null)
      .maybeSingle()

    if (existingSession) {
      return NextResponse.json(
        {
          error: 'active_session_exists',
          message: 'Ya tienes una sesión de carga activa. Detén la carga actual antes de iniciar una nueva.',
          sessionId: existingSession.id,
          activeChargerId: existingSession.charger_id,
          activeChargerName: existingSession.charger_name,
        },
        { status: 409 }
      )
    }

    const repo = getPaymentRepository()
    const authorization = await repo.findActiveAuthorization(user.id, chargerId)

    let paymentMethod = 'wallet'
    let balance = 0

    if (authorization) {
      console.log('[Charging Start] Using payment authorization:', authorization.id)
      paymentMethod = authorization.provider
      await repo.useAuthorization(authorization.id, '')
    } else {
      const { data: balanceRow } = await supabase
        .from('user_balances')
        .select('kwh_balance')
        .eq('user_id', user.id)
        .single()

      // balance = saldo de energía en kWh
      balance = Number(balanceRow?.kwh_balance || 0)
      if (balance <= 0) {
        return NextResponse.json({ error: 'insufficient_balance', kwhBalance: balance }, { status: 402 })
      }
    }

    const { data: charger } = await supabase
      .from('chargers')
      .select('*')
      .eq('id', chargerId)
      .maybeSingle()
    if (!charger) {
      return NextResponse.json({ error: 'charger_not_found', message: 'Cargador no encontrado.' }, { status: 404 })
    }

    // Conector: 1 por defecto; en cargadores de varios conectores la app envía el elegido
    const connectorCount = Math.max(1, Number(charger.connector_count) || 1)
    const connectorId = rawConnector == null ? 1 : Number(rawConnector)
    if (!Number.isInteger(connectorId) || connectorId < 1 || connectorId > connectorCount) {
      return NextResponse.json({ error: 'invalid_connector', message: 'Conector inválido.' }, { status: 400 })
    }

    const { price: dynamicPrice, ruleName } = await getCurrentPrice(process.env.SUPABASE_SERVICE_ROLE_KEY!)
    const pricePerKwh = dynamicPrice || charger?.price_per_kwh || 0.15

    // Calcular expires_at si se proporcionó duración
    const now = new Date()
    // Corte principal: el CSMS detiene la carga cuando los kWh MEDIDOS alcanzan el saldo (MeterValues).
    // Corte de respaldo (cron stop-expired): expires_at = cuándo se agotaría el saldo a la potencia
    // MÁXIMA del cargador (lo más pronto posible); el CSMS lo extiende con cada lectura del medidor.
    // Si el usuario pidió una duración, limit_at la fija y nunca se extiende más allá.
    const maxPowerKw = Number(charger?.max_power_kw) > 0 ? Number(charger.max_power_kw) : CHARGER_POWER_KW
    const requested = durationMinutes && durationMinutes > 0 ? Number(durationMinutes) : null
    const affordable = authorization ? null : kwhToEstimatedMinutes(balance, maxPowerKw)
    const limitMinutes = requested && affordable != null ? Math.min(requested, affordable) : (requested ?? affordable)
    const expiresAt = limitMinutes
      ? new Date(now.getTime() + limitMinutes * 60 * 1000).toISOString()
      : null

    const insertPayload: Record<string, unknown> = {
      user_id: user.id,
      charger_id: chargerId,
      charger_name: charger?.name || chargerId,
      connector_id: connectorId,
      status: 'active',
      started_at: now.toISOString(),
    }
    if (expiresAt) insertPayload.expires_at = expiresAt
    if (requested) insertPayload.limit_at = new Date(now.getTime() + requested * 60 * 1000).toISOString()

    let { data: session, error } = await supabase
      .from('charging_sessions')
      .insert(insertPayload)
      .select()
      .single()
    if (error && 'limit_at' in insertPayload && /limit_at/.test(error.message)) {
      // Migración 20261210_meter_live aún no aplicada
      delete insertPayload.limit_at
      ;({ data: session, error } = await supabase.from('charging_sessions').insert(insertPayload).select().single())
    }

    if (error) {
      // Índice único: ya hay una sesión abierta en este conector
      if ((error as any).code === '23505') {
        return NextResponse.json({
          error: 'charger_busy',
          message: connectorCount > 1 ? `El conector ${connectorId} ya tiene una carga en curso.` : 'El cargador ya tiene una carga en curso.',
        }, { status: 409 })
      }
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    // Enviar RemoteStartTransaction al cargador físico via CSMS
    try {
      await sendRemoteStart(chargerId, user.id, connectorId)
    } catch (ocppErr: any) {
      console.error('[Charging Start] OCPP RemoteStart failed:', ocppErr.message, ocppErr.body)
      // Si el cargador no está conectado al CSMS, revertir y devolver error claro
      if (ocppErr.message === 'charger_rejected') {
        await supabase.from('charging_sessions').delete().eq('id', session.id)
        return NextResponse.json(
          { error: 'charger_rejected', message: 'El cargador rechazó el inicio. Verifica que el cable esté conectado y que el cargador esté disponible.' },
          { status: 409 }
        )
      }
      if (ocppErr.message === 'charger_not_connected' || ocppErr.body?.error === 'charger_not_connected') {
        await supabase.from('charging_sessions').delete().eq('id', session.id)
        return NextResponse.json(
          { error: 'charger_not_connected', message: 'El cargador no está conectado al sistema OCPP. Verifica que esté encendido.' },
          { status: 503 }
        )
      }
      // Sin respuesta del cargador (timeout del CSMS, red, 5xx). Antes la sesión quedaba 'active' durante
      // horas (hasta expires_at) bloqueando el conector y mostrando "cargando" sin carga real.
      // Ahora se elimina: si el cargador sí aceptó tarde, su StartTransaction no encuentra sesión y se
      // rechaza (Invalid), así que nunca carga sin sesión que cobrar. El usuario puede reintentar.
      const { data: removed } = await supabase.from('charging_sessions').delete()
        .eq('id', session.id).is('charging_started_at', null).select('id')
      if (!removed || removed.length === 0) {
        // El cargador alcanzó a iniciar (StartTransaction llegó): la carga sigue normal
        console.warn('[Charging Start] Sin respuesta al RemoteStart pero la carga ya inició: se mantiene')
      } else return NextResponse.json(
        { error: 'charger_no_response', message: 'El cargador no respondió. Verifica que el cable esté conectado e inténtalo de nuevo.' },
        { status: 504 }
      )
    }

    // El estado del cargador lo actualiza el CSMS con cada StatusNotification (por conector). Ya no se
    // marca "Charging" aquí: con varios conectores bloqueaba los demás, y si el cargador nunca arrancaba
    // quedaba "En uso" sin carga.

    if (authorization) {
      await supabase
        .from('charging_authorizations')
        .update({ charging_session_id: session.id })
        .eq('id', authorization.id)
    }

    await supabase
      .from('charger_reservations')
      .update({ status: 'cancelled' })
      .eq('charger_id', chargerId)
      .eq('user_id', user.id)
      .eq('status', 'active')

    return NextResponse.json({
      sessionId: session.id,
      connectorId,
      kwhBalance: balance,
      estimatedMinutes: kwhToEstimatedMinutes(balance, maxPowerKw),
      chargerName: charger?.name,
      pricePerKwh,
      pricingRule: ruleName,
      paymentMethod,
      authorized: !!authorization,
      expiresAt,
    })
  } catch (err: any) {
    console.error('[Charging Start] Error:', err)
    return apiError(err.message || 'Error interno', 500)
  }
}
