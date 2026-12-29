#!/usr/bin/env node
/**
 * Apre una copia notturna (la cartella di un giorno, scaricata dallo spazio esterno) e prepara il ripristino.
 *
 *   COPIA_PAROLA='la parola della copia' node scripts/copia-notturna-ripristina.mjs cartella/2027-01-15 --controlla
 *   COPIA_PAROLA='la parola della copia' node scripts/copia-notturna-ripristina.mjs cartella/2027-01-15 > ripristino.sql
 *
 * --controlla         apre tutti i file, confronta impronte e conteggi con l'indice e si ferma lì (non scrive niente).
 * --stesso-database   prepara il ripristino DENTRO il database di lavoro: riporta i dati al giorno della copia ma NON tocca
 *                     quello che la copia non contiene — chiavi e password dei servizi, utenti e loro password restano come sono.
 * Senza opzioni scrive su standard output un file .sql, in una sola transazione, per un database NUOVO.
 *
 * Il file .sql va eseguito in un database NUOVO, dopo aver applicato le migrazioni (le tabelle devono già esistere),
 * dal proprietario del database (serve session_replication_role). ATTENZIONE: SVUOTA le tabelle presenti nella copia
 * e le riempie con la copia. Non usarlo sul database di lavoro.
 *
 * Gli utenti di accesso (auth.users, auth.identities) sono nella copia con le password così come le tiene il sistema:
 * in un database nuovo tornano uguali; con --stesso-database non si toccano.
 * Fuori dalla copia, da rimettere a mano: chiavi e password dei servizi (gest_segreti, password delle caselle email,
 * collegamenti bancari, notifiche) e i file dei magazzini (PDF, foto).
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";

const MAGIA = "TFCOPIA1";
const GIRI = 210_000;
const INDICE = "indice.json.gz.tfc";
const [cartella, ...opzioni] = process.argv.slice(2);
const soloControllo = opzioni.includes("--controlla");
const stessoDatabase = opzioni.includes("--stesso-database");
const parola = process.env.COPIA_PAROLA;
const esci = (m) => { console.error(m); process.exit(1); };
if (!cartella || !fs.existsSync(cartella) || !fs.statSync(cartella).isDirectory()) esci("Indica la cartella della copia (quella col nome del giorno).");
if (!parola) esci("Manca la parola della copia: mettila nella variabile COPIA_PAROLA.");

const chiavi = new Map();
function apri(file) {
  const b = fs.readFileSync(file);
  if (b.length < 37 || b.subarray(0, 8).toString() !== MAGIA) throw new Error(`${path.basename(file)}: non è un file della copia notturna.`);
  const sale = b.subarray(8, 24);
  const k = sale.toString("hex");
  if (!chiavi.has(k)) chiavi.set(k, crypto.pbkdf2Sync(parola, sale, GIRI, 32, "sha256"));
  const cifrato = b.subarray(36);
  const d = crypto.createDecipheriv("aes-256-gcm", chiavi.get(k), b.subarray(24, 36));
  d.setAuthTag(cifrato.subarray(cifrato.length - 16));
  let chiaro;
  try { chiaro = Buffer.concat([d.update(cifrato.subarray(0, cifrato.length - 16)), d.final()]); }
  catch { throw new Error(`${path.basename(file)}: parola sbagliata oppure file rovinato.`); }
  return zlib.gunzipSync(chiaro);
}

let indice;
try { indice = JSON.parse(apri(path.join(cartella, INDICE)).toString("utf8")); }
catch (e) { esci(fs.existsSync(path.join(cartella, INDICE)) ? e.message : "Manca l'indice: la copia non è completa (o non è la cartella giusta)."); }
if (indice.formato !== "tecnofra-copia-notturna" || indice.versione !== 1) esci("Formato della copia non riconosciuto.");

const nomeParte = (t, n) => `${t}.${String(n).padStart(4, "0")}.jsonl.gz.tfc`;
// le tabelle sono di «public»; fanno eccezione gli utenti di accesso, che stanno in «auth»
const UTENTI = ["auth.users", "auth.identities"];
const nomeSql = (t) => {
  if (UTENTI.includes(t)) return `auth."${t.slice(5)}"`;
  if (!/^[a-z_][a-z0-9_]*$/.test(t)) esci(`Nome di tabella non ammesso: ${t}`);
  return `public."${t}"`;
};
// nel database di lavoro gli utenti non si toccano: restano quelli che ci sono, con le loro password
const saltata = (t) => stessoDatabase && UTENTI.includes(t);
const tutte = Object.keys(indice.tabelle).sort();
tutte.forEach(nomeSql);
const tabelle = tutte.filter((t) => !saltata(t));
const pubbliche = tabelle.filter((t) => !UTENTI.includes(t));
const utenti = UTENTI.filter((t) => tabelle.includes(t));
const etichetta = `tfc_${crypto.randomBytes(8).toString("hex")}`;
const scrivi = (s) => { if (!soloControllo) process.stdout.write(s); };

scrivi(`-- Ripristino della copia notturna del ${indice.giorno} (creata il ${indice.creata_il}).
-- SVUOTA e riempie ${tabelle.length} tabelle. ${stessoDatabase ? "Nel database di lavoro: tutto torna al giorno della copia; chiavi, utenti e password non vengono toccati." : "Solo in un database NUOVO, dopo le migrazioni."}
\\set ON_ERROR_STOP on
BEGIN;
SET LOCAL session_replication_role = replica;
CREATE FUNCTION pg_temp.carica(_tabella text, _righe jsonb) RETURNS bigint LANGUAGE plpgsql AS $f$
DECLARE _colonne text; _n bigint;
        _schema text := CASE WHEN _tabella LIKE 'auth.%' THEN 'auth' ELSE 'public' END;
        _nome text := CASE WHEN _tabella LIKE 'auth.%' THEN substr(_tabella, 6) ELSE _tabella END;
BEGIN
  SELECT string_agg(format('%I', a.attname), ', ' ORDER BY a.attnum) INTO _colonne
  FROM pg_attribute a WHERE a.attrelid = format('%I.%I', _schema, _nome)::regclass AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = '';
  EXECUTE format('INSERT INTO %I.%I (%s) OVERRIDING SYSTEM VALUE SELECT %s FROM jsonb_populate_recordset(null::%I.%I, $1)', _schema, _nome, _colonne, _colonne, _schema, _nome) USING _righe;
  GET DIAGNOSTICS _n = ROW_COUNT;
  IF _n <> jsonb_array_length(_righe) THEN RAISE EXCEPTION 'Tabella %: caricate % righe su %', _tabella, _n, jsonb_array_length(_righe); END IF;
  RETURN _n;
END $f$;
${stessoDatabase
    // nel database di lavoro si svuotano SOLO le tabelle della copia, una per una: niente CASCADE, che si porterebbe via
    // anche le tabelle collegate rimaste fuori dalla copia (per esempio le password delle caselle email)
    ? pubbliche.map((t) => `DELETE FROM ${nomeSql(t)};`).join("\n")
    // database nuovo: gli utenti si svuotano riga per riga (su quelle tabelle non sempre si può fare TRUNCATE), prima le identità
    : `${[...utenti].reverse().map((t) => `DELETE FROM ${nomeSql(t)};`).join("\n")}\nTRUNCATE ${pubbliche.map(nomeSql).join(", ")} CASCADE;`}
`);

let righe = 0, parti = 0;
const contate = Object.fromEntries(tutte.map((t) => [t, 0]));
const posto = (t) => (UTENTI.includes(t) ? UTENTI.indexOf(t) : UTENTI.length); // prima gli utenti: le altre tabelle li citano
const ordineParti = [...indice.parti].sort((a, b) => posto(a.tabella) - posto(b.tabella));
for (const p of ordineParti) {
  const chiaro = apri(path.join(cartella, nomeParte(p.tabella, p.n)));
  if (crypto.createHash("sha256").update(chiaro).digest("hex") !== p.impronta) esci(`${nomeParte(p.tabella, p.n)}: il contenuto non corrisponde all'impronta dell'indice.`);
  const linee = chiaro.toString("utf8").split("\n").filter(Boolean);
  if (linee.length !== p.righe) esci(`${nomeParte(p.tabella, p.n)}: ${linee.length} righe, l'indice ne dichiara ${p.righe}.`);
  const corpo = `[${linee.join(",")}]`;
  if (corpo.includes(`$${etichetta}$`)) esci("Riprova: l'etichetta scelta a caso compare nei dati.");
  if (!saltata(p.tabella)) scrivi(`SELECT pg_temp.carica('${p.tabella}', $${etichetta}$${corpo}$${etichetta}$::jsonb);\n`);
  contate[p.tabella] += linee.length; righe += linee.length; parti += 1;
}
for (const t of tutte) if (contate[t] !== indice.tabelle[t]) esci(`Tabella ${t}: ${contate[t]} righe nei file, ${indice.tabelle[t]} nell'indice.`);

scrivi(`-- i contatori ripartono dopo l'ultimo valore caricato
DO $d$
DECLARE r record; _max bigint;
BEGIN
  FOR r IN
    SELECT c.relname AS tabella, a.attname AS colonna, pg_get_serial_sequence(format('public.%I', c.relname), a.attname) AS seq
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    WHERE n.nspname = 'public' AND c.relname = ANY (ARRAY[${pubbliche.map((t) => `'${t}'`).join(", ")}])
  LOOP
    IF r.seq IS NOT NULL THEN
      EXECUTE format('SELECT max(%I) FROM public.%I', r.colonna, r.tabella) INTO _max;
      IF _max IS NOT NULL THEN PERFORM setval(r.seq, _max); END IF;
    END IF;
  END LOOP;
END $d$;
COMMIT;
`);
console.error(`Copia del ${indice.giorno}: ${tabelle.length} tabelle, ${righe} righe in ${parti} file. ${soloControllo ? "Tutto integro." : "File di ripristino scritto."}`);
