'use strict';
/* ===== PANEL DEL USUARIO (encargado de depósito) ===== */
const U = { products: [], draft: [], sel: new Set(), tab: 'buscar', q: '', prov: '', shown: 40, pend: 0, firma: null, firmaLen: 0, last: null, byCod: new Map() };
const UNIDADES = ['Unidad', 'Caja', 'Fardo', 'Otro'];

/* ---------- búsqueda ---------- */
function prepararProductos(list) {
  U.products = list.map(p => ({ ...p, _h: norm([p.cod_barra, p.cod_merca, p.xdesc, p.xdesc_divi, p.categoria, p.linea].join(' ')), _d: norm(p.xdesc), _cb: norm(p.cod_barra), _cm: norm(p.cod_merca) }))
    .sort((a, b) => a._d.localeCompare(b._d));
  U.byCod = new Map(U.products.map(p => [p.cod_merca, p]));
}
function lev1(a, b) {                 // ¿distancia de edición ≤ 1?
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, e = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++e > 1) return false;
    if (a.length > b.length) i++; else if (a.length < b.length) j++; else { i++; j++; }
  }
  return e + (a.length - i) + (b.length - j) <= 1;
}
function buscar(q, prov) {
  const toks = norm(q).split(/\s+/).filter(Boolean);
  const base = prov ? U.products.filter(p => p.xdesc_divi === prov) : U.products;
  if (!toks.length) return { list: base, aprox: false };
  const out = [];
  for (const p of base) {
    let ok = true, sc = 0;
    for (const t of toks) {
      if (p._h.indexOf(t) < 0) { ok = false; break; }
      if (p._cb === t || p._cm === t) sc += 100;
      else if (p._cb.startsWith(t) || p._cm.startsWith(t)) sc += 40;
      else if (p._d.startsWith(t)) sc += 30;
      else if (p._d.includes(' ' + t)) sc += 15;
      else sc += 5;
    }
    if (ok) out.push([sc, p]);
  }
  if (out.length) return { list: out.sort((a, b) => b[0] - a[0] || a[1]._d.localeCompare(b[1]._d)).map(x => x[1]), aprox: false };
  // sin coincidencias exactas: tolerar un error de tipeo por palabra
  const aprox = [];
  for (const p of base) {
    const words = (p._h).split(/\s+/);
    if (toks.every(t => t.length < 3 ? p._h.includes(t) : words.some(w => w.startsWith(t) || lev1(t, w) || (w.length > t.length && lev1(t, w.slice(0, t.length)))))) aprox.push(p);
  }
  return { list: aprox, aprox: true };
}
function resaltar(texto, q) {
  const t = String(texto ?? ''), n = norm(t);
  const toks = norm(q).split(/\s+/).filter(x => x.length);
  if (!toks.length || n.length !== t.length) return esc(t);
  const mark = new Array(t.length).fill(false);
  for (const k of toks) { let i = n.indexOf(k); while (i >= 0) { for (let j = i; j < i + k.length; j++) mark[j] = true; i = n.indexOf(k, i + k.length); } }
  let out = '', open = false;
  for (let i = 0; i < t.length; i++) {
    if (mark[i] && !open) { out += '<mark>'; open = true; } else if (!mark[i] && open) { out += '</mark>'; open = false; }
    out += esc(t[i]);
  }
  return out + (open ? '</mark>' : '');
}

/* ---------- borrador (se guarda en el servidor mientras escriben) ---------- */
const guardadores = new Map();
function marcarPend(d) { U.pend += d; const el = $('#u-saved'); if (el) el.textContent = U.pend > 0 ? 'Guardando…' : 'Guardado'; }
async function guardarFila(id) {
  const d = U.draft.find(x => x.id === id); if (!d) return;
  marcarPend(+1);
  const { error } = await sb.from('borrador_items').upsert({
    id: d.id, user_id: S.me.id, cod_merca: d.cod_merca,
    vencimiento: d.vencimiento || null, cantidad: d.cantidad === '' || d.cantidad == null ? null : Number(d.cantidad),
    unidad: d.unidad, nota: d.nota || null
  });
  marcarPend(-1);
  if (error) toast('No se pudo guardar: ' + errMsg(error), 'bad');
}
function programarGuardado(id) {
  if (!guardadores.has(id)) guardadores.set(id, debounce(() => guardarFila(id), 700));
  guardadores.get(id)();
}
async function cargarUsuarioDatos() {
  const [prods, bor] = await Promise.all([
    fetchAll(() => sb.from('productos').select('cod_merca,cod_barra,xdesc,xdesc_divi,categoria,linea').order('xdesc')),
    sb.from('borrador_items').select('*').order('created_at', { ascending: false })
  ]);
  if (bor.error) throw bor.error;
  prepararProductos(prods);
  U.draft = (bor.data || []).filter(d => U.byCod.has(d.cod_merca)).map(d => ({ id: d.id, cod_merca: d.cod_merca, vencimiento: d.vencimiento || '', cantidad: d.cantidad ?? '', unidad: d.unidad, nota: d.nota || '' }));
}
const completo = d => !!d.vencimiento && Number(d.cantidad) > 0 && d.vencimiento >= '2000-01-01' && d.vencimiento <= '2100-12-31';

