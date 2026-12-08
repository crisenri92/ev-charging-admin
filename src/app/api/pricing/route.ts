import { NextResponse } from 'next/server'
import { getCurrentPrice } from '@/lib/pricing'
import { PRICE_PER_KWH } from '@/lib/billing'

export async function GET() {
  try {
    const result = await getCurrentPrice(process.env.SUPABASE_SERVICE_ROLE_KEY!)
    return NextResponse.json(result)
  } catch {
    return NextResponse.json({ price: PRICE_PER_KWH, ruleName: 'Tarifa única' })
  }
}
