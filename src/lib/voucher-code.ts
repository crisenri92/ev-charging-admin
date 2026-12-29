/**
 * Los códigos promocionales son palabras (BIENVENIDA). Un valor con 6 o más dígitos y sin letras
 * es casi seguro el número de un comprobante de transferencia escrito en el campo equivocado.
 */
export function looksLikeReceiptNumber(code: string): boolean {
  const c = code.replace(/[\s.\-]/g, '')
  return /^\d{6,}$/.test(c)
}
