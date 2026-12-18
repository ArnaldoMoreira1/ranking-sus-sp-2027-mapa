'use strict';

/* =========================================================
   Residência CM · SUS-SP 2027
   Tudo roda no navegador. Nada é guardado nem enviado.
   ========================================================= */

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = (n, d = 0) => n == null || Number.isNaN(n) ? 'sem dado' : Number(n).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
const nz = (n) => (n ? nf(n) : '–');
const SEM = 'sem dado';

const D = { H: [], byId: new Map(), cidades: {}, relatos: [], cands: [], muni: null, contorno: null };
const TABS = ['mapa', 'hospitais', 'relatos', 'posicao'];
const GRUPOS = {
  azul: { nome: 'Azul', desc: 'grandes e mais concorridos', ordem: 0 },
  amarelo: { nome: 'Amarelo', desc: 'médios (6 a 17 vagas)', ordem: 1 },
  vermelho: { nome: 'Vermelho', desc: 'pequenos (menos de 6 vagas)', ordem: 2 },
};
const GRANDE_SP = new Set(['São Paulo', 'Guarulhos', 'Osasco', 'Carapicuíba', 'Cotia', 'Itapecerica da Serra', 'Mauá', 'Ferraz de Vasconcelos', 'Mogi das Cruzes']);

/* ---------- regras de negócio ---------- */
function grupo(h) {
  if (h.v >= 18 || /^BP\b/.test(h.n) || /^Santa Casa de Santos/.test(h.n)) return 'azul';
  return h.v >= 6 ? 'amarelo' : 'vermelho';
}
const razao = (h) => (h.v ? h.f / h.v : 0);
function procura(h) {
  const r = razao(h);
  return r >= 3 ? 'Alta' : r >= 1 ? 'Média' : 'Baixa';
}
const tagProcura = (h) => { const p = procura(h); return `<span class="tag ${p === 'Alta' ? 'alta' : p === 'Baixa' ? 'baixa' : ''}">${p}</span>`; };
function aluguel(h) {
  const c = D.cidades[h.ck];
  if (!c) return null;
  if (c.rent != null) return { v: c.rent, fonte: c.src === 'c' ? 'A Corrida dos Bairros' : 'FipeZap', est: false };
  if (c.est != null) return { v: c.est, fonte: `estimativa de 0,6% do preço de venda (R$ ${nf(c.sale)}/m²)`, est: true };
  return null;
}
function residencia(h) {
  const t = h.perf || '';
  const prat = /pr[áa]tic|volume|procedimentos|fluxo|muito PS/i.test(t);
  const teor = /te[óo]ric|acad[êe]mic|universit|escola|aulas|pesquisa|preceptor|ensino/i.test(t);
  if (prat && teor) return 'Prática e teórica';
  if (prat) return 'Prática';
  if (teor) return 'Teórica';
  return SEM;
}
const idhDe = (h) => D.cidades[h.ck]?.idh ?? null;
const relatoDe = (h) => D.relatos.find((r) => r.k && h.n.startsWith(r.k)) || null;
const rotulo = (h) => (h.ck === 'São Paulo' ? h.lab : h.ck);
const cmpNome = (a, b) => a.localeCompare(b, 'pt-BR');
const grupoNome = (h) => GRUPOS[grupo(h)].nome.toLowerCase();

/* tabelas viram blocos no celular; devolve a semântica de tabela aos leitores de tela */
function papeis(raiz) {
  $$('table', raiz).forEach((t) => t.setAttribute('role', 'table'));
  $$('tr', raiz).forEach((r) => r.setAttribute('role', 'row'));
  $$('th', raiz).forEach((c) => c.setAttribute('role', 'columnheader'));
  $$('td', raiz).forEach((c) => c.setAttribute('role', 'cell'));
}

/* ---------- carga ---------- */
async function getJSON(u) {
  const r = await fetch(u);
  if (!r.ok) throw new Error(`${u}: ${r.status}`);
  return r.json();
}

async function init() {
  const aviso = $('#aviso');
  if (location.protocol === 'file:') {
    aviso.hidden = false;
    aviso.innerHTML = 'O navegador bloqueia a leitura dos dados quando a página é aberta direto do arquivo (<code>file://</code>). Na pasta do site, rode <code>python3 -m http.server</code> e abra <code>http://localhost:8000</code>.';
    return;
  }
  try {
    const [h, rel, can, muni, cont] = await Promise.all([
      getJSON('hospitais.json'), getJSON('relatos.json'), getJSON('candidatos.json'),
      getJSON('municipios-sp.geojson'), getJSON('contorno-sp.geojson'),
    ]);
    D.H = h.hospitais; D.cidades = h.cidades; D.relatos = rel; D.cands = can; D.muni = muni; D.contorno = cont;
    D.H.forEach((x) => D.byId.set(x.i, x));
  } catch (e) {
    aviso.hidden = false;
    aviso.textContent = 'Não consegui carregar os dados do site (' + e.message + '). Abra o site por um endereço http (GitHub Pages, Netlify ou um servidor local), não direto do arquivo.';
    return;
  }
  initMapa();
  renderTabela();
  renderRelatos();
  initCalc();
  window.addEventListener('hashchange', rota);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('#ficha').hidden && !$('#tab-mapa').hidden) fecharFicha(true);
  });
  rota();
}

