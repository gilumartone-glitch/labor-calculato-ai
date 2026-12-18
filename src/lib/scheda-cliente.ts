/**
 * Il cliente scelto sulla scheda di Progettazione. Vive nello stato della scheda
 * (chiave `cliente`), accanto ai carrelli di Vendite: così segue la scheda fra dispositivi,
 * condivisioni e versioni, e lo ritrovano il preventivo del Gestionale e l'invio al Flow.
 * È sempre un cliente dell'unico archivio del Gestionale: qui restano solo id e nome.
 */
export type ClienteScheda = { id: string; nome: string };

const STATE_KEY = "officina:state";

/** Il cliente scritto in uno stato di scheda, se è valido. */
export const clienteDaStato = (stato: unknown): ClienteScheda | null => {
  const c = (stato as { cliente?: unknown } | null)?.cliente as { id?: unknown; nome?: unknown } | undefined;
  if (!c || typeof c.id !== "string" || typeof c.nome !== "string") return null;
  const id = c.id.trim(); const nome = c.nome.trim();
  return id && nome ? { id, nome } : null;
};

/** Lo stesso stato con il cliente messo (o tolto, con null). Non tocca il resto. */
export const statoConCliente = <T extends Record<string, unknown>>(stato: T, cliente: ClienteScheda | null): T => {
  const { cliente: _vecchio, ...resto } = stato as Record<string, unknown>;
  return (cliente ? { ...resto, cliente: { id: cliente.id, nome: cliente.nome } } : resto) as T;
};

const leggiStato = (): Record<string, unknown> => {
  try {
    const stato = JSON.parse(localStorage.getItem(STATE_KEY) || "null");
    return stato && typeof stato === "object" ? stato : {};
  } catch { return {}; }
};

/** Il cliente della scheda aperta in questo momento. */
export const leggiClienteScheda = (): ClienteScheda | null => clienteDaStato(leggiStato());

/** Mette il cliente sulla scheda aperta e avvisa la barra delle schede, che la salva. */
export const scriviClienteScheda = (cliente: ClienteScheda | null): void => {
  try {
    const stato = statoConCliente(leggiStato(), cliente);
    if (Object.keys(stato).length > 0) localStorage.setItem(STATE_KEY, JSON.stringify(stato));
    else localStorage.removeItem(STATE_KEY);
    window.dispatchEvent(new Event("officina:draft-state-changed"));
  } catch { /* archivio del browser non disponibile: il cliente resta solo a schermo */ }
};