/* ---------- estructura general ---------- */
async function renderUsuario() {
  S.view = 'buscar';
  setApp(`
    <header class="topbar">
      <div class="avatar">${esc(initials(S.me.full_name))}</div>
      <div class="grow"><div class="b" style="line-height:1.1">${esc(S.me.full_name)}</div><div class="xs mut">${esc(S.me.encargado || 'Sin encargado asignado')}</div></div>
      <span class="dot on" id="net-dot" title="Conectado"></span>
      <button class="btn sec sm" id="btn-salir">Salir</button>
    </header>
    <main class="page" id="u-body">${loadingHTML('Cargando tus productos…')}</main>
    <nav class="bnav" id="u-nav">
      <button data-tab="buscar" class="on">${IC.search}<span>Buscar</span></button>
      <button data-tab="lista">${IC.list}<span>Mi lista</span><b class="bd ok hide" id="bd-lista">0</b></button>
      <button data-tab="enviar">${IC.send}<span>Revisar y enviar</span><b class="bd hide" id="bd-env">!</b></button>
      <button data-tab="hist">${IC.clock}<span>Mis envíos</span></button>
    </nav>`);
  $('#btn-salir').onclick = () => cerrarSesion('logout');
  $('#u-nav').onclick = e => { const b = e.target.closest('[data-tab]'); if (b) userTab(b.dataset.tab); };
  try { await cargarUsuarioDatos(); } catch (e) { $('#u-body').innerHTML = `<div class="alert bad">No se pudieron cargar los datos: ${esc(errMsg(e))}</div>`; return; }
  userTab('buscar');
}
function actualizarBadges() {
  const n = U.draft.length, inc = U.draft.filter(d => !completo(d)).length;
  const b = $('#bd-lista'); if (b) { b.textContent = n; b.classList.toggle('hide', !n); }
  const e = $('#bd-env'); if (e) e.classList.toggle('hide', !inc);
}
function userTab(t) {
  U.tab = t; S.view = t;
  $$('#u-nav [data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  ({ buscar: vBuscar, lista: vLista, enviar: vEnviar, hist: vHist })[t]();
  actualizarBadges();
  window.scrollTo(0, 0);
}

/* ---------- 1. BUSCAR ---------- */
function vBuscar() {
  const provs = [...new Set(U.products.map(p => p.xdesc_divi).filter(Boolean))].sort();
  $('#u-body').innerHTML = `
    ${U.products.length ? '' : '<div class="alert warn">No tenés productos asignados todavía. Avisale al administrador.</div>'}
    <div class="searchbox">
      <div class="rel">${IC.search.replace('<svg', '<svg class="ico"')}
        <input id="q" class="inp" type="search" inputmode="search" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Nombre, código de barra o de caja…" value="${esc(U.q)}" style="padding-right:${'BarcodeDetector' in window ? '3.4rem' : '.8rem'}">
        ${'BarcodeDetector' in window ? '<button class="btn ghost sm" id="btn-scan" style="position:absolute;right:4px;top:5px" aria-label="Escanear código">Escanear</button>' : ''}
      </div>
      <div class="row wrap" style="margin-top:.5rem">
        <select id="prov" class="sel" style="flex:1;min-width:150px;min-height:38px;padding:.35rem .6rem"><option value="">Todos los proveedores</option>${provs.map(p => `<option ${p === U.prov ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select>
        <button class="btn ghost sm" id="sel-vis">Seleccionar visibles</button>
      </div>
    </div>
    <div id="res-info" class="xs mut" style="margin:.2rem .2rem .5rem"></div>
    <div id="res"></div>
    <div id="selbar" class="selbar hide"><span id="selcnt" class="b"></span><button class="btn sm" id="sel-add">Agregar a mi lista</button><button class="btn ghost sm" id="sel-clr" style="color:#fff">Limpiar</button></div>`;
  const q = $('#q');
  let raf = 0;
  q.addEventListener('input', () => { U.q = q.value; U.shown = 40; cancelAnimationFrame(raf); raf = requestAnimationFrame(pintarResultados); });
  $('#prov').onchange = e => { U.prov = e.target.value; U.shown = 40; pintarResultados(); };
  $('#sel-vis').onclick = () => { buscar(U.q, U.prov).list.slice(0, U.shown).forEach(p => U.sel.add(p.cod_merca)); pintarResultados(); };
  $('#sel-clr').onclick = () => { U.sel.clear(); pintarResultados(); };
  $('#sel-add').onclick = () => agregarSeleccion();
  const sc = $('#btn-scan'); if (sc) sc.onclick = escanear;
  $('#res').onclick = e => {
    if (e.target.closest('[data-more]')) { U.shown += 40; pintarResultados(); return; }
    const add = e.target.closest('[data-add]');
    if (add) { agregarProductos([add.dataset.add]); return; }
    const card = e.target.closest('[data-cod]');
    if (card) { const c = card.dataset.cod; U.sel.has(c) ? U.sel.delete(c) : U.sel.add(c); pintarResultados(true); }
  };
  pintarResultados();
}
function pintarResultados(keepScroll) {
  const box = $('#res'); if (!box) return;
  const { list, aprox } = buscar(U.q, U.prov);
  const en = new Map(); U.draft.forEach(d => en.set(d.cod_merca, (en.get(d.cod_merca) || 0) + 1));
  const vis = list.slice(0, U.shown);
  $('#res-info').textContent = U.products.length
    ? (U.q.trim() ? `${list.length} resultado${list.length === 1 ? '' : 's'}${aprox ? ' · parecidos a lo que escribiste' : ''}` : `${list.length} producto${list.length === 1 ? '' : 's'} · escribí para filtrar`)
    : '';
  box.innerHTML = vis.map(p => `
    <div class="prod ${U.sel.has(p.cod_merca) ? 'sel' : ''}" data-cod="${esc(p.cod_merca)}">
      <input class="cb" type="checkbox" tabindex="-1" ${U.sel.has(p.cod_merca) ? 'checked' : ''} aria-label="Seleccionar">
      <div class="grow">
        <div class="nm">${resaltar(p.xdesc, U.q)}</div>
        <div class="meta"><span>Barra: <b>${resaltar(p.cod_barra || '—', U.q)}</b></span><span>Caja: <b>${resaltar(p.cod_merca, U.q)}</b></span><span>${resaltar(p.xdesc_divi || '', U.q)}</span></div>
        ${en.has(p.cod_merca) ? `<div style="margin-top:.35rem"><span class="chip pri">En tu lista${en.get(p.cod_merca) > 1 ? ' ×' + en.get(p.cod_merca) : ''}</span></div>` : ''}
      </div>
      <button class="btn sm sec" data-add="${esc(p.cod_merca)}" style="align-self:center" aria-label="Agregar">+ Agregar</button>
    </div>`).join('') +
    (list.length > vis.length ? `<button class="btn sec block" data-more>Mostrar más (${list.length - vis.length} restantes)</button>` : '') +
    (!list.length && U.products.length ? `<div class="empty">No encontramos nada para “${esc(U.q)}”.<br><span class="sm">Probá con menos letras o con el código de barra.</span></div>` : '');
  const n = U.sel.size, bar = $('#selbar');
  bar.classList.toggle('hide', !n); $('#selcnt').textContent = n + (n === 1 ? ' seleccionado' : ' seleccionados');
}
async function agregarSeleccion() { const l = [...U.sel]; U.sel.clear(); await agregarProductos(l); }
async function agregarProductos(cods) {
  const nuevos = cods.filter(c => U.byCod.has(c)).map(c => ({ id: uid(), cod_merca: c, vencimiento: '', cantidad: '', unidad: 'Unidad', nota: '' }));
  if (!nuevos.length) return;
  U.draft = [...nuevos, ...U.draft];
  marcarPend(+1);
  const { error } = await sb.from('borrador_items').insert(nuevos.map(d => ({ id: d.id, user_id: S.me.id, cod_merca: d.cod_merca, unidad: 'Unidad' })));
  marcarPend(-1);
  if (error) { U.draft = U.draft.filter(d => !nuevos.includes(d)); toast('No se pudo agregar: ' + errMsg(error), 'bad'); }
  else { sb.rpc('log_event', { p_evento: 'items_agregados', p_detalle: { cantidad: nuevos.length } }); toast(`${nuevos.length} agregado${nuevos.length > 1 ? 's' : ''} a tu lista`, 'ok', 2200); }
  pintarResultados(); actualizarBadges();
}
async function escanear() {
  try {
    const det = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf'] });
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    const ov = document.createElement('div'); ov.className = 'scan';
    ov.innerHTML = '<div class="bar"><span>Apuntá al código de barras</span><button class="btn sec sm" id="sc-x">Cerrar</button></div><video playsinline muted></video>';
    document.body.appendChild(ov);
    const v = $('video', ov); v.srcObject = stream; await v.play();
    let vivo = true;
    const fin = () => { vivo = false; stream.getTracks().forEach(t => t.stop()); ov.remove(); };
    $('#sc-x', ov).onclick = fin;
    (async function loop() {
      while (vivo) {
        try { const r = await det.detect(v); if (r.length) { U.q = r[0].rawValue; fin(); const q = $('#q'); if (q) q.value = U.q; U.shown = 40; pintarResultados(); return; } } catch (e) { /* sigue */ }
        await sleep(250);
      }
    })();
  } catch (e) { toast('No se pudo abrir la cámara. Usá el buscador.', 'bad'); }
}

/* ---------- 2. MI LISTA ---------- */
function cardItem(d) {
  const p = U.byCod.get(d.cod_merca) || { xdesc: d.cod_merca };
  const inc = !completo(d);
  return `<div class="item ${inc ? 'inc' : 'okk'}" data-id="${esc(d.id)}">
    <div class="row sp" style="align-items:flex-start">
      <div class="grow"><div class="b">${esc(p.xdesc)}</div>
        <div class="meta"><span>Barra: <b>${esc(p.cod_barra || '—')}</b></span><span>Caja: <b>${esc(p.cod_merca)}</b></span><span>${esc(p.xdesc_divi || '')}</span></div></div>
      <button class="btn ghost sm" data-act="del" style="color:var(--bad)">Quitar</button>
    </div>
    <div class="grid3" style="margin-top:.7rem">
      <div><label class="f">Vencimiento *</label><input class="inp ${d.vencimiento ? '' : 'err'}" type="date" data-f="vencimiento" min="2000-01-01" max="2100-12-31" value="${esc(d.vencimiento)}"></div>
      <div><label class="f">Cantidad *</label><input class="inp ${Number(d.cantidad) > 0 ? '' : 'err'}" type="number" inputmode="decimal" min="0" step="any" data-f="cantidad" placeholder="0" value="${esc(d.cantidad)}"></div>
      <div><label class="f">En</label><select class="sel" data-f="unidad">${UNIDADES.map(u => `<option ${u === d.unidad ? 'selected' : ''}>${u}</option>`).join('')}</select></div>
    </div>
    <input class="inp" style="margin-top:.55rem" data-f="nota" maxlength="200" placeholder="${d.unidad === 'Unidad' ? 'Observación (opcional)' : `Excepción: ¿cuántas unidades trae cada ${d.unidad.toLowerCase()}?`}" value="${esc(d.nota)}">
    <div class="row sp" style="margin-top:.6rem"><button class="btn ghost sm" data-act="dup">+ Otro vencimiento</button><span class="rk">${d.vencimiento ? riskChip(d.vencimiento) : ''}</span></div>
  </div>`;
}
function vLista() {
  const inc = U.draft.filter(d => !completo(d)).length;
  $('#u-body').innerHTML = `
    <div class="row sp wrap" style="margin-bottom:.8rem"><div><h2>Mi lista</h2><div class="xs mut"><span id="u-saved">Guardado</span> · se guarda sola mientras escribís</div></div>
      <button class="btn" id="go-env" ${U.draft.length ? '' : 'disabled'}>Revisar y enviar</button></div>
    ${inc ? `<div class="alert warn" style="margin-bottom:.8rem">Te faltan completar <b>${inc}</b> producto${inc > 1 ? 's' : ''} (vencimiento y cantidad).</div>` : ''}
    <div id="items">${U.draft.length ? U.draft.map(cardItem).join('') : `<div class="empty card"><div style="font-size:2rem">📦</div><p>Todavía no agregaste productos.<br>Buscalos y tocá <b>+ Agregar</b>.</p><button class="btn" id="go-bus">Ir al buscador</button></div>`}</div>`;
  const g = $('#go-env'); if (g) g.onclick = () => userTab('enviar');
  const b = $('#go-bus'); if (b) b.onclick = () => userTab('buscar');
  const box = $('#items');
  box.addEventListener('input', e => {
    const f = e.target.dataset.f; if (!f) return;
    const card = e.target.closest('[data-id]'), d = U.draft.find(x => x.id === card.dataset.id); if (!d) return;
    d[f] = e.target.value;
    if (f === 'vencimiento') { e.target.classList.toggle('err', !d.vencimiento); $('.rk', card).innerHTML = d.vencimiento ? riskChip(d.vencimiento) : ''; }
    if (f === 'cantidad') e.target.classList.toggle('err', !(Number(d.cantidad) > 0));
    if (f === 'unidad') $('[data-f=nota]', card).placeholder = d.unidad === 'Unidad' ? 'Observación (opcional)' : `Excepción: ¿cuántas unidades trae cada ${d.unidad.toLowerCase()}?`;
    card.classList.toggle('inc', !completo(d)); card.classList.toggle('okk', completo(d));
    programarGuardado(d.id); actualizarBadges();
  });
  box.addEventListener('click', async e => {
    const a = e.target.closest('[data-act]'); if (!a) return;
    const card = a.closest('[data-id]'), d = U.draft.find(x => x.id === card.dataset.id); if (!d) return;
    if (a.dataset.act === 'del') {
      U.draft = U.draft.filter(x => x !== d); card.remove(); actualizarBadges();
      const { error } = await sb.from('borrador_items').delete().eq('id', d.id);
      if (error) toast('No se pudo quitar: ' + errMsg(error), 'bad'); else sb.rpc('log_event', { p_evento: 'item_eliminado', p_detalle: { cod_merca: d.cod_merca } });
      if (!U.draft.length) vLista();
    } else if (a.dataset.act === 'dup') {
      const n = { id: uid(), cod_merca: d.cod_merca, vencimiento: '', cantidad: '', unidad: d.unidad, nota: '' };
      U.draft.splice(U.draft.indexOf(d), 0, n);
      const { error } = await sb.from('borrador_items').insert({ id: n.id, user_id: S.me.id, cod_merca: n.cod_merca, unidad: n.unidad });
      if (error) toast(errMsg(error), 'bad');
      vLista(); actualizarBadges();
      const el = $(`[data-id="${n.id}"] [data-f=vencimiento]`); el && el.focus();
    }
  });
}

/* ---------- 3. REVISAR Y ENVIAR ---------- */
function vEnviar() {
  if (U.last && U.last.fresh) return vExito();
  const inc = U.draft.filter(d => !completo(d));
  const ord = [...U.draft].sort((a, b) => (a.vencimiento || '9').localeCompare(b.vencimiento || '9'));
  $('#u-body').innerHTML = `
    <h2 style="margin-bottom:.2rem">Revisá antes de enviar</h2>
    <div class="xs mut" style="margin-bottom:.8rem">${U.draft.length} ítem${U.draft.length === 1 ? '' : 's'} · ordenados por fecha de vencimiento</div>
    ${!U.draft.length ? `<div class="empty card">No hay productos en tu lista.<br><button class="btn" style="margin-top:.8rem" id="go-bus">Buscar productos</button></div>` : `
    ${inc.length ? `<div class="alert bad" style="margin-bottom:.8rem"><b>Faltan datos en ${inc.length} producto${inc.length > 1 ? 's' : ''}.</b> No se puede enviar hasta completarlos.
        <div style="margin-top:.4rem">${inc.slice(0, 6).map(d => `<div class="sm">• ${esc((U.byCod.get(d.cod_merca) || {}).xdesc)} <button class="btn ghost sm" data-fix="${esc(d.id)}">Completar</button></div>`).join('')}${inc.length > 6 ? `<div class="sm">…y ${inc.length - 6} más</div>` : ''}</div></div>` : '<div class="alert ok" style="margin-bottom:.8rem">Todo completo. Revisá y firmá para enviar.</div>'}
    <div class="card" style="padding:0"><div class="tw" style="max-height:none"><table class="t"><thead><tr><th>Producto</th><th>Vence</th><th class="tr">Cant.</th><th></th></tr></thead><tbody>
      ${ord.map(d => { const p = U.byCod.get(d.cod_merca) || {}; return `<tr>
        <td><div class="b">${esc(p.xdesc)}</div><div class="xs mut">${esc(p.cod_barra || '')} · ${esc(p.cod_merca)} · ${esc(p.xdesc_divi || '')}${d.nota ? ' · <i>' + esc(d.nota) + '</i>' : ''}</div></td>
        <td style="white-space:nowrap">${d.vencimiento ? fmtDate(d.vencimiento) + '<div>' + riskChip(d.vencimiento) + '</div>' : '<span class="chip bad">falta</span>'}</td>
        <td class="tr" style="white-space:nowrap">${Number(d.cantidad) > 0 ? esc(nf(d.cantidad)) + '<div class="xs mut">' + esc(d.unidad) + '</div>' : '<span class="chip bad">falta</span>'}</td>
        <td><button class="btn ghost sm" data-fix="${esc(d.id)}">Editar</button></td></tr>`; }).join('')}
    </tbody></table></div></div>
    <div class="card stack" style="margin-top:1rem">
      <div><div class="b">Firma</div><div class="xs mut">Firmá con el dedo dentro del recuadro. Saldrá impresa en el PDF.</div></div>
      <div class="sigwrap"><canvas id="pad"></canvas><div class="hint" id="pad-hint">Firmá acá</div></div>
      <div class="row sp"><button class="btn sec sm" id="pad-clr">Borrar firma</button><span class="xs mut">${esc(fmtDT(new Date().toISOString()))}</span></div>
      <div><label class="f">Aclaración (nombre completo)</label><input class="inp" id="acl" maxlength="80" value="${esc(S.me.full_name)}"></div>
      <label class="row" style="align-items:flex-start;gap:.6rem"><input type="checkbox" id="decl" style="width:22px;height:22px;accent-color:var(--pri);margin-top:2px"><span class="sm">Declaro que los datos son correctos y que los productos fueron verificados físicamente.</span></label>
      <button class="btn block" id="btn-env" style="min-height:52px;font-size:1.05rem" ${inc.length ? 'disabled' : ''}>Firmar y enviar</button>
    </div>`}`;
  const gb = $('#go-bus'); if (gb) gb.onclick = () => userTab('buscar');
  $$('[data-fix]').forEach(b => b.onclick = () => { userTab('lista'); const el = $(`[data-id="${b.dataset.fix}"]`); if (el) { el.scrollIntoView({ block: 'center' }); const f = $('.err', el); f && f.focus(); } });
  if (U.draft.length) { iniciarPad($('#pad')); $('#btn-env').onclick = enviarReporte; }
}
function iniciarPad(cv) {
  cv.width = 900; cv.height = 340;
  const ctx = cv.getContext('2d'); ctx.lineWidth = 6; ctx.lineCap = ctx.lineJoin = 'round'; ctx.strokeStyle = '#111827'; ctx.fillStyle = '#111827';
  let on = false, last = null;
  const pos = e => { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) * cv.width / r.width, y: (e.clientY - r.top) * cv.height / r.height }; };
  const hint = $('#pad-hint');
  if (U.firma) { const im = new Image(); im.onload = () => { ctx.drawImage(im, 0, 0); hint.classList.add('hide'); }; im.src = U.firma; }
  cv.addEventListener('pointerdown', e => { e.preventDefault(); cv.setPointerCapture(e.pointerId); on = true; last = pos(e); ctx.beginPath(); ctx.arc(last.x, last.y, 3, 0, 7); ctx.fill(); hint.classList.add('hide'); });
  cv.addEventListener('pointermove', e => { if (!on) return; e.preventDefault(); const p = pos(e); ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke(); U.firmaLen += Math.hypot(p.x - last.x, p.y - last.y); last = p; });
  const fin = () => { if (on) { on = false; U.firma = cv.toDataURL('image/png'); } };
  cv.addEventListener('pointerup', fin); cv.addEventListener('pointercancel', fin);
  $('#pad-clr').onclick = () => { ctx.clearRect(0, 0, cv.width, cv.height); U.firma = null; U.firmaLen = 0; hint.classList.remove('hide'); };
}
async function enviarReporte() {
  const btn = $('#btn-env');
  const inc = U.draft.filter(d => !completo(d));
  if (inc.length) return toast('Hay productos sin completar', 'bad');
  if (!U.firma || U.firmaLen < 120) return toast('Falta tu firma: firmá con el dedo en el recuadro', 'bad');
  const acl = $('#acl').value.trim();
  if (acl.length < 2) return toast('Escribí tu aclaración (nombre)', 'bad');
  if (!$('#decl').checked) return toast('Marcá la declaración para poder enviar', 'bad');
  btnBusy(btn, true, 'Enviando…');
  const items = U.draft.map(d => ({ cod_merca: d.cod_merca, vencimiento: d.vencimiento, cantidad: Number(d.cantidad), unidad: d.unidad, nota: d.nota || null }));
  const { data, error } = await sb.rpc('enviar_reporte', { p_items: items, p_firma: U.firma, p_aclaracion: acl });
  if (error) { btnBusy(btn, false); return toast('No se pudo enviar: ' + errMsg(error), 'bad', 7000); }
  const [r, it] = await Promise.all([sb.from('reportes').select('*').eq('id', data).single(), sb.from('reporte_items').select('*').eq('reporte_id', data)]);
  U.draft = []; U.firma = null; U.firmaLen = 0;
  U.last = { rep: r.data, items: it.data || [], fresh: true };
  actualizarBadges(); vExito();
}
function vExito() {
  const { rep, items } = U.last;
  $('#u-body').innerHTML = `<div class="card success">
    <div class="big">${IC.check}</div><h2>¡Reporte enviado!</h2>
    <p class="mut">Ya le llegó al administrador con tu firma.<br><b>${items.length}</b> ítems · ${esc(fmtDT(rep.enviado_at))}</p>
    <div class="chip pri" style="margin-bottom:1rem">Código: ${esc(huellaFmt(rep.huella))}</div>
    <div class="stack"><button class="btn block" id="x-pdf">Descargar mi copia (PDF)</button><button class="btn sec block" id="x-xls">Descargar Excel</button><button class="btn ghost block" id="x-new">Hacer un nuevo reporte</button></div></div>`;
  $('#x-pdf').onclick = () => { descargarPDF(rep, items); sb.rpc('log_event', { p_evento: 'descarga_copia', p_detalle: { tipo: 'pdf' } }); };
  $('#x-xls').onclick = async () => { try { await descargarExcelReporte(rep, items); } catch (e) { toast('No se pudo generar el Excel', 'bad'); } };
  $('#x-new').onclick = () => { U.last = null; userTab('buscar'); };
}

/* ---------- 4. MIS ENVÍOS ---------- */
async function vHist() {
  U.last = U.last ? { ...U.last, fresh: false } : null;
  $('#u-body').innerHTML = `<h2 style="margin-bottom:.8rem">Mis envíos</h2><div id="h-box">${loadingHTML()}</div>`;
  const { data, error } = await sb.from('reportes').select('id,periodo,enviado_at,total_items,huella').order('enviado_at', { ascending: false });
  const box = $('#h-box'); if (!box) return;
  if (error) { box.innerHTML = `<div class="alert bad">${esc(errMsg(error))}</div>`; return; }
  box.innerHTML = data.length ? data.map(r => `<div class="card row sp" style="margin-bottom:.6rem"><div><div class="b">${esc(periodoLabel(r.periodo))} · ${r.total_items} ítems</div><div class="xs mut">${esc(fmtDT(r.enviado_at))} · ${esc(huellaFmt(r.huella))}</div></div>
      <div class="row"><button class="btn sec sm" data-pdf="${esc(r.id)}">PDF</button><button class="btn sec sm" data-xls="${esc(r.id)}">Excel</button></div></div>`).join('') : '<div class="empty card">Todavía no enviaste ningún reporte.</div>';
  box.onclick = async e => {
    const b = e.target.closest('[data-pdf],[data-xls]'); if (!b) return;
    const id = b.dataset.pdf || b.dataset.xls; btnBusy(b, true, '…');
    try {
      const [r, it] = await Promise.all([sb.from('reportes').select('*').eq('id', id).single(), sb.from('reporte_items').select('*').eq('reporte_id', id)]);
      if (r.error) throw r.error;
      b.dataset.pdf ? descargarPDF(r.data, it.data) : await descargarExcelReporte(r.data, it.data);
    } catch (err) { toast(errMsg(err), 'bad'); }
    btnBusy(b, false);
  };
}