/* ---------- rotas por hash ---------- */
let mapaPronto = false, mapaAjustado = false;
function rota() {
  let h = decodeURIComponent(location.hash.slice(1)) || 'mapa';
  let ancora = null;
  if (h.startsWith('relato-')) { ancora = h; h = 'relatos'; }
  if (!TABS.includes(h)) h = 'mapa';
  TABS.forEach((t) => { $('#tab-' + t).hidden = t !== h; });
  $$('.tabs a').forEach((a) => {
    if (a.dataset.tab === h) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  const ativa = $('.tabs a[aria-current]');
  if (ativa) ativa.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  if (h === 'mapa' && mapaPronto) {
    map.invalidateSize();
    if (!mapaAjustado) { map.fitBounds(linhaEstado.getBounds(), { padding: [10, 10] }); mapaAjustado = true; }
    requestAnimationFrame(() => { afastarPinos(); resolverRotulos(); });
  }
  if (ancora) {
    const el = document.getElementById(ancora);
    if (el) { $('details', el)?.setAttribute('open', ''); el.scrollIntoView({ block: 'start' }); }
  } else {
    window.scrollTo(0, 0);
  }
}

/* =========================================================
   MAPA
   ========================================================= */
let map, camadaSat, camadaRuas, baseAtual = 'sat', linhaMuni, linhaEstado;
const marcadores = new Map(); // id -> { h, m }
let selecionado = null, focoOrigem = null;
const F = { vagas: 0, idh: 0, procura: '', aluguel: 0, ordem: 'vagas' };
const mqDesk = window.matchMedia('(min-width: 961px)');

function initMapa() {
  const toque = L.Browser.mobile;
  map = L.map('map', { zoomControl: true, minZoom: 5, maxZoom: 17, zoomSnap: 0.25, scrollWheelZoom: false, dragging: !toque });
  camadaSat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 17,
    attribution: 'Tiles &copy; Esri &mdash; Source: Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EGP, and the GIS User Community',
  }).addTo(map);
  camadaRuas = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  });

  linhaMuni = L.geoJSON(D.muni, { interactive: false, style: { color: '#ffffff', weight: 0.7, opacity: 0.55, fill: false } }).addTo(map);
  linhaEstado = L.geoJSON(D.contorno, { interactive: false, style: { color: '#ffffff', weight: 3, opacity: 0.95, fill: false } }).addTo(map);
  map.setView([-22.3, -48.5], 6); // o ajuste fino ao estado é feito quando a aba fica visível

  D.H.forEach((h) => {
    const g = grupo(h);
    const icon = L.divIcon({
      className: 'pin-wrap', iconSize: [0, 0],
      html: `<div class="pin g-${g}"><span class="dot"></span><span class="lbl"><b>${esc(rotulo(h))}</b><small>${esc(h.n)}</small></span></div>`,
    });
    // sem parada de Tab nos pinos: o teclado usa a lista ao lado, que faz o mesmo
    const m = L.marker([h.lat, h.lon], { icon, keyboard: false, title: h.n, riseOnHover: true });
    m.on('click', (e) => { L.DomEvent.stopPropagation(e); abrirFicha(h, false, e.originalEvent?.target); });
    marcadores.set(h.i, { h, m, base: L.latLng(h.lat, h.lon) });
  });

  map.on('zoomend', () => { afastarPinos(); resolverRotulos(); });
  map.on('moveend', resolverRotulos);
  map.on('click', () => fecharFicha(false));

  // roda do mouse só com Ctrl (ou Cmd); dedos: um rola a página, dois movem o mapa
  const cont = map.getContainer();
  let timerDica;
  const dica = (txt) => { const d = $('#map-dica'); d.textContent = txt; d.hidden = false; clearTimeout(timerDica); timerDica = setTimeout(() => { d.hidden = true; }, 1600); };
  cont.addEventListener('wheel', (e) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      map.setZoom(map.getZoom() + (e.deltaY < 0 ? 0.5 : -0.5));
    } else {
      dica('Use Ctrl + rolagem para dar zoom no mapa');
    }
  }, { passive: false });
  if (toque) {
    cont.addEventListener('touchstart', (e) => { if (e.touches.length === 1) dica('Use dois dedos para mover o mapa'); }, { passive: true });
  }

  $('#btn-base').addEventListener('click', trocarBase);
  $('#btn-sp').addEventListener('click', () => {
    const pts = D.H.filter((h) => GRANDE_SP.has(h.ck)).map((h) => [h.lat, h.lon]);
    map.fitBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 11 });
  });
  $('#btn-estado').addEventListener('click', () => map.fitBounds(linhaEstado.getBounds(), { padding: [10, 10] }));
  ['f-vagas', 'f-idh', 'f-procura', 'f-aluguel', 'f-ordem'].forEach((id) => $('#' + id).addEventListener('change', lerFiltros));
  $('#f-limpar').addEventListener('click', limparFiltros);
  mqDesk.addEventListener('change', colocarFicha);
  colocarFicha();
  mapaPronto = true;
  aplicarFiltros();
}

/* a ficha mora na coluna lateral (computador) ou entre o mapa e a lista (celular) */
function colocarFicha() {
  const f = $('#ficha');
  if (mqDesk.matches) { const p = $('.painel'); if (f.parentElement !== p) p.insertBefore(f, $('#painel-lista')); }
  else { const l = $('.mapa-layout'); if (f.parentElement !== l) l.insertBefore(f, $('.painel')); }
  $('#painel-lista').hidden = mqDesk.matches && !f.hidden;
  setTimeout(() => map.invalidateSize(), 50);
}

function trocarBase() {
  const rua = baseAtual === 'sat';
  if (rua) { map.removeLayer(camadaSat); camadaRuas.addTo(map); } else { map.removeLayer(camadaRuas); camadaSat.addTo(map); }
  baseAtual = rua ? 'rua' : 'sat';
  $('#btn-base').textContent = rua ? 'Ver satélite' : 'Ver mapa de ruas';
  linhaMuni.setStyle(rua ? { color: '#7a7f8a', weight: 0.7, opacity: 0.7 } : { color: '#ffffff', weight: 0.7, opacity: 0.55 });
  linhaEstado.setStyle(rua ? { color: '#2b3342', weight: 3, opacity: 0.9 } : { color: '#ffffff', weight: 3, opacity: 0.95 });
  $$('.pin').forEach((p) => p.classList.toggle('rua', rua));
}

