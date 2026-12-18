/** Empty categories are explicit removals, not an absent/unloaded cart. */
export function withSalesCart<T extends Record<string, any>>(snapshot: T, category: string, lines: any[]): T {
  return { ...snapshot, salesCarts: { ...snapshot.salesCarts, [category]: lines } };
}

export function withoutSalesLine<T extends Record<string, any>>(snapshot: T, category: string, index: number): T {
  const lines = snapshot.salesCarts?.[category];
  const cart = Array.isArray(lines) ? lines : [];
  const removed = cart[index];
  let remaining = cart.filter((_, i) => i !== index);
  // Stampa e progettazione 3D sono due voci dello stesso lavoro. I dati della
  // riga rimasta devono rappresentare la cancellazione anche alla riapertura.
  if (category === "stampa3d" && removed) {
    const jobId = removed.lavoro3d?.id || String(removed.id || "").replace(/-prog$/, "");
    const design = removed.id === `${jobId}-prog`;
    remaining = remaining.map(line => {
      if (line.id !== jobId && line.id !== `${jobId}-prog`) return line;
      const job = line.lavoro3d || removed.lavoro3d;
      if (!job) return line;
      return { ...line, lavoro3d: design ? { ...job, oreProgettazione: "0" }
        : { ...job, oreStampa: "0", pesoGrammi: "0", costoProgramma: "0", oreFinitura: "0" } };
    });
  }
  return withSalesCart(snapshot, category, remaining);
}

/** Permit an intentionally emptied cart, but never an unloaded skeleton. */
export function isSalesOnlyChange(local: Record<string, any>, remote: Record<string, any>): boolean {
  if (!local.salesCarts || !remote.salesCarts) return false;
  const { salesCarts: _local, ...localRest } = local;
  const { salesCarts: _remote, ...remoteRest } = remote;
  return JSON.stringify(localRest) === JSON.stringify(remoteRest);
}