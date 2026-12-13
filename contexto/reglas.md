# Reglas que no se rompen

1. No modificar el código sin una especificación aprobada en `specs/`.
2. Nunca abrir, imprimir ni copiar `.env`, claves ni secretos.
3. Las migraciones SQL se ejecutan a mano en Supabase y solo con aprobación de Leandro. No asumir que ya se aplicaron.
4. El cobro vive en `closeAndBillSession` (`src/lib/charging/close-session.ts`) y todo movimiento de kWh pasa por `adjustKwh` (`src/lib/charging/wallet.ts`). No crear otro camino de cobro.
5. Saldo = `user_balances.kwh_balance`. `balance` (USD) y `minutes_balance` son heredadas. Tarifa única en `PRICE_PER_KWH` (`src/lib/billing.ts`).
6. Los ids de cargador se normalizan como `CHARGER001`.
7. Las rutas `/api` no pasan por el middleware: cada ruta admin verifica el token (`isAdminRequest`).
8. Next.js 16 cambia APIs: leer `node_modules/next/dist/docs/` antes de escribir código.
9. No hay pruebas automáticas. No decir que algo funciona sin probarlo.

## Cómo trabajar
Plan antes de editar, un paso a la vez. Si un documento contradice el código, gana el código: avisar y corregir el documento. Lo no confirmado se marca "por confirmar".