function lerFiltros() {
  F.vagas = +$('#f-vagas').value; F.idh = +$('#f-idh').value; F.procura = $('#f-procura').value;
  F.aluguel = +$('#f-aluguel').value; F.ordem = $('#f-ordem').value;
  aplicarFiltros();
}
function limparFiltros() {
  ['f-vagas', 'f-idh', 'f-aluguel'].forEach((id) => { $('#' + id).value = '0'; });
  $('#f-procura').value = '';
  lerFiltros();
}

function passa(h) {
  if (h.v < F.vagas) return false;
  if (F.idh && !(idhDe(h) >= F.idh)) return false;
  if (F.procura === 'am' && procura(h) === 'Baixa') return false;
  if (F.procura === 'baixa' && procura(h) !== 'Baixa') return false;
  if (F.aluguel) { const a = aluguel(h); if (!a || a.v > F.aluguel) return false; }
  return true;
}

function ordenar(lista) {
  const c = {
    vagas: (a, b) => b.v - a.v || b.f - a.f,
    leitos: (a, b) => (b.leitos ?? -1) - (a.leitos ?? -1) || b.v - a.v,
    procura: (a, b) => razao(b) - razao(a) || b.v - a.v,
    nome: (a, b) => cmpNome(a.n, b.n),
  }[F.ordem];
  return [...lista].sort(c);
}

function aplicarFiltros() {
  const vis = D.H.filter(passa);
  const ids = new Set(vis.map((h) => h.i));
  marcadores.forEach(({ m }, id) => {
    if (ids.has(id)) { if (!map.hasLayer(m)) m.addTo(map); } else if (map.hasLayer(m)) map.removeLayer(m);
  });
  if (selecionado != null && !ids.has(selecionado)) fecharFicha(false);
  $('#st-h').textContent = nf(vis.length);
  $('#st-v').textContent = nf(vis.reduce((s, h) => s + h.v, 0));
  $('#st-c').textContent = nf(new Set(vis.map((h) => h.ck)).size);
  const filtrado = vis.length !== D.H.length;
  $('#f-hint').textContent = filtrado ? `Mostrando ${vis.length} de ${D.H.length} hospitais.` : 'Mostrando todos os hospitais.';
  $('#f-limpar').hidden = !(F.vagas || F.idh || F.procura || F.aluguel);

  const tb = $('#mini tbody');
  if (!vis.length) {
    tb.innerHTML = '<tr class="vazio"><td colspan="3">Nenhum hospital com esses filtros.<br><button type="button" class="link" id="vazio-limpar">Limpar filtros</button></td></tr>';
    $('#vazio-limpar').addEventListener('click', limparFiltros);
  } else {
    tb.innerHTML = ordenar(vis).map((h) => `
      <tr class="g-${grupo(h)}${h.i === selecionado ? ' sel' : ''}" data-i="${h.i}" tabindex="0" role="button">
        <td>${esc(h.n)}<small>${esc(h.c)} · grupo ${grupoNome(h)}</small></td>
        <td class="num">${nf(h.v)}</td>
        <td class="num">${procura(h)}</td>
      </tr>`).join('');
    $$('tr[data-i]', tb).forEach((tr) => {
      const abrir = () => abrirFicha(D.byId.get(+tr.dataset.i), true, tr);
      tr.addEventListener('click', abrir);
      tr.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrir(); } });
    });
  }
  requestAnimationFrame(() => {
    marcadores.forEach(({ m }) => { const p = m.getElement()?.querySelector('.pin'); if (p) p.classList.toggle('rua', baseAtual === 'rua'); });
    afastarPinos();
    resolverRotulos();
  });
}

/* pinos quase coincidentes (ex.: os dois hospitais de Santos) ganham um pequeno afastamento visual */
function afastarPinos() {
  if (!map) return;
  const z = map.getZoom();
  const vis = [...marcadores.values()].filter(({ m }) => map.hasLayer(m));
  vis.forEach((o) => o.m.setLatLng(o.base));
  if (z < 9) return;
  const pts = vis.map((o) => ({ o, p: map.project(o.base, z) }));
  const usados = new Set();
  pts.forEach((a) => {
    if (usados.has(a)) return;
    const grupoPerto = pts.filter((b) => !usados.has(b) && a.p.distanceTo(b.p) < 20);
    if (grupoPerto.length < 2 || grupoPerto.length > 4) return;
    grupoPerto.forEach((b) => usados.add(b));
    const cx = grupoPerto.reduce((s, b) => s + b.p.x, 0) / grupoPerto.length;
    const cy = grupoPerto.reduce((s, b) => s + b.p.y, 0) / grupoPerto.length;
    grupoPerto.sort((x, y) => y.o.h.v - x.o.h.v).forEach((b, k) => {
      const ang = (Math.PI * 2 * k) / grupoPerto.length - Math.PI / 2;
      const r = grupoPerto.length === 2 ? 13 : 16;
      b.o.m.setLatLng(map.unproject(L.point(cx + r * Math.cos(ang), cy + r * Math.sin(ang)), z));
    });
  });
}

