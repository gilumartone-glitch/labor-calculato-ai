/** New operations always use the supported provider; legacy sends keep their original provider. */
export const intermediarioAttivo = (_precedente?: unknown): "openapi" => "openapi";

export const intermediarioDellInvio = (idEsterno: string): "aruba" | "openapi" =>
  /\.(xml|p7m)$/i.test(idEsterno) ? "aruba" : "openapi";