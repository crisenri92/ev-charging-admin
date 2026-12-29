import { NextRequest, NextResponse } from 'next/server'
import * as Sentry from '@sentry/nextjs'
import { creditPurchase } from '@/lib/charging/wallet'
import { supabaseAdmin } from '@/lib/supabase'
import { createClient } from '@supabase/supabase-js'
import { analyzeReceipt } from '@/lib/analyze-receipt'
import { normalizeReference } from '@/lib/ecuador-business-days'
import { receiptPath, downloadReceipt } from '@/lib/receipts'

export const runtime = 'nodejs'

export async function POST(req: NextRequest) {
  // Auth: Bearer token del usuario móvil
  const authHeader = req.headers.get('authorization')
  if (!authHeader?.startsWith('Bearer ')) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const token = authHeader.substring(7)

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
  const { data: { user }, error: authError } = await supabase.auth.getUser(token)
  if (authError || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const body = await req.json()
  const { amount, reference_number, receipt_url } = body
  // manual: la lectura automática falló y el usuario escribió el monto. Nunca se auto-aprueba.
  const manual = body.manual === true

  if (!amount || typeof amount !== 'number' || amount <= 0 || amount > 10000) {
    return NextResponse.json({ error: 'No se pudo leer el monto del comprobante. Intenta con una imagen más clara.' }, { status: 400 })
  }
  // El comprobante es obligatorio y debe estar en la carpeta del propio usuario en Storage.
  const path = receiptPath(receipt_url)
  if (!path || !path.startsWith(`${user.id}/`) || path.includes('..')) {
    return NextResponse.json({ error: 'Sube la imagen del comprobante desde la app.' }, { status: 400 })
  }

  const db = supabaseAdmin()

  // Un número de comprobante solo puede usarse una vez (pendiente o aprobado)
  const refNorm = normalizeReference(reference_number)
  if (refNorm) {
    const { data: dup } = await db
      .from('transfer_requests')
      .select('id')
      .eq('reference_number', refNorm)
      .in('status', ['pending', 'approved'])
      .limit(1)
    if (dup && dup.length > 0) {
      return NextResponse.json({ error: 'Este comprobante ya fue registrado anteriormente.' }, { status: 409 })
    }
  }

  // Create the transfer request as pending initially
  const { data: tr, error: insertErr } = await db
    .from('transfer_requests')
    .insert({
      user_id: user.id,
      amount,
      currency: 'USD',
      reference_number: refNorm ?? (reference_number || null),
      receipt_url: path,
      status: 'pending',
    })
    .select()
    .single()

  if (insertErr) {
    console.error('[TransferRequest] Insert error:', insertErr)
    return NextResponse.json({ error: 'Failed to create transfer request' }, { status: 500 })
  }

  // Auto-analyze receipt if provided
  let analysis = null
  let duplicate = false
  {
    try {
      analysis = await analyzeReceipt(await downloadReceipt(db, path), amount)
      console.log(`[TransferRequest] Análisis IA: ${analysis.auto_decision} (confidence: ${analysis.confidence})`)

      // Si la IA detecta un número de comprobante que ya existe en otra solicitud, no se acredita
      const detectedRef = normalizeReference(analysis.reference_detected)
      if (detectedRef && detectedRef !== refNorm) {
        const { data: dup2 } = await db
          .from('transfer_requests')
          .select('id')
          .eq('reference_number', detectedRef)
          .in('status', ['pending', 'approved'])
          .neq('id', tr.id)
          .limit(1)
        if (dup2 && dup2.length > 0) {
          duplicate = true
          analysis = { ...analysis, auto_decision: 'rejected', reason: `Comprobante duplicado (ref ${detectedRef} ya registrada)` }
        } else if (!refNorm || manual) {
          // Sin número, o escrito a mano: vale el que se lee en la imagen (evita registrar uno mal tecleado)
          await db.from('transfer_requests').update({ reference_number: detectedRef }).eq('id', tr.id)
        }
      }

      // Datos escritos a mano: siempre decide una persona (salvo duplicado, que no se acredita)
      if (manual && !duplicate) {
        analysis = { ...analysis, auto_decision: 'pending', reason: `Monto escrito por el usuario; verificar contra la imagen. ${analysis.reason}` }
      }

      // Apply automatic decision
      if (analysis.auto_decision === 'approved') {
        // 1. Reclamar la solicitud (pending -> approved) ANTES de acreditar. Mientras la IA analiza,
        //    la solicitud ya se ve como pendiente en el panel: si el admin la aprobó en ese lapso,
        //    este update no toca filas y no se acredita dos veces.
        const { data: claimed } = await db
          .from('transfer_requests')
          .update({
            status: 'approved',
            admin_notes: `Auto-aprobado por IA. Banco: ${analysis.bank_detected || 'N/A'}. Confianza: ${Math.round(analysis.confidence * 100)}%. ${analysis.reason}`,
            updated_at: new Date().toISOString(),
          })
          .eq('id', tr.id)
          .eq('status', 'pending')
          .select('id')

        if (claimed && claimed.length > 0) {
          // 2. Acreditar energía. Si falla, se devuelve a revisión manual (no queda aprobada sin saldo).
          try {
            await creditPurchase(db, user.id, Number(amount), {
              type: 'recharge', // CHECK de la BD solo admite recharge|charge_deduction|manual_adjustment|refund
              description: `Transferencia aprobada automáticamente — banco: ${analysis.bank_detected || 'N/A'}`,
            })
          } catch (creditErr) {
            Sentry.captureException(creditErr, { tags: { feature: 'transfer-receipt', step: 'credit' } })
            await db.from('transfer_requests')
              .update({ status: 'pending', admin_notes: `Revisión manual: la IA aprobó pero falló la acreditación (${String(creditErr).slice(0, 150)})` })
              .eq('id', tr.id)
            analysis = { ...analysis, auto_decision: 'pending' }
          }
        } else {
          analysis = { ...analysis, auto_decision: 'pending' }
        }

      } else if (analysis.auto_decision === 'rejected') {
        await db
          .from('transfer_requests')
          .update({
            status: 'rejected',
            admin_notes: `Auto-rechazado por IA. Razón: ${analysis.reason}`,
            updated_at: new Date().toISOString(),
          })
          .eq('id', tr.id)
      } else {
        // Revisión manual: guardar el motivo para que el admin sepa qué revisar
        await db
          .from('transfer_requests')
          .update({
            admin_notes: `Revisión manual. Banco: ${analysis.bank_detected || 'N/A'}. Beneficiario: ${analysis.beneficiary_ok ? 'OK' : 'NO verificado'} (cuenta ${analysis.beneficiary_account_detected ?? 'N/A'}, nombre ${analysis.beneficiary_name_detected ?? 'N/A'}). Confianza: ${Math.round(analysis.confidence * 100)}%. ${analysis.reason}`,
          })
          .eq('id', tr.id)
      }

    } catch (analysisErr: any) {
      // If analysis fails, keep request as pending for manual review
      console.error('[TransferRequest] Error en análisis IA:', analysisErr.message)
      Sentry.captureException(analysisErr, { tags: { feature: 'transfer-receipt' } })
      await db
        .from('transfer_requests')
        .update({ admin_notes: `Revisión manual: ${manual ? 'monto escrito por el usuario; ' : ''}el análisis automático falló (${String(analysisErr?.message ?? analysisErr).slice(0, 200)})` })
        .eq('id', tr.id)
    }
  }

  // Return result
  const finalStatus = analysis?.auto_decision === 'approved' ? 'approved'
    : analysis?.auto_decision === 'rejected' ? 'rejected'
    : 'pending'

  return NextResponse.json({
    success: true,
    transfer_request: { ...tr, status: finalStatus },
    analysis: analysis ? {
      auto_decision: analysis.auto_decision,
      confidence: analysis.confidence,
      bank_detected: analysis.bank_detected,
      reason: analysis.reason,
    } : null,
  }, { status: 201 })
}

export async function GET(req: NextRequest) {
  const authHeader = req.headers.get('authorization')
  if (!authHeader?.startsWith('Bearer ')) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const token = authHeader.substring(7)

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
  const { data: { user }, error: authError } = await supabase.auth.getUser(token)
  if (authError || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const db = supabaseAdmin()
  const { data, error } = await db
    .from('transfer_requests')
    .select('id, amount, currency, reference_number, status, admin_notes, created_at, updated_at')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
    .limit(20)

  if (error) {
    return NextResponse.json({ error: 'Failed to fetch transfer requests' }, { status: 500 })
  }

  return NextResponse.json({ transfer_requests: data })
}
