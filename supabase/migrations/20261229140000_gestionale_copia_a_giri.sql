-- Copia notturna: il pianificatore la porta avanti un giro al minuto, invece di affidarsi a un lavoro lasciato
-- «in sottofondo» dalla funzione (che la piattaforma può fermare senza dire niente).
-- Cambia solo la funzione gest_copia_avvia; il lavoro pianificato «gestionale-copia-notturna» passa da ogni ora a ogni minuto.
CREATE OR REPLACE FUNCTION public.gest_copia_avvia() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.gest_copia_automatica%ROWTYPE;
        adesso TIMESTAMP := now() AT TIME ZONE 'Europe/Rome';
        giro TEXT := to_char(adesso, 'YYYY-MM-DD');
        _in_corso BOOLEAN;
        _avvia BOOLEAN;
BEGIN
  SELECT * INTO c FROM public.gest_copia_automatica WHERE id FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  _in_corso := EXISTS (SELECT 1 FROM public.gest_copie_notturne WHERE stato = 'in_corso');
  -- una copia nuova parte solo se accesa, alle 2 di notte italiane, una volta al giorno
  _avvia := c.attivo AND extract(hour FROM adesso) = 2 AND c.ultimo_giro IS DISTINCT FROM giro;
  IF NOT _in_corso AND NOT _avvia THEN RETURN; END IF;
  PERFORM net.http_post(
    url := c.indirizzo,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || c.chiave_pubblica, 'apikey', c.chiave_pubblica, 'x-gest-copia-parola', c.parola),
    body := jsonb_build_object('azione', 'automatico', 'avvia', _avvia AND NOT _in_corso),
    timeout_milliseconds := 55000);
  IF _avvia AND NOT _in_corso THEN
    UPDATE public.gest_copia_automatica SET ultimo_giro = giro WHERE id;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.gest_copia_avvia() FROM PUBLIC, anon, authenticated;
