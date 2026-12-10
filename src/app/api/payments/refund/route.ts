/**
 * POST /api/payments/refund
 *
 * DESHABILITADO para usuarios (revisión 10 dic 2026). La versión anterior permitía que cualquier
 * usuario devolviera su propio pago: primero ejecutaba la devolución en el proveedor y DESPUÉS
 * comprobaba el saldo, así que se podía cargar, gastar los kWh y recuperar el dinero; además dos
 * solicitudes simultáneas podían devolver el mismo pago dos veces.
 * Las devoluciones se hacen a mano desde el panel (ajuste de saldo) y en el proveedor.
 * La lógica sigue en lib/use-cases/refund-payment.use-case.ts para reactivarla como ruta admin.
 */

import { NextResponse } from 'next/server'

export async function POST() {
  return NextResponse.json(
    { error: 'Las devoluciones las gestiona el equipo de recargat. Escríbenos para solicitarla.' },
    { status: 403 }
  )
}
