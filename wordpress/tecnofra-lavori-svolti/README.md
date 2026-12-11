# Galleria «Lavori svolti» su tecnofra.it

Copia di riferimento di quanto installato sul sito WordPress (non viene eseguita dal Lab).

- `tecnofra-lavori-svolti.php` — plugin (caricato via SFTP in `wp-content/plugins/tecnofra-lavori-svolti/`): shortcode `[tecnofra_lavori]`, legge `lavori_pubblici()` lato server (cache 10 min) e richiama lo script.
- `galleria.js` — script della galleria, nello snippet WPCode n. 28060 (tipo JS, inserimento «shortcode»). Dopo una modifica qui va ricopiato nello snippet.
- Pagina «In Scena»: galleria completa. Home: vetrina di 6 lavori, attivata mettendo lo shortcode in una colonna WPBakery con classe `tfl-vista-home`.