/* rótulos sem sobreposição: os hospitais com mais vagas têm prioridade */
function resolverRotulos() {
  if (!map || $('#tab-mapa').hidden) return;
  const itens = [];
  marcadores.forEach(({ h, m }) => {
    const el = m.getElement();
    if (!el || !map.hasLayer(m)) return;
    const lbl = el.querySelector('.lbl'); const dot = el.querySelector('.dot');
    if (!lbl || !dot) return;
    itens.push({ h, lbl, dot, rl: lbl.getBoundingClientRect(), rd: dot.getBoundingClientRect() });
  });
  itens.sort((a, b) => b.h.v - a.h.v || b.h.f - a.h.f);
  const choca = (a, b) => !(a.right + 2 < b.left || a.left - 2 > b.right || a.bottom + 1 < b.top || a.top - 1 > b.bottom);
  const usados = [];
  itens.forEach((it) => {
    const ok = !itens.some((o) => o !== it && choca(it.rl, o.rd)) && !usados.some((u) => choca(it.rl, u));
    it.lbl.classList.toggle('off', !ok);
    if (ok) usados.push(it.rl);
  });
}

function abrirFicha(h, centralizar, origem) {
  selecionado = h.i;
  focoOrigem = origem && origem.isConnected ? origem : null;
  $$('.pin').forEach((p) => p.classList.remove('sel'));
  marcadores.get(h.i)?.m.getElement()?.querySelector('.pin')?.classList.add('sel');
  $$('#mini tbody tr').forEach((tr) => tr.classList.toggle('sel', +tr.dataset.i === h.i));

  const g = grupo(h); const a = aluguel(h); const c = D.cidades[h.ck] || {};
  const rel = relatoDe(h);
  const corte = [];
  if (h.top != null) corte.push(`1ª chamada: ${nf(h.top)}`);
  if (h.cut != null) corte.push(`última chamada: ${nf(h.cut)}`);
  const fontes = (h.src || []).map((s) => `<li><a href="${esc(s.u)}" target="_blank" rel="noopener">${esc(s.t)}</a></li>`).join('');
  const f = $('#ficha');
  f.className = `ficha g-${g}`;
  f.hidden = false;
  f.innerHTML = `
    <button type="button" class="fechar" aria-label="Fechar ficha">${mqDesk.matches ? '← Lista' : 'Fechar'}</button>
    <h3>${esc(h.n)}</h3>
    <p class="cid">${esc(h.c)} · grupo ${grupoNome(h)}</p>
    <p class="resumo-linha">${nf(h.v)} vagas · procura ${procura(h).toLowerCase()} · ${nf(h.f)} em 1ª opção</p>
    ${h.a ? '<p class="aprox">Localização aproximada: o ponto no mapa pode não ser o endereço exato.</p>' : ''}
    <div class="acoes">
      <a href="https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(h.pid)}" target="_blank" rel="noopener">Ver no Google Maps</a>
      ${rel ? `<a class="ghost" href="#relato-${h.i}">Ler o relato</a>` : ''}
      <button type="button" class="ghost mais-btn" aria-expanded="false">Mais detalhes</button>
    </div>
    <div class="det">
      <dl>
        <dt>Leitos</dt><dd>${h.leitos != null ? nf(h.leitos) + (h.ln ? ` <small>(${esc(h.ln)})</small>` : '') : SEM}</dd>
        <dt>Porte</dt><dd>${esc(h.porte || SEM)}</dd>
        <dt>Razão de 1ª opção</dt><dd>${nf(razao(h), 1)} candidatos por vaga</dd>
        <dt>Qualquer opção</dt><dd>${nf(h.q)} candidatos</dd>
        <dt>Menor nota na simulação</dt><dd>${h.sim != null ? nf(h.sim, 1) : SEM}</dd>
        <dt>Notas de corte 2026</dt><dd>${corte.length ? corte.join(' · ') : SEM}</dd>
        <dt>IDH-M da cidade</dt><dd>${c.idh != null ? nf(c.idh, 3) + (c.rk ? ` <small>(${c.rk}º no estado)</small>` : '') : SEM}</dd>
        <dt>Aluguel médio</dt><dd>${a ? `R$ ${nf(a.v, 2)}/m² <small>(${esc(a.fonte)})</small>` : SEM}</dd>
      </dl>
      <p class="perf">${esc(h.perf || '')}</p>
      <div class="fontes"><b>Fontes:</b><ul>${fontes || '<li>sem dado</li>'}</ul></div>
    </div>`;
  $('.fechar', f).addEventListener('click', () => fecharFicha(true));
  const mb = $('.mais-btn', f);
  mb.addEventListener('click', () => { const ab = f.classList.toggle('aberta'); mb.setAttribute('aria-expanded', String(ab)); mb.textContent = ab ? 'Menos detalhes' : 'Mais detalhes'; });
  f.scrollTop = 0;
  colocarFicha();
  f.focus({ preventScroll: true });
  if (!mqDesk.matches) f.scrollIntoView({ block: 'nearest', behavior: 'smooth' });

  const z = centralizar ? Math.max(map.getZoom(), 10) : map.getZoom();
  map.flyTo([h.lat, h.lon], z, { duration: 0.6 });
  setTimeout(() => { afastarPinos(); resolverRotulos(); }, 700);
}

function fecharFicha(devolverFoco) {
  const tinha = selecionado != null;
  selecionado = null;
  $('#ficha').hidden = true;
  $('#painel-lista').hidden = false;
  $$('.pin.sel').forEach((p) => p.classList.remove('sel'));
  $$('#mini tbody tr.sel').forEach((tr) => tr.classList.remove('sel'));
  if (tinha && devolverFoco) {
    const alvo = focoOrigem && focoOrigem.isConnected ? focoOrigem : $('#mini tbody tr');
    alvo?.focus?.();
  }
  focoOrigem = null;
}

/* =========================================================
   TABELA DE HOSPITAIS
   ========================================================= */
