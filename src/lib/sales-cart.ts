/** Empty categories are explicit removals, not an absent/unloaded cart. */
export function withSalesCart<T extends Record<string, any>>(snapshot: T, category: string, lines: any[]): T {
  return { ...snapshot, salesCarts: { ...snapshot.salesCarts, [category]: lines } };
}

export function withoutSalesLine<T extends Record<string, any>>(snapshot: T, category: string, index: number): T {
  const lines = snapshot.salesCarts?.[category];
  return withSalesCart(snapshot, category, (Array.isArray(lines) ? lines : []).filter((_, i) => i !== index));
}

/** Permit an intentionally emptied cart, but never an unloaded skeleton. */
export function isSalesOnlyChange(local: Record<string, any>, remote: Record<string, any>): boolean {
  if (!local.salesCarts || !remote.salesCarts) return false;
  const { salesCarts: _local, ...localRest } = local;
  const { salesCarts: _remote, ...remoteRest } = remote;
  return JSON.stringify(localRest) === JSON.stringify(remoteRest);
}