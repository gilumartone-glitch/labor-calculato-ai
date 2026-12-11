/* Tecnofra – Galleria "Lavori svolti". Dati da TecnofraLab › Marketing › Lavori svolti. */
(function () {
  var root = document.getElementById('tfl');
  if (!root || root.getAttribute('data-pronto')) return;
  root.setAttribute('data-pronto', '1');

  var CSS = [
    '.tfl,.tfl-modal{--tfl-acc:#00a3ac;--tfl-ink:#0d1418;--tfl-mute:#6b7880}',
    '.tfl{color:var(--tfl-ink);margin:10px 0 40px}',
    '.tfl *,.tfl-modal *{box-sizing:border-box}',
    '.tfl-hero{position:relative;border-radius:6px;overflow:hidden;background:#0b1114;aspect-ratio:21/9;min-height:340px;margin-bottom:34px;box-shadow:0 20px 50px -25px rgba(0,0,0,.55)}',
    '.tfl-slide{position:absolute;inset:0;opacity:0;transition:opacity .9s ease;cursor:pointer}',
    '.tfl-slide.on{opacity:1;z-index:1}',
    '.tfl-slide img{width:100%;height:100%;object-fit:cover;transform:scale(1.04);transition:transform 7s ease}',
    '.tfl-slide.on img{transform:scale(1)}',
    '.tfl-slide:after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,rgba(6,12,15,.88) 0%,rgba(6,12,15,.55) 38%,rgba(6,12,15,0) 70%),linear-gradient(0deg,rgba(6,12,15,.6),rgba(6,12,15,0) 45%)}',
    '.tfl-hero-testo{position:absolute;left:0;bottom:0;z-index:2;padding:44px 48px;max-width:640px;color:#fff}',
    '.tfl-eyebrow{display:inline-flex;align-items:center;gap:10px;font-size:12px;letter-spacing:.22em;text-transform:uppercase;color:#fff;opacity:.85;margin-bottom:14px}',
    '.tfl-eyebrow:before{content:"";width:34px;height:3px;background:var(--tfl-acc)}',
    '.tfl-hero h2{color:#fff;font-size:clamp(30px,4.2vw,54px);line-height:1.02;margin:0 0 12px;font-weight:800;letter-spacing:-.01em}',
    '.tfl-hero p{color:rgba(255,255,255,.88);font-size:17px;margin:0 0 6px;line-height:1.45}',
    '.tfl-hero .tfl-meta{font-size:13px;opacity:.7;margin-bottom:22px;color:#fff}',
    '.tfl-btn{display:inline-flex;align-items:center;gap:10px;background:var(--tfl-acc);color:#fff!important;border:0;border-radius:3px;padding:13px 22px;font-weight:700;font-size:13px;letter-spacing:.08em;text-transform:uppercase;cursor:pointer;transition:background .2s,transform .2s}',
    '.tfl-btn:hover{background:#008a92;transform:translateY(-1px)}',
    '.tfl-punti{position:absolute;right:30px;bottom:30px;z-index:3;display:flex;gap:8px}',
    '.tfl-punti button{width:30px;height:4px!important;min-height:0!important;min-width:0!important;line-height:0!important;box-shadow:none!important;border:0;padding:0!important;background:rgba(255,255,255,.35);cursor:pointer;border-radius:2px;transition:background .3s,width .3s}',
    '.tfl-punti button.on{background:#fff;width:46px}',
    '.tfl-filtri{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 22px}',
    '.tfl-filtri button{border:1.5px solid #d6dde0;background:#fff;color:var(--tfl-ink);border-radius:40px;padding:8px 18px;font-size:13px;font-weight:600;cursor:pointer;transition:all .2s}',
    '.tfl-filtri button:hover{border-color:var(--tfl-acc);color:var(--tfl-acc)}',
    '.tfl-filtri button{display:inline-flex;align-items:center;gap:8px}.tfl-dot{width:9px;height:9px;border-radius:50%;display:inline-block}',
    '.tfl-filtri button.on{background:var(--tfl-ink);border-color:var(--tfl-ink);color:#fff}',
    '.tfl-griglia{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px}',
    '.tfl-card{position:relative;display:block;border:0;padding:0;margin:0;background:#0b1114;border-radius:5px;overflow:hidden;aspect-ratio:4/3;cursor:pointer;text-align:left;width:100%;opacity:0;transform:translateY(14px);animation:tflIn .6s ease forwards}',
    '.tfl-card.alto{grid-row:span 2;aspect-ratio:auto}',
    '.tfl-card img{width:100%;height:100%;object-fit:cover;display:block;transition:transform .8s cubic-bezier(.2,.7,.2,1)}',
    '.tfl-card:after{content:"";position:absolute;inset:0;background:linear-gradient(0deg,rgba(6,12,15,.9) 0%,rgba(6,12,15,.15) 55%,rgba(6,12,15,0) 75%)}',
    '.tfl-card:hover img,.tfl-card:focus-visible img{transform:scale(1.06)}',
    '.tfl-card-testo{position:absolute;left:0;right:0;bottom:0;z-index:2;padding:18px 20px;color:#fff}',
    '.tfl-card-cat{display:inline-block;font-size:10px;letter-spacing:.16em;text-transform:uppercase;color:#fff;background:#3c434a;padding:4px 8px;border-radius:3px;margin-bottom:8px;font-weight:700}',
    '.tfl-card h3{color:#fff;font-size:21px;line-height:1.15;margin:0;font-weight:800}',
    '.tfl-card-luogo{display:block;color:rgba(255,255,255,.8);font-size:13px;margin-top:5px;line-height:1.3}',
    '.tfl-card-sub{display:block;color:rgba(255,255,255,.82);font-size:13.5px;margin:6px 0 0;line-height:1.4;max-height:0;overflow:hidden;opacity:0;transition:max-height .45s ease,opacity .45s ease}',
    '.tfl-card:hover .tfl-card-sub,.tfl-card:focus-visible .tfl-card-sub{max-height:80px;opacity:1}',
    '.tfl-card-n{position:absolute;top:14px;right:14px;z-index:2;background:rgba(6,12,15,.6);backdrop-filter:blur(6px);color:#fff;font-size:11.5px;font-weight:700;padding:5px 10px;border-radius:30px}',
    '.tfl-card:focus-visible{outline:3px solid var(--tfl-acc);outline-offset:3px}',
    '.tfl-vuoto{text-align:center;color:var(--tfl-mute);padding:40px 0}',
    '@keyframes tflIn{to{opacity:1;transform:none}}',
    '.tfl-modal{position:fixed;inset:0;z-index:100000;display:flex;align-items:center;justify-content:center;font-family:inherit}',
    '.tfl-modal[hidden]{display:none}',
    '.tfl-m-sfondo{position:absolute;inset:0;background:rgba(4,8,10,.94);animation:tflFade .3s ease}',
    '.tfl-m-box{position:relative;z-index:1;display:grid;grid-template-columns:minmax(0,1fr) 360px;width:min(1400px,96vw);height:min(860px,92vh);background:#0b1114;border-radius:6px;overflow:hidden;animation:tflPop .35s cubic-bezier(.2,.8,.2,1)}',
    '.tfl-m-media{position:relative;background:#050a0c;display:flex;align-items:center;justify-content:center;min-height:0}',
    '.tfl-m-foto{width:100%;height:100%;display:flex;align-items:center;justify-content:center}',
    '.tfl-m-foto img{max-width:100%;max-height:100%;object-fit:contain;transition:opacity .25s}',
    '.tfl-m-foto img.carica{opacity:.2}',
    '.tfl-m-nav{position:absolute;top:50%;transform:translateY(-50%);width:52px;height:52px;border-radius:50%;border:0;background:rgba(255,255,255,.12);color:#fff;font-size:34px;line-height:1;cursor:pointer;transition:background .2s;padding:0}',
    '.tfl-m-nav:hover{background:var(--tfl-acc)}',
    '.tfl-m-prev{left:18px}.tfl-m-next{right:18px}',
    '.tfl-m-contatore{position:absolute;left:20px;bottom:16px;color:rgba(255,255,255,.7);font-size:12.5px;letter-spacing:.1em}',
    '.tfl-m-chiudi{position:absolute;top:12px;right:14px;z-index:3;width:42px;height:42px;border:0;border-radius:50%;background:rgba(255,255,255,.1);color:#fff;font-size:28px;line-height:1;cursor:pointer;padding:0}',
    '.tfl-m-chiudi:hover{background:var(--tfl-acc)}',
    '.tfl-m-info{padding:56px 32px 28px;color:#dfe7ea;overflow-y:auto;display:flex;flex-direction:column;border-left:1px solid rgba(255,255,255,.06)}',
    '.tfl-m-cat{align-self:flex-start;font-size:10.5px;letter-spacing:.18em;text-transform:uppercase;color:#fff;font-weight:700;margin-bottom:12px;padding:4px 9px;border-radius:3px}',
    '.tfl-m-cat:empty{display:none}',
    '.tfl-m-anno{grid-column:1/-1;font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:rgba(255,255,255,.6);font-weight:700;margin:6px 0 0}',
    '.tfl-m-titolo{color:#fff;font-size:30px;line-height:1.08;margin:0 0 12px;font-weight:800}',
    '.tfl-m-lav{font-size:16px;line-height:1.5;color:#fff;margin:0 0 20px}',
    '.tfl-m-dati{display:grid;grid-template-columns:auto 1fr;gap:8px 16px;margin:0 0 20px;font-size:13.5px}',
    '.tfl-m-dati dt{color:rgba(255,255,255,.5);text-transform:uppercase;font-size:11px;letter-spacing:.12em;padding-top:2px}',
    '.tfl-m-dati dd{margin:0;color:#fff}',
    '.tfl-m-desc{font-size:14px;line-height:1.65;color:rgba(255,255,255,.78);white-space:pre-line;margin-bottom:22px}',
    '.tfl-m-miniature{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:24px}',
    '.tfl-m-miniature button{border:2px solid transparent;padding:0;border-radius:3px;overflow:hidden;cursor:pointer;aspect-ratio:1;background:#000;opacity:.55;transition:opacity .2s,border-color .2s}',
    '.tfl-m-miniature button.on,.tfl-m-miniature button:hover{opacity:1;border-color:var(--tfl-acc)}',
    '.tfl-m-miniature img{width:100%;height:100%;object-fit:cover;display:block}',
    '.tfl-m-cta{margin-top:auto;display:block;text-align:center;background:var(--tfl-acc)!important;color:#fff!important;text-decoration:none!important;padding:14px;border-radius:3px;font-weight:700;font-size:13px;letter-spacing:.06em;text-transform:uppercase}',
    '.tfl-m-cta:hover{background:#008a92!important}',
    'body.tfl-aperto #wa,body.tfl-aperto .wa__btn_popup,body.tfl-aperto .wa__popup_chat_box{display:none!important}',
    '.tfl-modal{top:0}body.admin-bar .tfl-m-box{max-height:calc(100vh - 60px)}',
    'body.tfl-aperto{overflow:hidden}',
    '@keyframes tflFade{from{opacity:0}}',
    '@keyframes tflPop{from{opacity:0;transform:scale(.97)}}',
    '.tfl.tfl-home{position:relative;overflow:hidden;background:#f3f6f7;color:var(--tfl-ink);border-radius:6px;border-top:4px solid var(--tfl-acc);padding:54px 52px 52px;margin:50px 0}',
    '.tfl-home:before{content:"";position:absolute;width:620px;height:620px;right:-220px;top:-300px;border-radius:50%;background:radial-gradient(circle,rgba(0,163,172,.10),rgba(0,163,172,0) 65%);pointer-events:none}',
    '.tfl-home-testa{position:relative;display:flex;align-items:flex-end;justify-content:space-between;gap:30px;margin:0 0 32px}',
    '.tfl-home-testa h2{color:var(--tfl-ink);font-size:clamp(28px,3.2vw,44px);line-height:1.05;margin:0 0 12px;font-weight:800;letter-spacing:-.01em}',
    '.tfl-home-testa p{color:var(--tfl-mute);font-size:16px;line-height:1.5;margin:0;max-width:560px}',
    '.tfl-home .tfl-eyebrow{opacity:1;color:#007f86;font-weight:700}',
    '.tfl-btn-vuoto{white-space:nowrap;text-decoration:none!important}',
    '.tfl-home .tfl-griglia{position:relative}',
    '.tfl-home .tfl-card{aspect-ratio:4/3;box-shadow:0 18px 40px -24px rgba(13,20,24,.55)}',
    '.tfl-home-piede{display:none;margin-top:24px}',
    // ---- pagina «In Scena»: testi intorno alla galleria (classi tsc-*)
    '.tsc{color:#0d1418}.tsc a:not(.tsc-btn):not(.tsc-scopri){color:#007f86;text-decoration:underline;text-underline-offset:2px}',
    '.tsc-intro{max-width:800px;margin:6px 0 34px}',
    '.tsc-occhiello{display:inline-flex;align-items:center;gap:10px;font-size:12px;letter-spacing:.22em;text-transform:uppercase;color:#007f86;font-weight:700;margin:0 0 14px}',
    '.tsc-occhiello:before{content:"";width:34px;height:3px;background:#00a3ac}',
    '.tsc-intro h2{font-size:clamp(30px,3.6vw,46px);line-height:1.05;font-weight:800;margin:0 0 14px;color:#0d1418;letter-spacing:-.01em}',
    '.tsc-intro p{font-size:17px;line-height:1.6;color:#4a575e;margin:0}',
    '.tsc-sez{margin:72px 0 0}',
    '.tsc-sez>h2,.tsc-cta h2{font-size:clamp(26px,2.8vw,36px);line-height:1.1;font-weight:800;margin:0 0 8px;color:#0d1418}',
    '.tsc-sotto{color:#6b7880;font-size:16px;max-width:720px;margin:0 0 26px}',
    '.tsc-ambiti{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:14px}',
    '.tsc-ambito{position:relative;display:flex;flex-direction:column;background:#f3f6f7;border-radius:6px;border-top:3px solid #00a3ac;padding:22px 20px;transition:background .2s,transform .2s}',
    '.tsc .tsc-scopri{font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#007f86;text-decoration:none!important}',
    '.tsc-scopri:after{content:"";position:absolute;inset:0}',
    '.tsc-ambito:hover{background:#e7f2f3;transform:translateY(-2px)}',
    '.tsc-ambito h3{font-size:18px;font-weight:800;margin:0 0 8px;color:#0d1418}',
    '.tsc-ambito p{font-size:14px;line-height:1.5;color:#4a575e;margin:0 0 16px;flex:1}',
    '.tsc-passi{list-style:none;counter-reset:tsc;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:28px;margin:0;padding:0}',
    '.tsc-passi li{counter-increment:tsc;position:relative;padding:58px 0 0;margin:0;list-style:none}',
    '.tsc-passi li:before{content:"0" counter(tsc);position:absolute;top:0;left:0;font-size:40px;line-height:1;font-weight:800;color:#00a3ac}',
    '.tsc-passi h3{font-size:18px;font-weight:800;margin:0 0 8px;color:#0d1418}',
    '.tsc-passi p{font-size:14.5px;line-height:1.55;color:#4a575e;margin:0}',
    '.tsc-nota{margin:30px 0 0;color:#4a575e;max-width:820px;font-size:15.5px;line-height:1.6}',
    '.tsc-cta{margin:72px 0 24px;background:#f3f6f7;border-top:4px solid #00a3ac;border-radius:6px;padding:44px 48px;display:flex;align-items:center;justify-content:space-between;gap:30px}',
    '.tsc-cta p{margin:0;color:#4a575e;font-size:16px}',
    '.tsc-ig{margin-top:10px!important;font-size:14px!important}',
    '.tsc-bottoni{display:flex;flex-wrap:wrap;gap:10px;flex-shrink:0}',
    '.tsc-btn{display:inline-flex;align-items:center;gap:8px;padding:13px 22px;border-radius:3px;font-weight:700;font-size:13px;letter-spacing:.08em;text-transform:uppercase;text-decoration:none!important;background:#00a3ac;color:#fff!important;border:1.5px solid #00a3ac;transition:background .2s}',
    '.tsc-btn:hover{background:#008a92}',
    '.tsc-btn.vuoto{background:transparent;color:#0d1418!important;border-color:#0d1418}',
    '.tsc-btn.vuoto:hover{background:#0d1418;color:#fff!important}',
    '@media (max-width:1024px){.tsc-ambiti{grid-template-columns:repeat(3,minmax(0,1fr))}.tsc-passi{grid-template-columns:repeat(2,minmax(0,1fr))}.tsc-cta{flex-direction:column;align-items:flex-start;padding:34px 30px}}',
    '@media (max-width:640px){.tsc-ambiti{grid-template-columns:minmax(0,1fr)}.tsc-passi{grid-template-columns:minmax(0,1fr)}.tsc-sez{margin-top:52px}.tsc-cta{padding:28px 22px}.tsc-bottoni{width:100%}.tsc-btn{flex:1;justify-content:center}}',
    // ---- banner «Le Nostre Realizzazioni» in cima alla home: lavori che scorrono uno alla volta
    '.tfl-bs-on .banner-image{background:linear-gradient(165deg,#19434a 0%,#12383f 55%,#0d2d33 100%)}.tfl-bs-on .banner-image img{opacity:0!important}',
    '.tfl-bs{position:absolute;left:14px;right:14px;bottom:14px;height:54%;z-index:3;display:block;overflow:hidden;border-radius:18px;background:#0b1114;text-decoration:none!important;box-shadow:0 14px 30px -14px rgba(0,0,0,.6)}',
    '.tfl-bs-s{position:absolute;inset:0;opacity:0;transition:opacity 1.1s ease}',
    '.tfl-bs-s.on{opacity:1}',
    '.tfl-bs-s img{width:100%;height:100%;object-fit:cover;display:block;transform:scale(1.08);transition:transform 6s linear}',
    '.tfl-bs-s.on img{transform:scale(1)}',
    '.tfl-bs-s:after{content:"";position:absolute;inset:0;background:linear-gradient(0deg,rgba(6,12,15,.85) 0%,rgba(6,12,15,0) 45%)}',
    '.tfl-bs-t{position:absolute;left:18px;right:18px;bottom:16px;z-index:2;color:#fff;font-size:17px;font-weight:800;line-height:1.15}',
    '.tfl-bs-t small{display:block;font-size:10px;letter-spacing:.2em;text-transform:uppercase;color:#7fe3e8;font-weight:700;margin-bottom:5px}',
    '.tfl-bs-t small{display:inline-block;color:#fff!important;padding:3px 7px;border-radius:3px;margin-bottom:6px}',
    '.tfl-bs-l{display:block;font-size:12.5px;font-weight:500;color:rgba(255,255,255,.8);margin-top:4px}',
    '.tfl-bs-p{position:absolute;right:16px;top:16px;z-index:3;display:flex;gap:4px}',
    '.tfl-bs-p i{display:block;width:14px;height:3px;border-radius:2px;background:rgba(255,255,255,.4);transition:background .3s,width .3s}',
    '.tfl-bs-p i.on{background:#fff;width:22px}',
    '@media (max-width:1024px){.tfl.tfl-home{padding:44px 30px 40px}}',
    '@media (max-width:640px){.tfl.tfl-home{padding:36px 0 32px;border-radius:0;margin:30px 0}.tfl-home-testa{padding:0 20px;margin-bottom:22px}.tfl-home-testa .tfl-btn{display:none}.tfl-home .tfl-griglia{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;gap:12px;padding:0 20px 6px;scrollbar-width:none}.tfl-home .tfl-griglia::-webkit-scrollbar{display:none}.tfl-home .tfl-card{flex:0 0 82%;scroll-snap-align:center}.tfl-home-piede{display:block;padding:0 20px}.tfl-home-piede .tfl-btn{width:100%;justify-content:center}}',
    '@media (max-width:1024px){.tfl-griglia{grid-template-columns:repeat(2,minmax(0,1fr))}.tfl-m-box{grid-template-columns:1fr;grid-template-rows:minmax(0,58%) auto;height:94vh}.tfl-m-info{padding:22px 22px 24px;border-left:0}.tfl-m-titolo{font-size:24px}.tfl-m-miniature{grid-template-columns:repeat(6,1fr)}}',
    '@media (max-width:640px){.tfl-hero{aspect-ratio:4/5;min-height:0}.tfl-slide:after{background:linear-gradient(0deg,rgba(6,12,15,.92) 0%,rgba(6,12,15,.35) 55%,rgba(6,12,15,0) 80%)}.tfl-hero-testo{padding:26px 22px 54px}.tfl-hero p{font-size:15px}.tfl-punti{left:22px;right:auto;bottom:24px}.tfl-griglia{grid-template-columns:minmax(0,1fr);gap:14px}.tfl-card.alto{grid-row:auto;aspect-ratio:4/3}.tfl-card-sub{max-height:80px;opacity:1}.tfl-m-box{width:100vw;height:100dvh;border-radius:0}.tfl-m-nav{width:42px;height:42px;font-size:28px}.tfl-m-miniature{grid-template-columns:repeat(5,1fr)}}',
    '@media (prefers-reduced-motion:reduce){.tfl *,.tfl-modal *{animation:none!important;transition:none!important}.tfl-card{opacity:1;transform:none}}'
  ].join('\n');
  var stile = document.createElement('style');
  stile.id = 'tecnofra-lavori-css';
  stile.textContent = CSS;
  document.head.appendChild(stile);

  // ---- utilità DOM (niente HTML in stringhe: i testi sono sempre testo)
  function el(tag, attrs, figli) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else n.setAttribute(k, v === true ? '' : String(v));
    });
    (figli || []).forEach(function (f) { if (f) n.appendChild(typeof f === 'string' ? document.createTextNode(f) : f); });
    return n;
  }
  function svuota(n) { while (n.firstChild) n.removeChild(n.firstChild); }

  var home = !!(root.closest('.tfl-vista-home') || root.getAttribute('data-vista') === 'home');
  var conf = {};
  try { conf = JSON.parse(root.getAttribute('data-conf') || '{}'); } catch (e) {}
  var dati = [];
  try { dati = JSON.parse(root.getAttribute('data-lavori') || '[]'); } catch (e) {}
  var filtro = 'Tutti', heroTimer = null, heroIdx = 0, evidenza = [];
  // Il nome nel link (n=) è quello con cui la foto viene salvata se la si scarica: «titolo-del-lavoro-01.jpg».
  function nomeFile(t) {
    return String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'tecnofra';
  }
  function nomeFoto(p) {
    for (var i = 0; i < dati.length; i++) {
      var fs = dati[i].foto || [];
      for (var k = 0; k < fs.length; k++) if (fs[k].path === p || fs[k].thumb === p) return nomeFile(dati[i].spettacolo || dati[i].slug) + '-' + (k < 9 ? '0' : '') + (k + 1) + '.jpg';
    }
    return '';
  }
  function url(p) {
    var n = nomeFoto(p);
    return conf.img + String(p || '').split('/').map(encodeURIComponent).join('/') + (n ? '&n=' + encodeURIComponent(n) : '');
  }
  function urlMini(f) { return url(f.thumb || f.path); }
  // Colori degli ambiti, come i banner «Per il Teatro / la Tv / il Cinema / gli Eventi» del sito.
  var COLORI = { 'Teatro': '#7a1f1d', 'Televisione': '#0f5837', 'Cinema e set': '#17407a', 'Eventi e fiere': '#a87600', 'Musica e concerti': '#d96a0b', 'Musei & Arte': '#5b3a7a', 'Musei e mostre': '#5b3a7a', 'Altro': '#3c434a' };
  function colore(c) { return COLORI[c] || COLORI.Altro; }
  function annoFoto(f, l) { return typeof f.anno === 'number' ? f.anno : l.anno; }
  function anni(l) {
    var a = [];
    (l.foto || []).forEach(function (f) { var x = annoFoto(f, l); if (x && a.indexOf(x) < 0) a.push(x); });
    if (!a.length && l.anno) a.push(l.anno);
    return a.sort(function (x, y) { return x - y; });
  }
  function etichettaAnni(l) { var a = anni(l); return a.length <= 3 ? a.join(', ') : a[0] + '–' + a[a.length - 1]; }
  function luogoAnni(l) { return [l.luogo, etichettaAnni(l)].filter(Boolean).join(' · '); }
  function meta(l) { return [l.committente, luogoAnni(l)].filter(Boolean).join(' · '); }

  var hero = el('div', { class: 'tfl-hero', hidden: true });
  var filtri = el('div', { class: 'tfl-filtri', role: 'tablist', 'aria-label': 'Filtra i lavori', hidden: true });
  var griglia = el('div', { class: 'tfl-griglia', 'aria-live': 'polite' });
  var vuoto = el('p', { class: 'tfl-vuoto', hidden: true, text: 'Le nostre realizzazioni arriveranno presto.' });
  var PAGINA = conf.pagina || 'https://tecnofra.it/in-scena-realizzazioni-scenografiche/';
  if (home) {
    // Vetrina in home: intestazione, 6 lavori, link alla galleria completa. Niente apertura grande né filtri.
    root.classList.add('tfl-home');
    var tutti = function () { return el('a', { class: 'tfl-btn tfl-btn-vuoto', href: PAGINA, text: 'Vedi tutti i lavori →' }); };
    root.appendChild(el('div', { class: 'tfl-home-testa' }, [
      el('div', null, [
        el('div', { class: 'tfl-eyebrow', text: 'In Scena' }),
        el('h2', { text: 'Le nostre realizzazioni' }),
        el('p', { text: 'Scenografie, fondali e allestimenti per teatro, televisione ed eventi: dal progetto alla messa in scena.' })
      ]),
      tutti()
    ]));
    root.appendChild(griglia);
    root.appendChild(el('div', { class: 'tfl-home-piede' }, [tutti()]));
  } else {
    root.appendChild(hero); root.appendChild(filtri); root.appendChild(griglia); root.appendChild(vuoto);
  }

  // ---- in evidenza
  function mostraHero(i) {
    if (!evidenza.length) return;
    heroIdx = (i + evidenza.length) % evidenza.length;
    var l = evidenza[heroIdx];
    hero.querySelectorAll('.tfl-slide').forEach(function (s, k) { s.classList.toggle('on', k === heroIdx); });
    hero.querySelectorAll('.tfl-punti button').forEach(function (b, k) { b.classList.toggle('on', k === heroIdx); });
    var testo = hero.querySelector('.tfl-hero-testo');
    svuota(testo);
    testo.appendChild(el('div', { class: 'tfl-eyebrow', text: 'In evidenza' + (l.categoria ? ' · ' + l.categoria : '') }));
    testo.appendChild(el('h2', { text: l.spettacolo }));
    if (l.lavorazioni) testo.appendChild(el('p', { text: l.lavorazioni }));
    testo.appendChild(el('div', { class: 'tfl-meta', text: meta(l) }));
    testo.appendChild(el('button', { type: 'button', class: 'tfl-btn', 'data-slug': l.slug }, [
      'Guarda il lavoro · ' + l.foto.length + ' foto ', el('span', { 'aria-hidden': 'true', text: '→' })
    ]));
  }
  function ripartiHero() {
    clearInterval(heroTimer);
    if (evidenza.length > 1) heroTimer = setInterval(function () { mostraHero(heroIdx + 1); }, 6500);
  }
  function renderHero() {
    evidenza = dati.filter(function (l) { return l.in_evidenza; });
    clearInterval(heroTimer);
    svuota(hero);
    if (!evidenza.length) { hero.hidden = true; return; }
    hero.hidden = false;
    evidenza.forEach(function (l, i) {
      hero.appendChild(el('div', { class: 'tfl-slide', 'data-slug': l.slug }, [
        el('img', { src: url(l.foto[0].path), alt: l.spettacolo, loading: i ? 'lazy' : null, fetchpriority: i ? null : 'high' })
      ]));
    });
    hero.appendChild(el('div', { class: 'tfl-hero-testo' }));
    if (evidenza.length > 1) hero.appendChild(el('div', { class: 'tfl-punti' }, evidenza.map(function (_, i) {
      return el('button', { type: 'button', 'aria-label': 'Lavoro ' + (i + 1), 'data-punto': i });
    })));
    mostraHero(0);
    ripartiHero();
  }
  hero.addEventListener('click', function (e) {
    var p = e.target.closest('[data-punto]');
    if (p) { mostraHero(Number(p.getAttribute('data-punto'))); ripartiHero(); return; }
    var s = e.target.closest('[data-slug]');
    if (s) apri(s.getAttribute('data-slug'));
  });

  // ---- filtri
  function renderFiltri() {
    var cats = [];
    dati.forEach(function (l) { if (l.categoria && cats.indexOf(l.categoria) < 0) cats.push(l.categoria); });
    svuota(filtri);
    if (cats.length < 2) { filtri.hidden = true; filtro = 'Tutti'; return; }
    if (filtro !== 'Tutti' && cats.indexOf(filtro) < 0) filtro = 'Tutti';
    filtri.hidden = false;
    ['Tutti'].concat(cats).forEach(function (c) {
      filtri.appendChild(el('button', { type: 'button', role: 'tab', 'aria-selected': String(c === filtro), class: c === filtro ? 'on' : '', 'data-cat': c }, [
        c === 'Tutti' ? null : el('i', { class: 'tfl-dot', style: 'background:' + colore(c), 'aria-hidden': 'true' }), c
      ]));
    });
  }
  filtri.addEventListener('click', function (e) {
    var b = e.target.closest('[data-cat]');
    if (!b) return;
    filtro = b.getAttribute('data-cat');
    renderFiltri(); renderGriglia();
  });

  // ---- griglia
  function renderGriglia() {
    svuota(griglia);
    vuoto.hidden = dati.length > 0;
    if (home) root.hidden = dati.length === 0;
    var elenco = dati.filter(function (l) { return filtro === 'Tutti' || l.categoria === filtro; });
    if (home) elenco = elenco.slice(0, 6);
    elenco.forEach(function (l, i) {
      var f = l.foto[0];
      var alto = !home && f.h > f.w * 1.15;
      var sotto = l.lavorazioni || l.committente || '';
      griglia.appendChild(el('button', {
        type: 'button', class: 'tfl-card' + (alto ? ' alto' : ''), 'data-slug': l.slug,
        style: 'animation-delay:' + Math.min(i * 60, 600) + 'ms', 'aria-label': l.spettacolo + ' — apri le foto'
      }, [
        el('img', { src: urlMini(f), alt: l.spettacolo + (l.lavorazioni ? ' – ' + l.lavorazioni : ''), loading: 'lazy', decoding: 'async', width: f.w || 800, height: f.h || 600 }),
        l.foto.length > 1 ? el('span', { class: 'tfl-card-n', text: l.foto.length + ' foto' }) : null,
        el('span', { class: 'tfl-card-testo' }, [
          l.categoria ? el('span', { class: 'tfl-card-cat', text: l.categoria, style: 'background:' + colore(l.categoria) }) : null,
          el('h3', { text: l.spettacolo }),
          luogoAnni(l) ? el('span', { class: 'tfl-card-luogo', text: luogoAnni(l) }) : null,
          sotto ? el('span', { class: 'tfl-card-sub', text: sotto }) : null
        ])
      ]));
    });
  }
  griglia.addEventListener('click', function (e) {
    var c = e.target.closest('.tfl-card');
    if (c) apri(c.getAttribute('data-slug'));
  });

  // ---- finestra di dettaglio
  var mFoto = el('img', { alt: '' });
  var mCont = el('div', { class: 'tfl-m-contatore' });
  var mPrev = el('button', { class: 'tfl-m-nav tfl-m-prev', type: 'button', 'aria-label': 'Foto precedente', text: '‹' });
  var mNext = el('button', { class: 'tfl-m-nav tfl-m-next', type: 'button', 'aria-label': 'Foto successiva', text: '›' });
  var mChiudi = el('button', { class: 'tfl-m-chiudi', type: 'button', 'aria-label': 'Chiudi', text: '×' });
  var mCat = el('div', { class: 'tfl-m-cat' });
  var mTit = el('h3', { class: 'tfl-m-titolo' });
  var mLav = el('p', { class: 'tfl-m-lav' });
  var mDati = el('dl', { class: 'tfl-m-dati' });
  var mDesc = el('div', { class: 'tfl-m-desc' });
  var mMini = el('div', { class: 'tfl-m-miniature' });
  var mMedia = el('div', { class: 'tfl-m-media' }, [el('div', { class: 'tfl-m-foto' }, [mFoto]), mPrev, mNext, mCont]);
  var modal = el('div', { class: 'tfl-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Dettaglio lavoro', hidden: true }, [
    el('div', { class: 'tfl-m-sfondo', 'data-chiudi': '1' }),
    el('div', { class: 'tfl-m-box' }, [
      mChiudi, mMedia,
      el('aside', { class: 'tfl-m-info' }, [mCat, mTit, mLav, mDati, mDesc, mMini,
        el('a', { class: 'tfl-m-cta', href: conf.contatti || '/contatti/', text: 'Hai un progetto simile? Parliamone' })])
    ])
  ]);
  document.body.appendChild(modal);

  var corrente = null, fIdx = 0, xStart = null, ultimoFocus = null;
  function mostraFoto(i) {
    var fs = corrente.foto;
    fIdx = (i + fs.length) % fs.length;
    var f = fs[fIdx];
    var nuova = new Image();
    mFoto.classList.add('carica');
    nuova.addEventListener('load', function () { mFoto.src = nuova.src; mFoto.classList.remove('carica'); });
    nuova.src = url(f.path);
    mFoto.alt = corrente.spettacolo + ' – foto ' + (fIdx + 1);
    var aF = annoFoto(f, corrente);
    mCont.textContent = (fIdx + 1) + ' / ' + fs.length + (anni(corrente).length > 1 && aF ? ' · ' + aF : '');
    mMini.querySelectorAll('button').forEach(function (b, k) { b.classList.toggle('on', k === fIdx); });
    if (fs[fIdx + 1]) (new Image()).src = url(fs[fIdx + 1].path);
  }
  function apri(slug, senzaHash) {
    var l = dati.filter(function (x) { return x.slug === slug; })[0];
    if (!l) return;
    corrente = l;
    ultimoFocus = document.activeElement;
    mCat.textContent = l.categoria || '';
    mCat.style.background = colore(l.categoria);
    // foto raggruppate per anno, dal più recente
    var gruppiAnni = anni(l).slice().reverse();
    if (gruppiAnni.length > 1) {
      var ordinate = [];
      gruppiAnni.forEach(function (a) { l.foto.forEach(function (f) { if (annoFoto(f, l) === a) ordinate.push(f); }); });
      l.foto.forEach(function (f) { if (ordinate.indexOf(f) < 0) ordinate.push(f); });
      l = Object.assign({}, l, { foto: ordinate });
      corrente = l;
    }
    mTit.textContent = l.spettacolo;
    mLav.textContent = l.lavorazioni || '';
    svuota(mDati);
    [['Committente', l.committente], ['Luogo', l.luogo], [gruppiAnni.length > 1 ? 'Anni' : 'Anno', etichettaAnni(l)]].forEach(function (r) {
      if (!r[1]) return;
      mDati.appendChild(el('dt', { text: r[0] }));
      mDati.appendChild(el('dd', { text: String(r[1]) }));
    });
    mDesc.textContent = l.descrizione || '';
    svuota(mMini);
    var multi = l.foto.length > 1;
    var annoPrec = null;
    if (multi) l.foto.forEach(function (f, k) {
      if (gruppiAnni.length > 1 && annoFoto(f, l) !== annoPrec) {
        annoPrec = annoFoto(f, l);
        mMini.appendChild(el('div', { class: 'tfl-m-anno', text: annoPrec ? String(annoPrec) : 'Altre foto' }));
      }
      mMini.appendChild(el('button', { type: 'button', 'aria-label': 'Foto ' + (k + 1), 'data-foto': k }, [el('img', { src: urlMini(f), alt: '', loading: 'lazy' })]));
    });
    mPrev.hidden = mNext.hidden = mCont.hidden = !multi;
    modal.hidden = false;
    document.body.classList.add('tfl-aperto');
    mostraFoto(0);
    mChiudi.focus();
    if (!senzaHash && history.replaceState) history.replaceState(null, '', '#lavoro-' + l.slug);
  }
  function chiudi() {
    modal.hidden = true;
    document.body.classList.remove('tfl-aperto');
    corrente = null;
    if (history.replaceState) history.replaceState(null, '', location.pathname + location.search);
    if (ultimoFocus && ultimoFocus.focus) ultimoFocus.focus();
  }
  modal.addEventListener('click', function (e) {
    if (e.target.closest('[data-chiudi]') || e.target === mChiudi) return chiudi();
    if (e.target.closest('.tfl-m-prev')) return mostraFoto(fIdx - 1);
    if (e.target.closest('.tfl-m-next')) return mostraFoto(fIdx + 1);
    var m = e.target.closest('[data-foto]');
    if (m) mostraFoto(Number(m.getAttribute('data-foto')));
  });
  document.addEventListener('keydown', function (e) {
    if (modal.hidden) return;
    if (e.key === 'Escape') chiudi();
    else if (e.key === 'ArrowLeft') mostraFoto(fIdx - 1);
    else if (e.key === 'ArrowRight') mostraFoto(fIdx + 1);
  });
  mMedia.addEventListener('touchstart', function (e) { xStart = e.touches[0].clientX; }, { passive: true });
  mMedia.addEventListener('touchend', function (e) {
    if (xStart === null) return;
    var dx = e.changedTouches[0].clientX - xStart;
    xStart = null;
    if (Math.abs(dx) > 45) mostraFoto(fIdx + (dx < 0 ? 1 : -1));
  });

  // ---- banner della home: una foto alla volta, in automatico
  var bsTimer = null;
  function bannerScena() {
    if (!home) return;
    var banner = [].filter.call(document.querySelectorAll('.promo-banner'), function (b) {
      return b.querySelector('a[href*="in-scena-realizzazioni-scenografiche"]') && b.offsetHeight > b.offsetWidth * 1.4;
    })[0];
    if (!banner) return;
    var vecchio = banner.querySelector('.tfl-bs');
    if (vecchio) vecchio.parentNode.removeChild(vecchio);
    clearInterval(bsTimer);
    var lista = dati.slice(0, 10);
    if (!lista.length) return;
    if (getComputedStyle(banner).position === 'static') banner.style.position = 'relative';
    banner.classList.add('tfl-bs-on');
    var box = el('a', { class: 'tfl-bs', href: PAGINA, 'aria-label': 'Le nostre realizzazioni' });
    var slides = lista.map(function (l, i) {
      var f = l.foto[0];
      return el('div', { class: 'tfl-bs-s' + (i ? '' : ' on') }, [
        el('img', { src: i < 2 ? urlMini(f) : null, 'data-src': urlMini(f), alt: l.spettacolo, decoding: 'async' }),
        el('div', { class: 'tfl-bs-t' }, [l.categoria ? el('small', { text: l.categoria, style: 'background:' + colore(l.categoria) }) : null, l.spettacolo,
          luogoAnni(l) ? el('span', { class: 'tfl-bs-l', text: luogoAnni(l) }) : null])
      ]);
    });
    slides.forEach(function (s) { box.appendChild(s); });
    var punti = el('div', { class: 'tfl-bs-p', 'aria-hidden': 'true' }, lista.map(function (_, i) { return el('i', { class: i ? '' : 'on' }); }));
    if (lista.length > 1) box.appendChild(punti);
    var i = 0;
    function vai(n) {
      slides[i].classList.remove('on'); punti.children[i].classList.remove('on');
      i = (n + slides.length) % slides.length;
      [i, (i + 1) % slides.length].forEach(function (k) {
        var im = slides[k].querySelector('img');
        if (!im.getAttribute('src')) im.setAttribute('src', im.getAttribute('data-src'));
      });
      slides[i].classList.add('on'); punti.children[i].classList.add('on');
      box.setAttribute('href', PAGINA + '#lavoro-' + lista[i].slug);
    }
    box.setAttribute('href', PAGINA + '#lavoro-' + lista[0].slug);
    banner.appendChild(box);
    var fermo = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (lista.length > 1 && !fermo) bsTimer = setInterval(function () { if (!document.hidden) vai(i + 1); }, 4000);
  }

  function render() { if (!home) { renderHero(); renderFiltri(); } renderGriglia(); bannerScena(); }
  function daHash() {
    var m = location.hash.match(/^#lavoro-(.+)$/);
    if (m) apri(decodeURIComponent(m[1]), true);
  }
  render();
  daHash();
  window.addEventListener('hashchange', daHash);

  // Dati più recenti (la pagina può arrivare dalla cache del sito).
  if (conf.rpc) {
    fetch(conf.rpc, { method: 'POST', headers: { apikey: conf.anon, Authorization: 'Bearer ' + conf.anon, 'Content-Type': 'application/json' }, body: '{}' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (nuovi) {
        if (!Array.isArray(nuovi)) return;
        var firma = function (a) { return a.map(function (l) { return l.slug + '|' + l.aggiornato; }).join(','); };
        if (firma(nuovi) === firma(dati)) return;
        dati = nuovi;
        if (!corrente) { render(); daHash(); }
      })
      .catch(function () {});
  }
})();