function renderTabela() {
  let html = `<table class="grid"><thead><tr>
    <th>Hospital</th><th>Cidade</th><th class="num">Vagas</th><th class="num">Leitos</th><th>Porte</th><th>Como é a residência</th><th>Procura</th>
  </tr></thead><tbody>`;
  ['azul', 'amarelo', 'vermelho'].forEach((g) => {
    const lista = D.H.filter((h) => grupo(h) === g).sort((a, b) => b.v - a.v || b.f - a.f);
    const vagas = lista.reduce((s, h) => s + h.v, 0);
    html += `<tr class="grp g-${g}"><td colspan="7">${GRUPOS[g].nome}: ${GRUPOS[g].desc} · ${lista.length} hospitais, ${nf(vagas)} vagas</td></tr>`;
    lista.forEach((h) => {
      html += `<tr class="row g-${g}">
        <td>${esc(h.n)}<small>grupo ${GRUPOS[g].nome.toLowerCase()}</small></td>
        <td data-l="Cidade">${esc(h.c)}</td>
        <td data-l="Vagas" class="num">${nf(h.v)}</td>
        <td data-l="Leitos" class="num">${h.leitos != null ? nf(h.leitos) : SEM}</td>
        <td data-l="Porte">${esc(h.porte || SEM)}</td>
        <td data-l="Como é a residência">${esc(residencia(h))}</td>
        <td data-l="Procura" class="procura">${tagProcura(h)} <small>${nf(h.f)} em 1ª opção</small></td>
      </tr>`;
    });
  });
  const alvo = $('#tabela-hosp');
  alvo.innerHTML = html + '</tbody></table>';
  papeis(alvo);
}

/* =========================================================
   RELATOS
   ========================================================= */
const SECOES_DIA = [
  ['r1', 'R1'], ['r2', 'R2'], ['pl', 'Plantões'], ['proc', 'Procedimentos'], ['acad', 'Parte acadêmica'],
  ['hor', 'Horários'], ['vida', 'Qualidade de vida'], ['obs', 'Observações'],
];
const vazio = (v) => v == null || (Array.isArray(v) ? !v.length : /^\s*[—–-]?\s*$/.test(String(v)));

function bloco(titulo, valor, cls = '') {
  if (vazio(valor)) return '';
  let corpo;
  if (Array.isArray(valor)) corpo = '<ul>' + valor.map((x) => `<li>${esc(x)}</li>`).join('') + '</ul>';
  else if (String(valor).includes(' · ')) corpo = '<ul>' + String(valor).split(' · ').map((x) => `<li>${esc(x)}</li>`).join('') + '</ul>';
  else corpo = `<p>${esc(valor)}</p>`;
  return `<div class="${cls}"><h4>${titulo}</h4>${corpo}</div>`;
}

function renderRelatos() {
  const itens = D.relatos.map((r, idx) => {
    const h = r.k ? D.H.find((x) => x.n.startsWith(r.k)) : null;
    return { r, h, id: 'relato-' + (h ? h.i : 'x' + idx), g: h ? grupo(h) : 'cinza' };
  }).sort((a, b) => {
    const oa = a.h ? GRUPOS[a.g].ordem : 9; const ob = b.h ? GRUPOS[b.g].ordem : 9;
    return oa - ob || (b.h?.v ?? 0) - (a.h?.v ?? 0) || cmpNome(a.r.t, b.r.t);
  });

  $('#relatos-indice').innerHTML = itens.map((x) => `<a class="g-${x.g}" href="#${x.id}"><i></i>${esc(x.r.t.replace(/\s*\(.*\)$/, ''))}</a>`).join('');

  $('#relatos-lista').innerHTML = itens.map(({ r, h, id, g }) => {
    const selos = [['Prática', r.pr], ['Parte acadêmica', r.ac], ['Carga horária', r.ca]]
      .filter(([, v]) => !vazio(v)).map(([k, v]) => `<span>${k}: ${esc(v)}</span>`).join('');
    const meta = h ? `${esc(h.c)} · ${nf(h.v)} vagas de CM · grupo ${GRUPOS[g].nome.toLowerCase()}` : 'Fora da lista de hospitais de 2027';
    const dia = SECOES_DIA.map(([k, t]) => bloco(t, r[k])).join('');
    return `<article class="relato g-${g}" id="${id}">
      <h3>${esc(r.t)}</h3>
      <p class="meta">${meta}</p>
      ${vazio(r.resumo) ? '' : `<p class="resumo">${esc(r.resumo)}</p>`}
      ${selos ? `<div class="selos">${selos}</div>` : ''}
      <div class="secs">
        ${bloco('O que mais gostam', r.mais, 'mais')}
        ${bloco('O que menos gostam', r.menos, 'menos')}
      </div>
      ${dia ? `<details><summary>Ver o dia a dia: R1, R2, plantões e horários</summary><div class="secs">${dia}</div></details>` : ''}
      <p class="topo-link"><a href="#relatos">Voltar ao índice</a>${h ? `<a href="#mapa" data-mapa="${h.i}">Ver no mapa</a>` : ''}</p>
    </article>`;
  }).join('');

  $$('[data-mapa]').forEach((a) => a.addEventListener('click', () => {
    setTimeout(() => abrirFicha(D.byId.get(+a.dataset.mapa), true, null), 150);
  }));

  const comRelato = new Set(itens.filter((x) => x.h).map((x) => x.h.i));
  const sem = D.H.filter((h) => !comRelato.has(h.i)).sort((a, b) => b.v - a.v);
  const cidadesCom = new Set(D.H.filter((h) => comRelato.has(h.i)).map((h) => h.ck));
  const cidadesSem = [...new Set(D.H.map((h) => h.ck))].filter((c) => !cidadesCom.has(c)).sort(cmpNome);
  $('#relatos-faltam').innerHTML = `
    <h3>Ainda sem relato</h3>
    <p class="sub">Hospitais da lista de 2027 sobre os quais não há relato de residente (${sem.length} de ${D.H.length}):</p>
    <ul>${sem.map((h) => `<li>${esc(h.n)} <small>(${esc(h.c)}, ${nf(h.v)} vagas)</small></li>`).join('')}</ul>
    <p class="sub">Cidades sem nenhum relato (${cidadesSem.length}):</p>
    <p>${cidadesSem.map(esc).join(', ') || 'nenhuma'}.</p>`;
}

