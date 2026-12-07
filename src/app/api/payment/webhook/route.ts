import { NextRequest, NextResponse } from 'next/server'
import { creditPurchase } from '@/lib/charging/wallet'
import Stripe from 'stripe'
import { createClient } from '@supabase/supabase-js'

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, { apiVersion: '2024-06-20' })
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)

export async function POST(req: NextRequest) {
  const body = await req.text()
  const sig = req.headers.get('stripe-signature') || ''

  let event: Stripe.Event
  try {
    event = stripe.webhooks.constructEvent(body, sig, process.env.STRIPE_WEBHOOK_SECRET!)
  } catch (err: any) {
    console.error('[Webhook] Firma inválida:', err.message)
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 })
  }

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object as Stripe.Checkout.Session
    const meta = session.metadata || {}

    if (meta.type === 'balance_recharge' && meta.userId && meta.amount) {
      // Idempotency check: skip if already processed
      const { data: existingTx } = await supabase
        .from('balance_transactions')
        .select('id')
        .eq('stripe_session_id', session.id)
        .maybeSingle()

      if (existingTx) {
        console.log('[Webhook] Evento ya procesado, ignorando:', session.id)
        return NextResponse.json({ received: true })
      }

      const amount = parseFloat(meta.amount)

      try {
        await creditPurchase(supabase, meta.userId, amount, {
          type: 'recharge',
          description: `Recarga vía Stripe — $${amount}`,
          stripeSessionId: session.id,
        })
      } catch (e) {
        console.error('[Webhook] Error actualizando balance:', e)
        return NextResponse.json({ error: 'DB error' }, { status: 500 })
      }

      console.log(`[Webhook] $${amount} acreditado como kWh a ${meta.userId}`)
    }
  }

  return NextResponse.json({ received: true })
}
