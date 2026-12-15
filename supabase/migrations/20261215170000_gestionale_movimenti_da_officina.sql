-- Magazzino unico, ultimo passo: quello che l'officina carica e scarica diventa un movimento
-- del Gestionale.
--
-- L'officina cambia `inventory_items.qty_intera` da molti punti dell'app (carico, fine lavorazione,
-- correzione a mano). Invece di inseguirli uno per uno, lo fa il database: ogni volta che la
-- quantità di un articolo d'officina COLLEGATO a una variante del listino cambia, la differenza
-- viene scritta in `gest_movimenti`. Così la giacenza del Gestionale (somma dei movimenti) segue
-- l'officina senza che nessuno debba ricordarsene.
--
-- Cosa NON fa:
--  * non tocca gli articoli d'officina non collegati (restano com'erano);
--  * non scrive nulla per i tessuti: nel Gestionale si contano a pezze, e un carico senza pezza
--    farebbe dire alla variante metri che nessuna pezza ha;
--  * non scrive nulla se le unità di misura non sono la stessa cosa (pezzi contro metri):
--    la differenza non vorrebbe dire niente;
--  * non cambia nessun dato esistente e non cancella nulla.

-- le sigle con cui la stessa unità viene scritta nei due magazzini
CREATE OR REPLACE FUNCTION public.gest_um_base(_um TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE lower(btrim(replace(coalesce(_um, ''), '.', '')))
    WHEN 'mt' THEN 'm' WHEN 'ml' THEN 'm' WHEN 'metri' THEN 'm' WHEN 'metro' THEN 'm'
    WHEN 'm2' THEN 'mq' WHEN 'm²' THEN 'mq'
    WHEN 'nr' THEN 'pz' WHEN 'n' THEN 'pz' WHEN 'pezzi' THEN 'pz' WHEN 'pezzo' THEN 'pz' WHEN 'cad' THEN 'pz'
    WHEN 'lt' THEN 'l' WHEN 'litri' THEN 'l'
    ELSE lower(btrim(replace(coalesce(_um, ''), '.', '')))
  END;
$$;

-- un articolo d'officina corrisponde a una variante sola: altrimenti non si saprebbe a chi
-- scrivere il movimento
CREATE UNIQUE INDEX IF NOT EXISTS gest_varianti_inventory_item_uno
  ON public.gest_varianti (inventory_item_id)
  WHERE inventory_item_id IS NOT NULL AND archiviato_il IS NULL;

CREATE OR REPLACE FUNCTION public.gest_movimento_da_officina() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _v RECORD;
  _delta NUMERIC;
BEGIN
  _delta := coalesce(NEW.qty_intera, 0) - coalesce(OLD.qty_intera, 0);
  IF _delta = 0 THEN
    RETURN NEW;
  END IF;

  SELECT v.id, a.um, a.categoria INTO _v
  FROM public.gest_varianti v
  JOIN public.gest_articoli a ON a.id = v.articolo_id
  WHERE v.inventory_item_id = NEW.id AND v.archiviato_il IS NULL
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NEW; -- non collegato: l'officina va avanti come prima
  END IF;
  IF _v.categoria = 'tessuto' THEN
    RETURN NEW; -- i tessuti si muovono a pezze, dal Gestionale
  END IF;
  IF public.gest_um_base(_v.um) <> public.gest_um_base(NEW.um) THEN
    RETURN NEW; -- unità diverse: la differenza non è confrontabile
  END IF;

  INSERT INTO public.gest_movimenti (variante_id, tipo, quantita, riferimento_tipo, riferimento_id, nota, utente)
  VALUES (
    _v.id,
    CASE WHEN _delta > 0 THEN 'carico' ELSE 'scarico' END,
    _delta,
    'officina',
    NEW.code,
    'Officina: da ' || trim(to_char(coalesce(OLD.qty_intera, 0), 'FM999999990.###')) || ' a '
      || trim(to_char(coalesce(NEW.qty_intera, 0), 'FM999999990.###')) || ' ' || coalesce(NEW.um, ''),
    auth.uid()
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS gest_movimento_da_officina ON public.inventory_items;
CREATE TRIGGER gest_movimento_da_officina
  AFTER UPDATE OF qty_intera ON public.inventory_items
  FOR EACH ROW
  WHEN (NEW.qty_intera IS DISTINCT FROM OLD.qty_intera)
  EXECUTE FUNCTION public.gest_movimento_da_officina();