/* =========================================================
   CALCULADORA · MINHA POSIÇÃO
   ========================================================= */
let minhaLista = []; // ids em ordem de preferência
let ordemRes = 'situacao';
let foraAberto = false;
let timerLinha;

function initCalc() {
  const sel = $('#c-add');
  sel.innerHTML = '<option value="">Escolha um hospital…</option>' + D.H.slice().sort((a, b) => cmpNome(a.n, b.n)).map((h) => `<option value="${h.i}">${esc(h.n)} (${esc(rotulo(h))})</option>`).join('');
  $('#c-add-btn').addEventListener('click', () => {
    if (sel.value === '') return;
    const id = +sel.value;
    if (!minhaLista.includes(id)) { minhaLista.push(id); renderLista(); calcular(); }
    sel.value = '';
  });
  $('#c-clear-btn').addEventListener('click', () => { minhaLista = []; renderLista(); calcular(); });
  $('#c-nota').addEventListener('input', calcular);
  $('#c-assume').addEventListener('change', calcular);
  $$('[data-ac]').forEach((i) => i.addEventListener('input', calcular));
  $('#c-ver').addEventListener('click', () => { const r = $('#c-result'); r.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  $('#c-limpar').addEventListener('click', () => {
    $('#c-nota').value = ''; $$('[data-ac]').forEach((i) => { i.value = ''; });
    $('#c-assume').checked = false; minhaLista = []; foraAberto = false;
    renderLista(); calcular(); $('#c-nota').focus();
  });
  renderLista();
  calcular();
}

function renderLista() {
  const ol = $('#c-lista');
  if (!minhaLista.length) { ol.innerHTML = '<li class="vazia"><span class="nm">Nenhum hospital na lista. Sem lista, você vê só a posição em cada hospital.</span></li>'; return; }
  ol.innerHTML = minhaLista.map((id, k) => {
    const h = D.byId.get(id);
    return `<li class="g-${grupo(h)}" draggable="true" data-k="${k}">
      <span class="nm">${esc(h.n)}<small>${esc(h.c)} · ${nf(h.v)} vagas · grupo ${grupoNome(h)}</small></span>
      <button type="button" data-a="up" aria-label="Subir ${esc(h.n)}" ${k === 0 ? 'disabled' : ''}>↑</button>
      <button type="button" data-a="down" aria-label="Descer ${esc(h.n)}" ${k === minhaLista.length - 1 ? 'disabled' : ''}>↓</button>
      <button type="button" data-a="del" aria-label="Remover ${esc(h.n)}">×</button>
    </li>`;
  }).join('');
  let arrastado = null;
  $$('li', ol).forEach((li) => {
    const k = +li.dataset.k;
    li.addEventListener('dragstart', (e) => { arrastado = k; li.classList.add('arrastando'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(k)); });
    li.addEventListener('dragend', () => li.classList.remove('arrastando'));
    li.addEventListener('dragover', (e) => { e.preventDefault(); li.classList.add('sobre'); });
    li.addEventListener('dragleave', () => li.classList.remove('sobre'));
    li.addEventListener('drop', (e) => {
      e.preventDefault();
      if (arrastado == null || arrastado === k) return;
      const [it] = minhaLista.splice(arrastado, 1);
      minhaLista.splice(k, 0, it);
      renderLista(); calcular();
    });
    $$('button', li).forEach((b) => b.addEventListener('click', () => {
      const a = b.dataset.a;
      if (a === 'del') minhaLista.splice(k, 1);
      else { const j = a === 'up' ? k - 1 : k + 1; [minhaLista[k], minhaLista[j]] = [minhaLista[j], minhaLista[k]]; }
      renderLista(); calcular();
      const alvo = $$('#c-lista li')[a === 'del' ? Math.min(k, minhaLista.length - 1) : (a === 'up' ? k - 1 : k + 1)];
      alvo?.querySelector(`button[data-a="${a}"]:not(:disabled)`)?.focus();
    }));
  });
}

/* compara acertos por área na ordem CM, Cirurgia, Pediatria, GO, Preventiva: >0 se a vence */
function cmpAcertos(a, b) {
  for (let i = 0; i < 5; i++) if (a[i] !== b[i]) return a[i] > b[i] ? 1 : -1;
  return 0;
}
function cmpCandidato(a, b) {
  const na = Math.round(a[0] * 10), nb = Math.round(b[0] * 10);
  if (na !== nb) return nb - na;
  if (a[3] && b[3]) return -cmpAcertos(a[3], b[3]);
  return 0;
}

function simular(nota, acertos, soAssume) {
  const n10 = Math.round(nota * 10);
  const cands = soAssume ? D.cands.filter((c) => c[2] === 1) : D.cands;
  const maior = [], ganham = [], perdem = [], sem = [];
  cands.forEach((c) => {
    const c10 = Math.round(c[0] * 10);
    if (c10 > n10) maior.push(c);
    else if (c10 === n10) {
      if (acertos && c[3]) {
        const r = cmpAcertos(c[3], acertos);
        if (r > 0) ganham.push(c); else if (r < 0) perdem.push(c); else sem.push(c);
      } else sem.push(c);
    }
  });
  const rest = new Map(D.H.map((h) => [h.i, h.v]));
  const mk = () => new Map(D.H.map((h) => [h.i, 0]));
  const ocup = mk(), ocupGan = mk(), ocupEmp = mk();
  const ganhamSet = new Set(ganham);
  const alocar = (c, alvo, alvo2) => {
    for (const id of c[1]) {
      if ((rest.get(id) ?? 0) > 0) { rest.set(id, rest.get(id) - 1); alvo.set(id, alvo.get(id) + 1); if (alvo2) alvo2.set(id, alvo2.get(id) + 1); return; }
    }
  };
  [...maior, ...ganham].sort(cmpCandidato).forEach((c) => alocar(c, ocup, ganhamSet.has(c) ? ocupGan : null));
  sem.slice().sort(cmpCandidato).forEach((c) => alocar(c, ocupEmp));

  const frente = [...maior, ...ganham];
  const linhas = D.H.map((h) => {
    const o = ocup.get(h.i), oe = ocupEmp.get(h.i);
    let sit, nivel, folga = null;
    if (o >= h.v) { sit = 'Fora em 1ª chamada'; nivel = 'bad'; }
    else if (o + oe >= h.v) { sit = 'Depende do desempate'; nivel = 'mid'; }
    else { folga = h.v - o - 1 - oe; sit = folga === 0 ? 'Entraria, sem folga' : `Entraria · sobram ${folga}`; nivel = 'ok'; }
    return {
      h, o, oe, pos: o + 1, sit, nivel, folga,
      primeira: frente.filter((c) => c[1][0] === h.i).length,
      qualquer: frente.filter((c) => c[1].includes(h.i)).length,
      ganham: ocupGan.get(h.i),
    };
  });
  return { maior, ganham, perdem, sem, linhas };
}

function calcular() {
  const out = $('#c-result');
  const txt = $('#c-nota').value.replace(',', '.');
  const nota = parseFloat(txt);
  const linha = $('#c-linha'); const ver = $('#c-ver');
  if (txt === '' || Number.isNaN(nota) || nota < 0 || nota > 100) {
    const msg = txt === '' ? 'Digite a sua nota para ver a simulação.' : 'A nota precisa estar entre 0 e 100.';
    out.innerHTML = `<div class="destaque neutro">${msg}</div>`;
    linha.textContent = ''; ver.hidden = true;
    return;
  }
  const campos = $$('[data-ac]').map((i) => i.value);
  const completos = campos.every((v) => v !== '' && +v >= 0 && +v <= 20);
  const acertos = completos ? campos.map(Number) : null;
  const R = simular(nota, acertos, $('#c-assume').checked);
  R.nota = nota;
  R.parcial = !completos && campos.some((v) => v !== '');
  renderResultado(R);
  // linha de status curta, com atraso para não repetir o anúncio a cada tecla
  const entram = R.linhas.filter((l) => l.nivel === 'ok').length;
  clearTimeout(timerLinha);
  timerLinha = setTimeout(() => {
    linha.textContent = `Com ${nf(nota, 1)}: entraria em ${entram} de ${R.linhas.length} hospitais na 1ª chamada.`;
    ver.hidden = false;
  }, 350);
}

function linhaHtml(l, k) {
  const g = grupo(l.h);
  return `<tr class="row res g-${g}${k >= 0 ? ' minha' : ''}">
    <td>${esc(l.h.n)}${k >= 0 ? `<span class="pill-lista" title="Posição na sua lista">${k + 1}º</span>` : ''}<small>grupo ${GRUPOS[g].nome.toLowerCase()}</small></td>
    <td data-l="Vagas" class="num vg">${nf(l.h.v)}</td>
    <td data-l="Sua posição" class="pos">${nf(l.pos)}º de ${nf(l.h.v)} vagas</td>
    <td data-l="À frente (1ª opção)" class="num det">${nz(l.primeira)}</td>
    <td data-l="À frente (qualquer opção)" class="num det">${nz(l.qualquer)}</td>
    <td data-l="Empatados que ganham" class="num det">${nz(l.ganham)}</td>
    <td data-l="Empatados sem dados" class="num det">${nz(l.oe)}</td>
    <td data-l="Situação" class="sitc"><span class="sit ${l.nivel}">${esc(l.sit)}</span></td>
    <td class="more"><button type="button" class="link" data-mais aria-expanded="false">Ver os números</button></td>
  </tr>`;
}

function renderResultado(R) {
  const out = $('#c-result');
  const { linhas } = R;
  const total = linhas.length;
  const ok = linhas.filter((l) => l.nivel === 'ok');
  const mid = linhas.filter((l) => l.nivel === 'mid');
  const bad = linhas.filter((l) => l.nivel === 'bad');
  const empatados = R.ganham.length + R.perdem.length + R.sem.length;

  // manchete: a resposta vem sempre primeiro
  let manchete;
  if (!ok.length && !mid.length) manchete = `<div class="destaque neutro titulo">Com ${nf(R.nota, 1)}, nesta simulação você ficaria <b>fora dos ${total} hospitais</b> na 1ª chamada.</div>`;
  else manchete = `<div class="destaque titulo">Com ${nf(R.nota, 1)} você entraria em <b>${ok.length} de ${total}</b> hospitais na 1ª chamada${mid.length ? ` e em outros ${mid.length} dependeria do desempate` : ''}.</div>`;

  let pelaLista = '';
  if (minhaLista.length) {
    const alvo = minhaLista.map((id) => linhas.find((l) => l.h.i === id)).find((l) => l.nivel !== 'bad');
    pelaLista = alvo
      ? `<div class="destaque${alvo.nivel === 'ok' ? '' : ' neutro'}">Pela sua lista, você ficaria em <b>${esc(alvo.h.n)}</b>, em ${esc(alvo.h.c)}, na posição ${alvo.pos}ª de ${alvo.h.v} vagas.${alvo.nivel === 'mid' ? ' Atenção: isso depende do desempate.' : ''}</div>`
      : '<div class="destaque neutro">Nenhum hospital da sua lista teria vaga para você na 1ª chamada, nesta simulação.</div>';
  }

  const caveat = '<p class="caveat">É um cenário de 1ª chamada: só cerca de 1 em cada 4 inscritos lançou a nota, e quem lança tende a ter nota maior. Na prova real pode haver mais gente à sua frente. <button type="button" class="link" data-notas>Ver as ressalvas</button></p>';

  let proximo = '';
  if (ok.length < 8) {
    const folgas = ok.filter((l) => l.folga > 0).sort((a, b) => b.folga - a.folga).slice(0, 3);
    proximo = folgas.length
      ? `<p class="proximo">Onde há mais folga para você: ${folgas.map((l) => `<b>${esc(l.h.n)}</b> (sobram ${l.folga})`).join(', ')}. Para ver mais opções, <a href="#mapa">filtre o mapa por procura baixa</a>.</p>`
      : '<p class="proximo">Para ver onde a disputa é menor, <a href="#mapa">filtre o mapa por procura baixa</a>.</p>';
  }

  const rank = { ok: 0, mid: 1, bad: 2 };
  const idxLista = (id) => { const k = minhaLista.indexOf(id); return k < 0 ? 999 : k; };
  const ord = {
    situacao: (a, b) => rank[a.nivel] - rank[b.nivel] || (a.nivel === 'ok' ? (a.folga === 0) - (b.folga === 0) || b.folga - a.folga : 0) || b.h.v - a.h.v,
    lista: (a, b) => idxLista(a.h.i) - idxLista(b.h.i) || b.h.v - a.h.v,
    vagas: (a, b) => b.h.v - a.h.v || b.h.f - a.h.f,
    cor: (a, b) => GRUPOS[grupo(a.h)].ordem - GRUPOS[grupo(b.h)].ordem || b.h.v - a.h.v,
  }[ordemRes];
  const ordenadas = [...linhas].sort(ord);

  let corpo = '';
  if (ordemRes === 'situacao') {
    [['ok', 'Você entraria', ok], ['mid', 'Depende do desempate', mid], ['bad', 'Ficaria fora em 1ª chamada', bad]].forEach(([nivel, tit, lista]) => {
      if (!lista.length) return;
      corpo += `<tr class="grp st-${nivel}"><td colspan="9">${tit} · ${lista.length} hospitais</td></tr>`;
      const linhasNivel = ordenadas.filter((l) => l.nivel === nivel);
      if (nivel === 'bad' && linhasNivel.length > 8 && !foraAberto) {
        corpo += `<tr class="mais-fora"><td colspan="9"><button type="button" class="btn ghost" data-fora>Mostrar os ${linhasNivel.length} hospitais em que você ficaria fora</button></td></tr>`;
      } else {
        corpo += linhasNivel.map((l) => linhaHtml(l, minhaLista.indexOf(l.h.i))).join('');
      }
    });
  } else {
    corpo = ordenadas.map((l) => linhaHtml(l, minhaLista.indexOf(l.h.i))).join('');
  }

  out.innerHTML = `
    ${R.parcial ? '<div class="destaque neutro">Você preencheu só parte dos acertos por área. Para usar o desempate, preencha as cinco áreas; por enquanto, os empates contam como “sem dados”.</div>' : ''}
    ${manchete}
    ${caveat}
    ${pelaLista}
    ${proximo}
    <div class="resumo-calc">
      <div><b>${nf(R.maior.length)}</b><span>candidatos com nota maior que ${nf(R.nota, 1)}</span></div>
      <div><b>${nf(empatados)}</b><span>com a mesma nota: ${nf(R.ganham.length)} ganham, ${nf(R.perdem.length)} perdem e ${nf(R.sem.length)} sem dados</span></div>
      <div><b>${nf(ok.length)} de ${nf(total)}</b><span>hospitais teriam vaga para você</span></div>
      <div><b>${nf(mid.length)}</b><span>dependem do desempate</span></div>
    </div>
    <div class="ordem">
      <label>Ordenar por
        <select id="c-ordem">
          <option value="situacao">Situação</option>
          <option value="lista">Ordem da minha lista</option>
          <option value="vagas">Vagas</option>
          <option value="cor">Grupo de cor</option>
        </select>
      </label>
    </div>
    <table class="grid">
      <thead><tr>
        <th>Hospital</th><th class="num">Vagas</th><th>Sua posição</th>
        <th class="num">À frente (1ª opção)</th>
        <th class="num">À frente (qualquer opção)</th>
        <th class="num">Empatados que ganham</th>
        <th class="num">Empatados sem dados</th>
        <th>Situação</th><th></th>
      </tr></thead>
      <tbody>${corpo}</tbody>
    </table>
    <p class="hint"><b>À frente:</b> candidatos com nota maior (ou igual, ganhando o desempate) que têm o hospital como 1ª opção ou em qualquer opção. <b>Empatados que ganham:</b> mesma nota que a sua, ganham no desempate por acertos e ocuparam vaga ali. <b>Empatados sem dados:</b> mesma nota, sem acertos para desempatar.</p>`;
  const s = $('#c-ordem');
  s.value = ordemRes;
  s.addEventListener('change', () => { ordemRes = s.value; renderResultado(R); $('#c-ordem').focus(); });
  $('[data-fora]', out)?.addEventListener('click', () => { foraAberto = true; renderResultado(R); });
  $('[data-notas]', out)?.addEventListener('click', () => $('#c-notas').scrollIntoView({ behavior: 'smooth', block: 'start' }));
  $$('[data-mais]', out).forEach((b) => b.addEventListener('click', () => {
    const tr = b.closest('tr'); const ab = tr.classList.toggle('aberta');
    b.setAttribute('aria-expanded', String(ab)); b.textContent = ab ? 'Ocultar os números' : 'Ver os números';
  }));
  papeis(out);
}

init();
