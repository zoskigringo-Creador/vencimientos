'use strict';
/* ===== PANEL DEL OWNER / ADMINISTRADOR ===== */
const O = {
  tab: 'resumen', settings: null, stats: [], reps: [], items: [], logs: [], sess: [], drafts: [], prods: [], loaded: {},
  f: { rep: { p: '', u: '', q: '' }, rie: { p: '', n: '', u: '', q: '' }, log: { ev: '', u: '', q: '', d1: '', d2: '' } },
  charts: [], pintar: null, up: null
};
const EV = {
  login_ok: ['Ingreso', 'ok'], login_fail: ['Clave incorrecta', 'bad'], intento_bloqueado: ['Intento bloqueado', 'bad'], logout: ['Salida', ''],
  sesion_cerrada: ['Sesión cerrada', 'warn'], reporte_enviado: ['Reporte enviado', 'pri'], acceso_abierto: ['Acceso ABIERTO', 'ok'], acceso_cerrado: ['Acceso CERRADO', 'bad'],
  usuario_creado: ['Usuario creado', 'pri'], usuario_habilitado: ['Usuario habilitado', 'ok'], usuario_deshabilitado: ['Usuario deshabilitado', 'warn'], usuario_eliminado: ['Usuario eliminado', 'bad'],
  clave_cambiada: ['Clave cambiada', 'warn'], encargado_cambiado: ['Encargado cambiado', ''], base_productos_actualizada: ['Base actualizada', 'pri'],
  limpieza: ['Limpieza de datos', 'warn'], items_agregados: ['Agregó productos', ''], item_eliminado: ['Quitó producto', ''], descarga_copia: ['Descargó copia', '']
};
const LOADERS = {
  settings: async () => { const { data, error } = await sb.from('app_settings').select('*').eq('id', 1).single(); if (error) throw error; O.settings = data; },
  stats: async () => { const { data, error } = await sb.rpc('owner_stats'); if (error) throw error; O.stats = data || []; },
  reps: async () => { O.reps = await fetchAll(() => sb.from('reportes').select('id,user_id,username,full_name,encargado,periodo,enviado_at,aclaracion,total_items,huella').order('enviado_at', { ascending: false }).order('id')); },
  items: async () => { O.items = await fetchAll(() => sb.from('reporte_items').select('id,reporte_id,cod_merca,cod_barra,xdesc,proveedor,categoria,vencimiento,cantidad,unidad,nota').order('id')); },
  logs: async () => { const { data, error } = await sb.from('logs').select('*').order('created_at', { ascending: false }).limit(2500); if (error) throw error; O.logs = data || []; },
  sess: async () => { const { data, error } = await sb.from('sesiones').select('*').order('started_at', { ascending: false }).limit(1500); if (error) throw error; O.sess = data || []; },
  drafts: async () => { O.drafts = await fetchAll(() => sb.from('borrador_items').select('*').order('created_at').order('id')); },
  prods: async () => { O.prods = await fetchAll(() => sb.from('productos').select('*').order('cod_merca')); }
};
const NEEDS = { resumen: ['settings', 'stats', 'reps', 'items', 'sess', 'logs'], vivo: ['stats', 'sess', 'drafts', 'prods'], reportes: ['reps', 'items'], riesgo: ['reps', 'items'], graficos: ['reps', 'items', 'stats'], usuarios: ['stats', 'prods', 'sess'], registros: ['logs', 'stats'], productos: ['prods'] };
const cargar = (...n) => Promise.all(n.filter(x => !O.loaded[x]).map(async x => { await LOADERS[x](); O.loaded[x] = true; }));
const recargar = (...n) => Promise.all(n.map(async x => { await LOADERS[x](); O.loaded[x] = true; }));

const online = s => s && !s.ended_at && !s.kicked && Date.now() - new Date(s.last_seen) < 75000;
const sesAbierta = uid_ => O.sess.find(s => s.user_id === uid_ && online(s));
const usersN = () => O.stats.filter(u => u.role === 'user');
const mesActual = () => periodoDe(new Date().toISOString());
const rowsAll = () => unirItems(O.reps, O.items);
const encargados = () => [...new Set(O.prods.map(p => p.encargado).filter(Boolean))].sort();
const optHtml = (arr, sel, ph) => (ph != null ? `<option value="">${esc(ph)}</option>` : '') + arr.map(x => { const [v, l] = Array.isArray(x) ? x : [x, x]; return `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(l)}</option>`; }).join('');

function chart(id, cfg) { const el = document.getElementById(id); if (!el) return; Chart.defaults.font.family = 'system-ui,sans-serif'; cfg.options = { responsive: true, maintainAspectRatio: false, ...(O.noAnim ? { animation: false } : {}), ...(cfg.options || {}) }; O.charts.push(new Chart(el, cfg)); }
const limpiarCharts = () => { O.charts.forEach(c => c.destroy()); O.charts = []; };
async function callAdmin(body) {
  const { data, error } = await sb.functions.invoke('admin-users', { body });
  if (error) { let m = error.message; try { const j = await error.context.json(); m = j.error || m; } catch (e) { /* */ } throw new Error(m); }
  if (data && data.error) throw new Error(data.error);
  return data;
}
function genClave() { const a = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; const r = crypto.getRandomValues(new Uint32Array(12)); return [...r].map(x => a[x % a.length]).join(''); }
const copiar = async t => { try { await navigator.clipboard.writeText(t); toast('Copiado', 'ok', 1500); } catch (e) { toast('No se pudo copiar', 'bad'); } };

/* ---------- estructura ---------- */
const OTABS = [['resumen', 'Resumen'], ['vivo', 'En vivo'], ['reportes', 'Reportes'], ['riesgo', 'Riesgo'], ['graficos', 'Gráficos'], ['usuarios', 'Usuarios'], ['registros', 'Registros'], ['productos', 'Productos']];
async function renderOwner() {
  setApp(`
    <header class="topbar">
      <div class="avatar">${esc(initials(S.me.full_name))}</div>
      <div class="grow"><div class="b" style="line-height:1.1">${esc(S.me.full_name)}</div><div class="xs mut">Owner · Administrador</div></div>
      <button class="btn sec sm" id="btn-salir">Salir</button>
    </header>
    <nav class="otabs" id="otabs">${OTABS.map(([k, l]) => `<button data-t="${k}" class="${k === O.tab ? 'on' : ''}">${l}</button>`).join('')}</nav>
    <main class="opage" id="o-body"></main>`);
  $('#btn-salir').onclick = () => cerrarSesion('logout');
  $('#otabs').onclick = e => { const b = e.target.closest('[data-t]'); if (b) ownerTab(b.dataset.t); };
  suscribirOwner();
  S.timers.push(setInterval(async () => { if (['vivo', 'resumen'].includes(O.tab)) { try { await recargar('sess'); O.pintar && O.pintar(); } catch (e) { /* */ } } }, 15000));
  ownerTab(O.tab);
}
async function ownerTab(t) {
  O.tab = t; S.view = 'owner:' + t; O.pintar = null; O.sigRes = null; O.noAnim = false; limpiarCharts();
  $$('#otabs [data-t]').forEach(b => b.classList.toggle('on', b.dataset.t === t));
  $('#o-body').innerHTML = loadingHTML();
  try { await cargar(...NEEDS[t]); } catch (e) { $('#o-body').innerHTML = `<div class="alert bad">${esc(errMsg(e))}</div>`; return; }
  if (O.tab !== t) return;
  ({ resumen: tResumen, vivo: tVivo, reportes: tReportes, riesgo: tRiesgo, graficos: tGraficos, usuarios: tUsuarios, registros: tRegistros, productos: tProductos })[t]();
}
function suscribirOwner() {
  const orden = { sesiones: ['sess'], borrador_items: ['drafts'], reportes: ['reps', 'items'], logs: ['logs'], profiles: ['stats'] };
  const pend = new Set();
  const flush = debounce(async () => {
    const n = [...pend].filter(x => O.loaded[x]); pend.clear();
    if (O.loaded.logs && !n.includes('stats') && O.loaded.stats && ['usuarios', 'graficos', 'resumen'].includes(O.tab)) n.push('stats');
    try { await recargar(...n); O.pintar && O.pintar(); } catch (e) { /* reintenta en el próximo evento */ }
  }, 900);
  const ch = sb.channel('owner-live');
  Object.keys(orden).forEach(t => ch.on('postgres_changes', { event: '*', schema: 'public', table: t }, p => {
    orden[t].forEach(x => pend.add(x));
    if (t === 'reportes' && p.eventType === 'INSERT') {
      const r = p.new; const el = toast(`📄 Nuevo reporte de ${r.full_name} (${r.total_items} ítems)`, 'ok', 12000, '<button class="btn sec sm">Ver reporte</button>');
      $('button', el).onclick = async () => { el.remove(); await recargar('reps', 'items'); verReporte(r.id); };
    }
    flush();
  }));
  ch.subscribe(); S.channels.push(ch);
}

/* ====================================================================
   RESUMEN
   ==================================================================== */
function tResumen() {
  O.pintar = pintarResumen; pintarResumen();
}
function pintarResumen() {
  const pa = mesActual(), rows = rowsAll(), vigAct = ultimoPorPeriodo(rows).filter(r => r.rep.periodo === pa);
  const abierto = O.settings.access_open;
  const enLinea = usersN().filter(u => sesAbierta(u.id));
  const hechos = new Set(O.reps.filter(r => r.periodo === pa).map(r => r.user_id));
  const faltan = usersN().filter(u => u.enabled && u.encargado && !hechos.has(u.id));
  const crit = vigAct.filter(r => daysTo(r.vencimiento) <= 30).length;
  const hace24 = Date.now() - 864e5;
  const bloq = O.logs.length ? O.logs.filter(l => ['intento_bloqueado', 'login_fail'].includes(l.evento) && new Date(l.created_at) > hace24).length : null;
  const res = resumenPorPeriodo(rows);
  const cnt = NIVELES.map(n => vigAct.filter(r => nivel(daysTo(r.vencimiento)) === n).length);
  // si los datos no cambiaron, no se vuelve a dibujar (evita que los gráficos parpadeen cada 15 s)
  const sig = JSON.stringify([abierto, enLinea.map(u => u.id), hechos.size, usersN().filter(u => u.encargado).length, vigAct.length, crit, bloq, faltan.map(u => u.id), res.map(r => [r.periodo, r.items, r.reportes]), cnt]);
  if (sig === O.sigRes && $('#c1') && O.charts.length) return;
  O.sigRes = sig; limpiarCharts();
  $('#o-body').innerHTML = `
    <div class="access ${abierto ? '' : 'closed'}"><div class="grow"><div class="b" style="font-size:1.15rem">${abierto ? 'Acceso ABIERTO' : 'Acceso CERRADO'}</div>
      <div class="sm" style="opacity:.9">${abierto ? 'Los usuarios habilitados pueden ingresar y trabajar.' : 'Nadie (salvo vos) puede ingresar. Los conectados fueron desconectados.'}</div></div>
      <label class="sw"><input type="checkbox" id="sw-acc" ${abierto ? 'checked' : ''} aria-label="Interruptor de acceso"><span></span></label></div>
    <div class="kpis" style="margin-top:.8rem">
      <div class="kpi ok"><div class="l">En línea ahora</div><div class="v">${enLinea.length}</div><div class="xs mut">${enLinea.map(u => esc(u.full_name.split(' ')[0])).join(', ') || '—'}</div></div>
      <div class="kpi"><div class="l">Reportes ${esc(periodoLabel(pa))}</div><div class="v">${hechos.size}<span class="mut" style="font-size:1rem"> / ${usersN().filter(u => u.encargado).length}</span></div><div class="xs mut">usuarios que ya enviaron</div></div>
      <div class="kpi"><div class="l">Ítems reportados (mes)</div><div class="v">${vigAct.length}</div></div>
      <div class="kpi bad"><div class="l">Vencidos o ≤ 30 días</div><div class="v">${crit}</div></div>
      <div class="kpi ${bloq ? 'bad' : ''}"><div class="l">Intentos fallidos 24 h</div><div class="v">${bloq ?? '—'}</div><div class="xs mut">clave errada o acceso bloqueado</div></div>
    </div>
    <div class="card" style="margin-top:.8rem"><div class="b" style="margin-bottom:.4rem">Pendientes de enviar en ${esc(periodoLabel(pa))}</div>
      ${faltan.length ? faltan.map(u => `<span class="chip warn" style="margin:.15rem">${esc(u.full_name)}</span>`).join('') : '<span class="chip ok">Todos enviaron su reporte</span>'}</div>
    <div class="charts" style="margin-top:.8rem">
      <div class="card"><div class="b">Ítems reportados por mes</div><div class="cbox"><canvas id="c1"></canvas></div></div>
      <div class="card"><div class="b">Riesgo actual (${esc(periodoLabel(pa))})</div><div class="cbox"><canvas id="c2"></canvas></div></div>
    </div>`;
  $('#sw-acc').onchange = async e => {
    const val = e.target.checked;
    if (!val && !(await confirmar('¿Cerrar el acceso? Los usuarios conectados serán desconectados ahora mismo.', { si: 'Cerrar acceso', peligro: true }))) { e.target.checked = true; return; }
    const { error } = await sb.from('app_settings').update({ access_open: val }).eq('id', 1);
    if (error) { e.target.checked = !val; return toast(errMsg(error), 'bad'); }
    O.settings.access_open = val; toast(val ? 'Acceso abierto' : 'Acceso cerrado', 'ok'); pintarResumen();
  };
  chart('c1', { type: 'bar', data: { labels: res.map(r => periodoLabel(r.periodo)), datasets: [{ label: 'Ítems', data: res.map(r => r.items), backgroundColor: '#0f766e', borderRadius: 6 }] }, options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } } });
  chart('c2', { type: 'doughnut', data: { labels: NIVELES, datasets: [{ data: cnt, backgroundColor: NIVELES.map(n => NIVEL_COLOR[n]) }] }, options: { plugins: { legend: { position: 'bottom' } }, cutout: '62%' } });
  O.noAnim = true;
}

/* ====================================================================
   EN VIVO
   ==================================================================== */
function tVivo() { O.pintar = pintarVivo; pintarVivo(); }
function pintarVivo() {
  const us = usersN().map(u => ({ u, s: sesAbierta(u.id), dr: O.drafts.filter(d => d.user_id === u.id) }))
    .sort((a, b) => (!!b.s - !!a.s) || a.u.full_name.localeCompare(b.u.full_name));
  const n = us.filter(x => x.s).length;
  $('#o-body').innerHTML = `
    <div class="row sp wrap" style="margin-bottom:.8rem"><div><h2>En vivo</h2><div class="xs mut">${n} conectado${n === 1 ? '' : 's'} ahora · se actualiza solo</div></div>
      <button class="btn" id="v-all" ${n ? '' : 'disabled'}>Enviar aviso a todos los conectados</button></div>
    <div class="card" style="padding:0"><div class="tw"><table class="t"><thead><tr><th>Usuario</th><th>Estado</th><th>Pantalla</th><th>Conectado</th><th class="tr">Borrador</th><th></th></tr></thead><tbody>
    ${us.map(({ u, s, dr }) => { const inc = dr.filter(d => !(d.vencimiento && Number(d.cantidad) > 0)).length; return `<tr>
      <td><div class="b">${esc(u.full_name)}</div><div class="xs mut">${esc(u.username)} · ${esc(u.encargado || 'sin encargado')}</div></td>
      <td><span class="row" style="gap:.4rem"><span class="dot ${s ? 'on' : ''}"></span>${s ? 'En línea' : (u.enabled ? 'Desconectado' : '<span class="chip warn">Deshabilitado</span>')}</span>${!s && u.ultimo_acceso ? `<div class="xs mut">Últ. acceso ${esc(fmtDT(u.ultimo_acceso))}</div>` : ''}</td>
      <td>${s ? esc({ buscar: 'Buscando', lista: 'Cargando datos', enviar: 'Revisando / firmando', hist: 'Mis envíos' }[s.vista] || s.vista || '—') : '—'}</td>
      <td>${s ? esc(fmtDur((Date.now() - new Date(s.started_at)) / 1000)) + `<div class="xs mut">desde ${esc(fmtTime(s.started_at))}</div>` : '—'}</td>
      <td class="tr">${dr.length ? `<b>${dr.length}</b> ítems${inc ? `<div class="xs" style="color:var(--bad)">${inc} incompletos</div>` : ''}` : '<span class="mut">—</span>'}</td>
      <td class="tr" style="white-space:nowrap"><button class="btn sec sm" data-draft="${esc(u.id)}" ${dr.length ? '' : 'disabled'}>Ver / editar</button>
        ${s ? `<button class="btn sec sm" data-msg="${esc(u.id)}">Mensaje</button><button class="btn bad sm" data-kick="${esc(u.id)}">Expulsar</button>` : ''}</td></tr>`; }).join('') || '<tr><td colspan="6" class="empty">Todavía no hay usuarios. Creálos en la pestaña “Usuarios”.</td></tr>'}
    </tbody></table></div></div>`;
  $('#v-all').onclick = () => modalMensaje(null);
  $('#o-body').onclick = async e => {
    const b = e.target.closest('[data-draft],[data-msg],[data-kick]'); if (!b) return;
    if (b.dataset.draft) modalBorrador(b.dataset.draft);
    else if (b.dataset.msg) modalMensaje(b.dataset.msg);
    else if (await confirmar('¿Expulsar a este usuario ahora?', { si: 'Expulsar', peligro: true })) {
      const { error } = await sb.from('sesiones').update({ kicked: true }).eq('user_id', b.dataset.kick).is('ended_at', null);
      toast(error ? errMsg(error) : 'Usuario expulsado', error ? 'bad' : 'ok');
    }
  };
}
function modalMensaje(uid_) {
  const u = uid_ ? O.stats.find(x => x.id === uid_) : null;
  const m = modal(`<h2>${u ? 'Mensaje para ' + esc(u.full_name) : 'Aviso a todos los conectados'}</h2>
    <textarea class="txt" id="m-t" rows="3" maxlength="300" placeholder="Escribí el aviso (máx. 300 caracteres)"></textarea>
    <div class="row sp" style="margin-top:.8rem"><button class="btn sec" id="m-x">Cancelar</button><button class="btn" id="m-ok">Enviar</button></div>`);
  $('#m-x', m).onclick = () => m.close();
  $('#m-ok', m).onclick = async () => {
    const texto = $('#m-t', m).value.trim(); if (!texto) return;
    const { error } = await sb.from('mensajes').insert({ to_user: uid_ || null, texto, created_by: S.me.id });
    if (error) return toast(errMsg(error), 'bad'); toast('Aviso enviado', 'ok'); m.close();
  };
}
async function modalBorrador(userId) {
  const u = O.stats.find(x => x.id === userId);
  const pm = new Map(O.prods.map(p => [p.cod_merca, p]));
  const pintar = () => {
    const dr = O.drafts.filter(d => d.user_id === userId);
    $('#bd-box').innerHTML = dr.length ? `<div class="tw" style="max-height:60vh"><table class="t"><thead><tr><th>Producto</th><th>Vencimiento</th><th>Cantidad</th><th>Unidad</th><th>Obs.</th><th></th></tr></thead><tbody>${dr.map(d => `<tr data-id="${esc(d.id)}">
      <td><div class="b">${esc((pm.get(d.cod_merca) || {}).xdesc || d.cod_merca)}</div><div class="xs mut">${esc(d.cod_merca)}</div></td>
      <td><input type="date" class="inp" data-f="vencimiento" value="${esc(d.vencimiento || '')}" style="min-width:140px"></td>
      <td><input type="number" class="inp" data-f="cantidad" value="${esc(d.cantidad ?? '')}" style="width:90px" min="0" step="any"></td>
      <td><select class="sel" data-f="unidad">${UNIDADES.map(x => `<option ${x === d.unidad ? 'selected' : ''}>${x}</option>`).join('')}</select></td>
      <td><input class="inp" data-f="nota" value="${esc(d.nota || '')}" maxlength="200"></td>
      <td><button class="btn ghost sm" data-del="${esc(d.id)}" style="color:var(--bad)">Quitar</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Sin borrador.</div>';
  };
  const m = modal(`<h2>Borrador de ${esc(u ? u.full_name : '')}</h2><div class="xs mut" style="margin-bottom:.6rem">Lo que está cargando ahora. Podés corregir y el usuario lo verá al recargar su lista.</div><div id="bd-box"></div><div style="margin-top:1rem" class="tr"><button class="btn sec" id="bd-x">Cerrar</button></div>`, { wide: true });
  pintar();
  $('#bd-x', m).onclick = () => m.close();
  m.addEventListener('change', async e => {
    const f = e.target.dataset.f; if (!f) return; const id = e.target.closest('tr').dataset.id;
    let v = e.target.value; if (f === 'cantidad') v = v === '' ? null : Number(v); if (f !== 'cantidad' && v === '') v = null;
    const { error } = await sb.from('borrador_items').update({ [f]: v }).eq('id', id);
    if (error) toast(errMsg(error), 'bad'); else { const d = O.drafts.find(x => x.id === id); if (d) d[f] = v; toast('Guardado', 'ok', 1200); }
  });
  m.addEventListener('click', async e => {
    const b = e.target.closest('[data-del]'); if (!b) return;
    const { error } = await sb.from('borrador_items').delete().eq('id', b.dataset.del);
    if (error) return toast(errMsg(error), 'bad'); O.drafts = O.drafts.filter(d => d.id !== b.dataset.del); pintar();
  });
}

/* ====================================================================
   REPORTES
   ==================================================================== */
function tReportes() {
  const per = [...new Set(O.reps.map(r => r.periodo))].sort().reverse();
  const us = [...new Map(O.reps.map(r => [r.user_id, r.full_name])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  $('#o-body').innerHTML = `
    <div class="row sp wrap" style="margin-bottom:.8rem"><h2>Reportes recibidos</h2>
      <div class="row wrap"><button class="btn sec" id="r-lim">🧹 Limpiar datos de prueba</button><button class="btn" id="r-xl">Excel de auditoría</button></div></div>
    <div class="filters">
      <div><label class="f">Período</label><select class="sel" id="f-p">${optHtml(per.map(p => [p, periodoLabel(p)]), O.f.rep.p, 'Todos')}</select></div>
      <div><label class="f">Usuario</label><select class="sel" id="f-u">${optHtml(us, O.f.rep.u, 'Todos')}</select></div>
      <div><label class="f">Buscar producto en reportes</label><input class="inp" id="f-q" placeholder="descripción o código" value="${esc(O.f.rep.q)}"></div></div>
    <div id="r-box"></div>`;
  O.pintar = pintarReportes;
  $('#f-p').onchange = e => { O.f.rep.p = e.target.value; pintarReportes(); };
  $('#f-u').onchange = e => { O.f.rep.u = e.target.value; pintarReportes(); };
  $('#f-q').oninput = debounce(e => { O.f.rep.q = e.target.value; pintarReportes(); }, 200);
  $('#r-xl').onclick = descargarAuditoria;
  $('#r-lim').onclick = modalLimpiar;
  pintarReportes();
}
function repsFiltrados() {
  const f = O.f.rep, q = norm(f.q).trim();
  const idsQ = q ? new Set(O.items.filter(i => norm([i.xdesc, i.cod_merca, i.cod_barra, i.proveedor].join(' ')).includes(q)).map(i => i.reporte_id)) : null;
  return O.reps.filter(r => (!f.p || r.periodo === f.p) && (!f.u || r.user_id === f.u) && (!idsQ || idsQ.has(r.id)));
}
function pintarReportes() {
  const box = $('#r-box'); if (!box) return;
  const lista = repsFiltrados();
  const crit = id => O.items.filter(i => i.reporte_id === id && daysTo(i.vencimiento) <= 30).length;
  box.innerHTML = `<div class="xs mut" style="margin-bottom:.4rem">${lista.length} reporte${lista.length === 1 ? '' : 's'}</div>
    <div class="card" style="padding:0"><div class="tw"><table class="t"><thead><tr><th>Enviado</th><th>Responsable</th><th>Período</th><th class="tr">Ítems</th><th class="tr">≤30 d / vencidos</th><th>Verificación</th><th></th></tr></thead><tbody>
    ${lista.map(r => { const c = crit(r.id); return `<tr><td>${esc(fmtDT(r.enviado_at))}</td><td><div class="b">${esc(r.full_name)}</div><div class="xs mut">${esc(r.encargado || '')}</div></td><td>${esc(periodoLabel(r.periodo))}</td>
      <td class="tr">${r.total_items}</td><td class="tr">${c ? `<span class="chip bad">${c}</span>` : '<span class="chip ok">0</span>'}</td><td class="xs" style="font-family:monospace">${esc(huellaFmt(r.huella))}</td>
      <td class="tr" style="white-space:nowrap"><button class="btn sec sm" data-ver="${esc(r.id)}">Ver</button> <button class="btn sec sm" data-pdf="${esc(r.id)}">PDF</button> <button class="btn sec sm" data-xls="${esc(r.id)}">Excel</button> <button class="btn sec sm" data-borrar="${esc(r.id)}" title="Borrar este reporte" style="color:var(--bad,#b91c1c)">Borrar</button></td></tr>`; }).join('') || '<tr><td colspan="7" class="empty">Sin reportes con esos filtros.</td></tr>'}
    </tbody></table></div></div>`;
  box.onclick = async e => {
    const bd = e.target.closest('[data-borrar]');
    if (bd) {
      const r = O.reps.find(x => x.id === bd.dataset.borrar); if (!r) return;
      if (!(await confirmar(`¿Borrar el reporte de ${r.full_name} (${periodoLabel(r.periodo)}, ${r.total_items} ítems)? No se puede deshacer.`, { si: 'Borrar', peligro: true }))) return;
      btnBusy(bd, true, '…');
      try { await limpiarDatos({ p_reportes: [r.id] }); toast('Reporte borrado', 'ok'); } catch (err) { toast(errMsg(err), 'bad'); btnBusy(bd, false); }
      return;
    }
    const b = e.target.closest('[data-ver],[data-pdf],[data-xls]'); if (!b) return;
    const id = b.dataset.ver || b.dataset.pdf || b.dataset.xls;
    if (b.dataset.ver) return verReporte(id);
    btnBusy(b, true, '…');
    try { const { rep, items } = await reporteCompleto(id); b.dataset.pdf ? descargarPDF(rep, items) : await descargarExcelReporte(rep, items); } catch (err) { toast(errMsg(err), 'bad'); }
    btnBusy(b, false);
  };
}
async function limpiarDatos(args) {
  const { data, error } = await sb.rpc('owner_limpiar', args); if (error) throw error;
  await recargar(...['reps', 'items', 'logs', 'sess', 'drafts', 'stats'].filter(x => O.loaded[x]));
  O.sigRes = null; O.pintar && O.pintar();
  return data;
}
function modalLimpiar() {
  const nR = O.reps.length;
  const m = modal(`<h2>Limpiar datos de prueba</h2>
    <p class="sm mut">Elegí qué borrar. <b>No se puede deshacer.</b> Los usuarios, la base de productos y los ajustes no se tocan.</p>
    <label class="row" style="gap:.5rem;margin:.5rem 0"><input type="checkbox" id="lm-r" checked> <span><b>Todos los reportes</b> (${nR}) y sus ítems</span></label>
    <label class="row" style="gap:.5rem;margin:.5rem 0"><input type="checkbox" id="lm-l" checked> <span><b>Registros / bitácora</b> (${O.logs.length}${O.logs.length >= 2500 ? '+' : ''} eventos)</span></label>
    <label class="row" style="gap:.5rem;margin:.5rem 0"><input type="checkbox" id="lm-s" checked> <span><b>Historial de sesiones</b> (tiempo de uso; se conservan las sesiones activas ahora)</span></label>
    <label class="row" style="gap:.5rem;margin:.5rem 0"><input type="checkbox" id="lm-b" checked> <span><b>Borradores en curso</b> de los usuarios (productos aún sin enviar)</span></label>
    <label class="f" style="margin-top:.8rem">Para confirmar, escribí BORRAR</label><input class="inp" id="lm-t" autocomplete="off" placeholder="BORRAR">
    <div class="row sp" style="margin-top:1rem"><button class="btn sec" id="lm-x">Cancelar</button><button class="btn bad" id="lm-ok" disabled>Borrar seleccionado</button></div>`);
  const ok = $('#lm-ok', m), t = $('#lm-t', m);
  const chk = () => { ok.disabled = t.value.trim().toUpperCase() !== 'BORRAR' || !$$('input[type=checkbox]', m).some(c => c.checked); };
  t.oninput = chk; m.addEventListener('change', chk);
  $('#lm-x', m).onclick = () => m.close();
  ok.onclick = async () => {
    btnBusy(ok, true, 'Borrando…');
    try {
      const r = await limpiarDatos({ p_todos_reportes: $('#lm-r', m).checked, p_logs: $('#lm-l', m).checked, p_sesiones: $('#lm-s', m).checked, p_borradores: $('#lm-b', m).checked });
      m.close(); toast(`Listo: ${r.reportes} reportes, ${r.registros} registros, ${r.sesiones} sesiones y ${r.borradores} borradores borrados`, 'ok', 8000);
    } catch (e) { toast(errMsg(e), 'bad'); btnBusy(ok, false); }
  };
}
async function reporteCompleto(id) {
  const [r, it] = await Promise.all([sb.from('reportes').select('*').eq('id', id).single(), sb.from('reporte_items').select('*').eq('reporte_id', id)]);
  if (r.error) throw r.error; if (it.error) throw it.error;
  return { rep: r.data, items: it.data };
}
async function verReporte(id) {
  const m = modal(loadingHTML(), { wide: true });
  try {
    const { rep, items } = await reporteCompleto(id);
    const ord = [...items].sort((a, b) => a.vencimiento.localeCompare(b.vencimiento));
    m.querySelector('.modal').innerHTML = `
      <div class="row sp wrap"><div><h2 style="margin:0">${esc(rep.full_name)} · ${esc(periodoLabel(rep.periodo))}</h2><div class="xs mut">${esc(fmtDT(rep.enviado_at))} · ${items.length} ítems · Verificación <span style="font-family:monospace">${esc(huellaFmt(rep.huella))}</span></div></div>
        <div class="row"><button class="btn sm" id="v-pdf">PDF</button><button class="btn sec sm" id="v-xls">Excel</button><button class="btn sec sm" id="v-x">Cerrar</button></div></div>
      <div class="tw" style="margin-top:.8rem;max-height:50vh"><table class="t"><thead><tr><th>Cód. barra</th><th>Cód. caja</th><th>Descripción</th><th>Proveedor</th><th>Vence</th><th class="tr">Cant.</th><th>Unidad</th><th>Obs.</th></tr></thead><tbody>
      ${ord.map(i => `<tr><td>${esc(i.cod_barra || '')}</td><td>${esc(i.cod_merca)}</td><td>${esc(i.xdesc)}</td><td>${esc(i.proveedor || '')}</td><td style="white-space:nowrap">${esc(fmtDate(i.vencimiento))}<div>${riskChip(i.vencimiento)}</div></td><td class="tr">${esc(nf(i.cantidad))}</td><td>${esc(i.unidad)}</td><td>${esc(i.nota || '')}</td></tr>`).join('')}</tbody></table></div>
      <div class="row" style="margin-top:.8rem;gap:1rem;align-items:flex-end"><div><div class="xs mut">Firma</div><img src="${esc(rep.firma)}" alt="Firma" style="height:70px;border:1px solid var(--bd);border-radius:8px;background:#fff"></div><div class="sm">${esc(rep.aclaracion || '')}</div></div>`;
    $('#v-x', m).onclick = () => m.close();
    $('#v-pdf', m).onclick = () => descargarPDF(rep, items);
    $('#v-xls', m).onclick = () => descargarExcelReporte(rep, items);
  } catch (e) { m.querySelector('.modal').innerHTML = `<div class="alert bad">${esc(errMsg(e))}</div>`; }
}
async function descargarAuditoria() {
  const btn = $('#r-xl'); btnBusy(btn, true, 'Generando…');
  try {
    await cargar('stats', 'logs');
    const f = O.f.rep, reps = O.reps.filter(r => (!f.p || r.periodo === f.p) && (!f.u || r.user_id === f.u));
    if (!reps.length) { toast('No hay reportes para exportar', 'bad'); return; }
    const ids = new Set(reps.map(r => r.id));
    const titulo = (f.p ? 'Período ' + periodoLabel(f.p) : 'Histórico completo') + (f.u ? ' · ' + reps[0].full_name : '');
    const buf = await crearExcelAuditoria({ reps, items: O.items.filter(i => ids.has(i.reporte_id)), stats: O.stats, logs: O.logs, titulo });
    descargar(new Blob([buf], { type: XLSX_MIME }), `Auditoria_Vencimientos_${f.p || 'historico'}_${todayStr()}.xlsx`);
  } catch (e) { toast('No se pudo generar: ' + errMsg(e), 'bad'); }
  btnBusy(btn, false);
}

/* ====================================================================
   RIESGO (con detecciones automáticas)
   ==================================================================== */
function tRiesgo() {
  const per = [...new Set(O.reps.map(r => r.periodo))].sort().reverse();
  if (!O.f.rie.p || !per.includes(O.f.rie.p)) O.f.rie.p = per[0] || '';
  const us = [...new Map(O.reps.map(r => [r.user_id, r.full_name])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  $('#o-body').innerHTML = `
    <h2 style="margin-bottom:.8rem">Productos con baja rotación y riesgo</h2>
    <div id="alertas"></div>
    <div class="filters" style="margin-top:1rem">
      <div><label class="f">Período</label><select class="sel" id="f-p">${optHtml(per.map(p => [p, periodoLabel(p)]), O.f.rie.p)}</select></div>
      <div><label class="f">Nivel</label><select class="sel" id="f-n">${optHtml(NIVELES, O.f.rie.n, 'Todos')}</select></div>
      <div><label class="f">Usuario</label><select class="sel" id="f-u">${optHtml(us, O.f.rie.u, 'Todos')}</select></div>
      <div><label class="f">Buscar</label><input class="inp" id="f-q" value="${esc(O.f.rie.q)}" placeholder="producto, proveedor…"></div></div>
    <div id="rt"></div>`;
  O.pintar = pintarRiesgo;
  $('#f-p').onchange = e => { O.f.rie.p = e.target.value; pintarRiesgo(); };
  $('#f-n').onchange = e => { O.f.rie.n = e.target.value; pintarRiesgo(); };
  $('#f-u').onchange = e => { O.f.rie.u = e.target.value; pintarRiesgo(); };
  $('#f-q').oninput = debounce(e => { O.f.rie.q = e.target.value; pintarRiesgo(); }, 200);
  pintarRiesgo();
}
function pintarRiesgo() {
  const rows = rowsAll(), al = detectarAlertas(rows);
  const colA = { 'Vencido': 'bad', 'Sin rotación': 'warn', 'Reincidente': 'warn' };
  $('#alertas').innerHTML = `<div class="card"><div class="row sp"><div class="b">Detecciones automáticas</div><span class="chip ${al.length ? 'bad' : 'ok'}">${al.length}</span></div>
    <div class="xs mut" style="margin:.2rem 0 .6rem">Vencidos y críticos, lotes que siguen iguales de un mes a otro (sin rotación) y productos que se repiten 3 o más meses.</div>
    ${al.length ? `<div class="tw" style="max-height:300px"><table class="t"><tbody>${al.slice(0, 80).map(a => `<tr><td><span class="chip ${colA[a.tipo] || 'warn'}">${esc(a.tipo)}</span></td><td><div class="b">${esc(a.r.xdesc)}</div><div class="xs mut">${esc(a.r.proveedor || '')} · ${esc(a.r.rep.full_name)}</div></td><td class="sm">${esc(a.detalle)}</td></tr>`).join('')}</tbody></table></div>${al.length > 80 ? `<div class="xs mut">Mostrando 80 de ${al.length}. El Excel de auditoría incluye todas.</div>` : ''}` : '<div class="chip ok">Sin alertas por ahora</div>'}</div>`;
  const f = O.f.rie, q = norm(f.q).trim();
  const vig = ultimoPorPeriodo(rows).filter(r => r.rep.periodo === f.p && (!f.u || r.rep.user_id === f.u) && (!f.n || nivel(daysTo(r.vencimiento)) === f.n) && (!q || norm([r.xdesc, r.cod_merca, r.cod_barra, r.proveedor].join(' ')).includes(q)))
    .sort((a, b) => a.vencimiento.localeCompare(b.vencimiento));
  const cnt = NIVELES.map(n => [n, vig.filter(r => nivel(daysTo(r.vencimiento)) === n).length]);
  $('#rt').innerHTML = `<div class="row wrap" style="margin-bottom:.5rem">${cnt.map(([n, c]) => `<span class="pill r-${n}">${n}: ${c}</span>`).join('')}<span class="xs mut">${vig.length} ítems</span></div>
    <div class="card" style="padding:0"><div class="tw"><table class="t"><thead><tr><th>Producto</th><th>Proveedor</th><th>Vencimiento</th><th class="tr">Cantidad</th><th>Responsable</th></tr></thead><tbody>
    ${vig.slice(0, 400).map(r => `<tr><td><div class="b">${esc(r.xdesc)}</div><div class="xs mut">${esc(r.cod_barra || '')} · ${esc(r.cod_merca)}</div></td><td>${esc(r.proveedor || '')}</td><td style="white-space:nowrap">${esc(fmtDate(r.vencimiento))}<div>${riskChip(r.vencimiento)}</div></td><td class="tr">${esc(nf(r.cantidad))} <span class="xs mut">${esc(r.unidad)}</span></td><td>${esc(r.rep.full_name)}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">Sin datos para ese filtro.</td></tr>'}</tbody></table></div></div>
    ${vig.length > 400 ? `<div class="xs mut" style="margin-top:.3rem">Mostrando 400 de ${vig.length}. Usá los filtros o el Excel.</div>` : ''}`;
}

/* ====================================================================
   GRÁFICOS
   ==================================================================== */
function tGraficos() { O.pintar = pintarGraficos; pintarGraficos(); }
function pintarGraficos() {
  limpiarCharts();
  const rows = rowsAll(), res = resumenPorPeriodo(rows), vig = ultimoPorPeriodo(rows);
  const lab = res.map(r => periodoLabel(r.periodo)), ult = res.length ? res[res.length - 1].periodo : '';
  const vu = vig.filter(r => r.rep.periodo === ult);
  const porEnc = {}; vu.forEach(r => { porEnc[r.rep.full_name] = (porEnc[r.rep.full_name] || 0) + 1; });
  const porProv = {}; vu.filter(r => daysTo(r.vencimiento) <= 60).forEach(r => { const k = r.proveedor || 'Sin proveedor'; porProv[k] = (porProv[k] || 0) + 1; });
  const topProv = Object.entries(porProv).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const uso = usersN().filter(u => u.sesiones > 0);
  $('#o-body').innerHTML = `<h2 style="margin-bottom:.8rem">Gráficos y línea de tiempo</h2>
    ${res.length ? '' : '<div class="alert info">Todavía no hay reportes. Los gráficos aparecerán cuando lleguen los primeros envíos.</div>'}
    <div class="charts">
      <div class="card"><div class="b">Riesgo por mes (apilado)</div><div class="cbox"><canvas id="g1"></canvas></div></div>
      <div class="card"><div class="b">Ítems de baja rotación por mes</div><div class="cbox"><canvas id="g2"></canvas></div></div>
      <div class="card"><div class="b">Ítems por responsable (${esc(periodoLabel(ult))})</div><div class="cbox"><canvas id="g3"></canvas></div></div>
      <div class="card"><div class="b">Proveedores con más ítems ≤ 60 días</div><div class="cbox"><canvas id="g4"></canvas></div></div>
      <div class="card"><div class="b">Tiempo de uso por usuario (horas)</div><div class="cbox"><canvas id="g5"></canvas></div></div>
    </div>`;
  chart('g1', { type: 'bar', data: { labels: lab, datasets: NIVELES.map(n => ({ label: n, data: res.map(r => r[n]), backgroundColor: NIVEL_COLOR[n] })) }, options: { scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true, ticks: { precision: 0 } } }, plugins: { legend: { position: 'bottom' } } } });
  chart('g2', { type: 'line', data: { labels: lab, datasets: [{ label: 'Ítems', data: res.map(r => r.items), borderColor: '#0f766e', backgroundColor: 'rgba(15,118,110,.15)', fill: true, tension: .3 }, { label: 'Reportes', data: res.map(r => r.reportes), borderColor: '#0ea5e9', tension: .3 }] }, options: { scales: { y: { beginAtZero: true, ticks: { precision: 0 } } }, plugins: { legend: { position: 'bottom' } } } });
  chart('g3', { type: 'bar', data: { labels: Object.keys(porEnc), datasets: [{ data: Object.values(porEnc), backgroundColor: '#14b8a6', borderRadius: 6 }] }, options: { indexAxis: 'y', plugins: { legend: { display: false } }, scales: { x: { beginAtZero: true, ticks: { precision: 0 } } } } });
  chart('g4', { type: 'bar', data: { labels: topProv.map(x => x[0]), datasets: [{ data: topProv.map(x => x[1]), backgroundColor: '#ea580c', borderRadius: 6 }] }, options: { indexAxis: 'y', plugins: { legend: { display: false } }, scales: { x: { beginAtZero: true, ticks: { precision: 0 } } } } });
  chart('g5', { type: 'bar', data: { labels: uso.map(u => u.full_name), datasets: [{ data: uso.map(u => +(u.segundos / 3600).toFixed(2)), backgroundColor: '#7c3aed', borderRadius: 6 }] }, options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } } });
}

/* ====================================================================
   USUARIOS
   ==================================================================== */
function tUsuarios() { O.pintar = pintarUsuarios; pintarUsuarios(); }
function pintarUsuarios() {
  const encs = encargados();
  $('#o-body').innerHTML = `<div class="row sp wrap" style="margin-bottom:.8rem"><div><h2>Usuarios</h2><div class="xs mut">Vos decidís quién entra, con qué clave y qué encargado ve.</div></div><button class="btn" id="u-new">+ Nuevo usuario</button></div>
    <div class="card" style="padding:0"><div class="tw"><table class="t stk"><thead><tr><th>Usuario</th><th>Habilitado</th><th>Encargado (productos)</th><th class="tr">Sesiones</th><th class="tr">Tiempo</th><th>Último acceso</th><th class="tr" title="Ingresos correctos">Ingresos</th><th class="tr" title="Contraseña incorrecta">Clave mal</th><th class="tr" title="Intentó entrar con el acceso global cerrado">Con acceso cerrado</th><th class="tr" title="Intentó entrar estando deshabilitado">Deshabilitado</th><th class="tr">Reportes</th><th></th></tr></thead><tbody>
    ${O.stats.map(u => { const on = !!sesAbierta(u.id), own = u.role === 'owner'; return `<tr data-id="${esc(u.id)}">
      <td><span class="row" style="gap:.4rem"><span class="dot ${on ? 'on' : ''}"></span><span><span class="b">${esc(u.full_name)}</span> ${own ? '<span class="chip pri">Owner</span>' : ''}<div class="xs mut">${esc(u.username)}</div></span></span></td>
      <td>${own ? '—' : `<label class="sw"><input type="checkbox" data-en ${u.enabled ? 'checked' : ''}><span></span></label>`}</td>
      <td>${own ? '<span class="mut">Todos</span>' : `<select class="sel" data-enc style="min-height:38px;min-width:170px">${optHtml(encs, u.encargado, '— sin asignar —')}</select>`}</td>
      <td class="tr">${u.sesiones}</td><td class="tr" style="white-space:nowrap">${esc(fmtDur(u.segundos))}</td><td style="white-space:nowrap">${u.ultimo_acceso ? esc(fmtDT(u.ultimo_acceso)) : '—'}</td>
      <td class="tr">${u.ingresos_ok}</td><td class="tr">${u.clave_fallida ? `<span class="chip bad">${u.clave_fallida}</span>` : 0}</td><td class="tr">${u.intentos_con_acceso_cerrado ? `<span class="chip warn">${u.intentos_con_acceso_cerrado}</span>` : 0}</td><td class="tr">${u.intentos_usuario_deshabilitado ? `<span class="chip warn">${u.intentos_usuario_deshabilitado}</span>` : 0}</td><td class="tr">${u.reportes}</td>
      <td class="tr" style="white-space:nowrap"><button class="btn sec sm" data-pw>Clave</button>${own ? '' : ` <button class="btn ghost sm" data-del style="color:var(--bad)">Eliminar</button>`}</td></tr>`; }).join('')}
    </tbody></table></div></div>`;
  $('#u-new').onclick = modalNuevoUsuario;
  const box = $('#o-body');
  box.onchange = async e => {
    const tr = e.target.closest('tr[data-id]'); if (!tr) return; const id = tr.dataset.id, u = O.stats.find(x => x.id === id);
    if (e.target.matches('[data-en]')) {
      const val = e.target.checked;
      if (!val && !(await confirmar(`¿Deshabilitar a ${u.full_name}? No podrá ingresar y se lo desconecta.`, { si: 'Deshabilitar', peligro: true }))) { e.target.checked = true; return; }
      const { error } = await sb.from('profiles').update({ enabled: val }).eq('id', id);
      if (error) { e.target.checked = !val; return toast(errMsg(error), 'bad'); }
      u.enabled = val; toast(val ? 'Usuario habilitado' : 'Usuario deshabilitado', 'ok');
    } else if (e.target.matches('[data-enc]')) {
      const { error } = await sb.from('profiles').update({ encargado: e.target.value || null }).eq('id', id);
      if (error) return toast(errMsg(error), 'bad'); u.encargado = e.target.value || null; toast('Encargado actualizado', 'ok');
    }
  };
  box.onclick = async e => {
    const tr = e.target.closest('tr[data-id]'); if (!tr) return; const id = tr.dataset.id, u = O.stats.find(x => x.id === id);
    if (e.target.closest('[data-pw]')) modalClave(u);
    else if (e.target.closest('[data-del]') && await confirmar(`¿Eliminar a ${u.full_name}? Solo se puede si nunca envió reportes.`, { si: 'Eliminar', peligro: true })) {
      try { await callAdmin({ action: 'delete', user_id: id }); toast('Usuario eliminado', 'ok'); await recargar('stats'); pintarUsuarios(); } catch (err) { toast(errMsg(err), 'bad', 7000); }
    }
  };
}
function modalNuevoUsuario() {
  const encs = encargados();
  const m = modal(`<h2>Nuevo usuario</h2><div class="stack">
    <div><label class="f">Nombre completo</label><input class="inp" id="n-nom" maxlength="80" placeholder="Ej: Ezequiel Jara"></div>
    <div><label class="f">Usuario (para ingresar)</label><input class="inp" id="n-usr" maxlength="30" autocapitalize="off" placeholder="ej: ejara"></div>
    <div><label class="f">Encargado (qué productos ve)</label><select class="sel" id="n-enc">${optHtml(encs, '', '— asignar después —')}</select></div>
    <div><label class="f">Contraseña (la entregás vos)</label><div class="row"><input class="inp" id="n-pw" value="${esc(genClave())}" maxlength="72" autocomplete="off" spellcheck="false" style="font-family:monospace"><button class="btn sec" id="n-gen" type="button">Generar</button></div><div class="xs mut" style="margin-top:.2rem">Mínimo 8 caracteres. Se recomienda la generada (larga y al azar).</div></div>
    <div class="row sp"><button class="btn sec" id="n-x">Cancelar</button><button class="btn" id="n-ok">Crear usuario</button></div></div>`);
  const sug = n => { const p = norm(n).replace(/[^a-z ]/g, '').split(/\s+/).filter(Boolean); return p.length ? (p[0][0] + (p.length > 1 ? p[p.length - 1] : p[0].slice(1))).slice(0, 28) : ''; };
  let tocado = false;
  $('#n-usr', m).oninput = () => { tocado = true; };
  $('#n-nom', m).oninput = e => { if (!tocado) { let b = sug(e.target.value), x = b, i = 2; while (O.stats.some(u => u.username === x)) x = b + i++; $('#n-usr', m).value = x; } };
  $('#n-enc', m).onchange = e => { const nm = $('#n-nom', m); if (!nm.value && e.target.value) { nm.value = e.target.value.toLowerCase().replace(/\b\w/g, c => c.toUpperCase()); nm.oninput({ target: nm }); } };
  $('#n-gen', m).onclick = () => { $('#n-pw', m).value = genClave(); };
  $('#n-x', m).onclick = () => m.close();
  $('#n-ok', m).onclick = async () => {
    const body = { action: 'create', full_name: $('#n-nom', m).value.trim(), username: $('#n-usr', m).value.trim().toLowerCase(), encargado: $('#n-enc', m).value || null, password: $('#n-pw', m).value };
    const btn = $('#n-ok', m); btnBusy(btn, true, 'Creando…');
    try {
      await callAdmin(body);
      await recargar('stats');
      m.querySelector('.modal').innerHTML = credencialesHTML(body.full_name, body.username, body.password);
      $('#c-copy', m).onclick = () => copiar(`Sistema de Vencimientos\nUsuario: ${body.username}\nContraseña: ${body.password}\nIngresá en: ${location.origin}${location.pathname}`);
      $('#c-x', m).onclick = () => { m.close(); O.tab === 'usuarios' && pintarUsuarios(); };
    } catch (e) { toast(errMsg(e), 'bad', 7000); btnBusy(btn, false); }
  };
}
const credencialesHTML = (nom, usr, pw) => `<h2>Usuario creado</h2><div class="alert ok">Entregale estos datos a <b>${esc(nom)}</b>. La contraseña no se vuelve a mostrar.</div>
  <div class="card" style="margin:.8rem 0;font-size:1.05rem"><div>Usuario: <b>${esc(usr)}</b></div><div>Contraseña: <b style="font-family:monospace">${esc(pw)}</b></div></div>
  <div class="row sp"><button class="btn sec" id="c-copy">Copiar datos</button><button class="btn" id="c-x">Listo</button></div>`;
function modalClave(u) {
  const m = modal(`<h2>Nueva contraseña · ${esc(u.full_name)}</h2><div class="stack"><div class="row"><input class="inp" id="p-pw" value="${esc(genClave())}" maxlength="72" spellcheck="false" style="font-family:monospace"><button class="btn sec" id="p-gen">Generar</button></div>
    <div class="xs mut">Si el usuario está conectado, se lo desconecta.</div><div class="row sp"><button class="btn sec" id="p-x">Cancelar</button><button class="btn" id="p-ok">Cambiar</button></div></div>`);
  $('#p-gen', m).onclick = () => { $('#p-pw', m).value = genClave(); }; $('#p-x', m).onclick = () => m.close();
  $('#p-ok', m).onclick = async () => {
    const pw = $('#p-pw', m).value, btn = $('#p-ok', m); btnBusy(btn, true, 'Guardando…');
    try { await callAdmin({ action: 'set_password', user_id: u.id, password: pw }); m.querySelector('.modal').innerHTML = credencialesHTML(u.full_name, u.username, pw).replace('Usuario creado', 'Contraseña cambiada');
      $('#c-copy', m).onclick = () => copiar(`Sistema de Vencimientos\nUsuario: ${u.username}\nContraseña: ${pw}\nIngresá en: ${location.origin}${location.pathname}`); $('#c-x', m).onclick = () => m.close();
    } catch (e) { toast(errMsg(e), 'bad', 7000); btnBusy(btn, false); }
  };
}

/* ====================================================================
   REGISTROS (bitácora)
   ==================================================================== */
function tRegistros() {
  const f = O.f.log, us = [...new Set(O.logs.map(l => l.username).filter(Boolean))].sort();
  $('#o-body').innerHTML = `<div class="row sp wrap" style="margin-bottom:.8rem"><div><h2>Registros</h2><div class="xs mut">Todo lo que pasa en el sistema, en tiempo real (últimos ${O.logs.length} eventos).</div></div><button class="btn" id="l-xl">Exportar Excel</button></div>
    <div class="filters">
      <div><label class="f">Evento</label><select class="sel" id="l-ev">${optHtml(Object.entries(EV).map(([k, v]) => [k, v[0]]), f.ev, 'Todos')}</select></div>
      <div><label class="f">Usuario</label><select class="sel" id="l-u">${optHtml(us, f.u, 'Todos')}</select></div>
      <div><label class="f">Desde</label><input type="date" class="inp" id="l-d1" value="${esc(f.d1)}"></div><div><label class="f">Hasta</label><input type="date" class="inp" id="l-d2" value="${esc(f.d2)}"></div>
      <div><label class="f">Buscar</label><input class="inp" id="l-q" value="${esc(f.q)}" placeholder="texto en detalle…"></div></div><div id="l-box"></div>`;
  O.pintar = pintarLogs;
  const on = (id, k, ev = 'onchange') => { $(id)[ev] = e => { f[k] = e.target.value; pintarLogs(); }; };
  on('#l-ev', 'ev'); on('#l-u', 'u'); on('#l-d1', 'd1'); on('#l-d2', 'd2'); $('#l-q').oninput = debounce(e => { f.q = e.target.value; pintarLogs(); }, 200);
  $('#l-xl').onclick = async () => {
    const lista = logsFiltrados(); if (!lista.length) return toast('No hay registros', 'bad');
    const wb = new ExcelJS.Workbook(); wb.creator = CFG.EMPRESA;
    xlTabla(wb, 'Bitácora', { titulo: 'Bitácora de eventos', sub: `${CFG.EMPRESA} · exportado ${fmtDT(new Date().toISOString())} · ${lista.length} eventos`, cols: [{ h: 'Fecha y hora', k: 'created_at', w: 19, t: 'dt' }, { h: 'Usuario', k: 'username', w: 18 }, { h: 'Evento', k: 'ev', w: 26 }, { h: 'Detalle', k: 'det', w: 70, wrap: true }, { h: 'Dispositivo', k: 'ua', w: 40, wrap: true }], rows: lista.map(l => ({ ...l, ev: (EV[l.evento] || [l.evento])[0], det: detalleTxt(l) })) });
    descargar(new Blob([await wb.xlsx.writeBuffer()], { type: XLSX_MIME }), `Bitacora_${todayStr()}.xlsx`);
  };
  pintarLogs();
}
const detalleTxt = l => Object.entries(l.detalle || {}).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${typeof v === 'boolean' ? (v ? 'sí' : 'no') : v}`).join(' · ');
function logsFiltrados() {
  const f = O.f.log, q = norm(f.q).trim();
  return O.logs.filter(l => (!f.ev || l.evento === f.ev) && (!f.u || l.username === f.u) && (!f.d1 || l.created_at.slice(0, 10) >= f.d1) && (!f.d2 || l.created_at.slice(0, 10) <= f.d2) && (!q || norm(detalleTxt(l) + ' ' + (l.username || '')).includes(q)));
}
function pintarLogs() {
  const box = $('#l-box'); if (!box) return; const lista = logsFiltrados();
  box.innerHTML = `<div class="xs mut" style="margin-bottom:.4rem">${lista.length} evento${lista.length === 1 ? '' : 's'}</div><div class="card" style="padding:0"><div class="tw"><table class="t"><thead><tr><th>Fecha y hora</th><th>Usuario</th><th>Evento</th><th>Detalle</th></tr></thead><tbody>
    ${lista.slice(0, 300).map(l => { const [t, c] = EV[l.evento] || [l.evento, '']; return `<tr><td style="white-space:nowrap">${esc(fmtDT(l.created_at))}</td><td>${esc(l.username || '—')}</td><td><span class="chip ${c}">${esc(t)}</span></td><td class="sm">${esc(detalleTxt(l))}</td></tr>`; }).join('') || '<tr><td colspan="4" class="empty">Sin registros.</td></tr>'}</tbody></table></div></div>${lista.length > 300 ? '<div class="xs mut" style="margin-top:.3rem">Mostrando los 300 más recientes. Exportá a Excel para ver todos.</div>' : ''}`;
}

/* ====================================================================
   PRODUCTOS (reemplazo de la base)
   ==================================================================== */
function tProductos() { O.pintar = pintarProductos; pintarProductos(); }
function pintarProductos() {
  const act = O.prods.filter(p => p.activo), sin = act.filter(p => !p.encargado);
  const por = {}; act.forEach(p => { if (p.encargado) por[p.encargado] = (por[p.encargado] || 0) + 1; });
  $('#o-body').innerHTML = `<h2 style="margin-bottom:.8rem">Base de productos</h2>
    <div class="kpis"><div class="kpi"><div class="l">Productos activos</div><div class="v">${act.length}</div></div><div class="kpi ${sin.length ? 'bad' : ''}"><div class="l">Sin encargado</div><div class="v">${sin.length}</div></div>
      ${Object.entries(por).map(([k, v]) => `<div class="kpi"><div class="l">${esc(k)}</div><div class="v">${v}</div></div>`).join('')}</div>
    <div class="card stack" style="margin-top:.8rem"><div><div class="b">Reemplazar / actualizar la base</div><div class="xs mut">Subí el Excel actualizado (mismas columnas: COD_MERCA, XDESC, XDESC_DIVI, ENCARGADO, COD_BARRA…). Los productos que ya no estén se dan de baja sin borrar el historial.</div></div>
      <input type="file" id="up-f" accept=".xlsx" class="inp"><div id="up-prev"></div></div>
    <div class="card" style="margin-top:.8rem"><div class="row sp wrap"><div class="b">Productos sin encargado (${sin.length})</div>${sin.length ? `<div class="row"><select class="sel" id="sa-enc" style="min-width:180px">${optHtml(encargados(), '', 'Asignar todos a…')}</select><button class="btn sm" id="sa-ok">Asignar</button></div>` : ''}</div>
      ${sin.length ? `<div class="tw" style="max-height:340px;margin-top:.6rem"><table class="t"><thead><tr><th>Cód. caja</th><th>Descripción</th><th>Proveedor</th><th>Asignar</th></tr></thead><tbody>${sin.map(p => `<tr data-c="${esc(p.cod_merca)}"><td>${esc(p.cod_merca)}</td><td>${esc(p.xdesc)}</td><td>${esc(p.xdesc_divi || '')}</td><td><select class="sel" data-as style="min-height:36px">${optHtml(encargados(), '', '—')}</select></td></tr>`).join('')}</tbody></table></div>` : '<div class="chip ok" style="margin-top:.5rem">Todos los productos tienen encargado</div>'}</div>`;
  $('#up-f').onchange = leerExcelProductos;
  const ok = $('#sa-ok'); if (ok) ok.onclick = async () => {
    const e = $('#sa-enc').value; if (!e) return toast('Elegí un encargado', 'bad');
    if (!(await confirmar(`¿Asignar ${sin.length} productos a ${e}?`))) return;
    const { error } = await sb.from('productos').update({ encargado: e }).is('encargado', null).eq('activo', true);
    if (error) return toast(errMsg(error), 'bad'); await recargar('prods'); toast('Asignados', 'ok'); pintarProductos();
  };
  $('#o-body').onchange = async ev => {
    const s = ev.target.closest('[data-as]'); if (!s || !s.value) return;
    const c = s.closest('tr').dataset.c; const { error } = await sb.from('productos').update({ encargado: s.value }).eq('cod_merca', c);
    if (error) return toast(errMsg(error), 'bad'); await recargar('prods'); toast('Asignado', 'ok'); pintarProductos();
  };
}
const celdaTxt = c => { let v = c && c.value; if (v == null) return ''; if (typeof v === 'object') v = v.richText ? v.richText.map(x => x.text).join('') : (v.result ?? v.text ?? ''); if (v instanceof Date) return v.toISOString().slice(0, 10); return String(v).trim(); };
async function leerExcelProductos(e) {
  const file = e.target.files[0]; if (!file) return; const box = $('#up-prev');
  if (file.size > 15e6) return toast('Archivo demasiado grande', 'bad');
  box.innerHTML = loadingHTML('Leyendo Excel…');
  try {
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await file.arrayBuffer());
    let ws = wb.worksheets.find(w => /base/i.test(w.name)) || wb.worksheets[0], hr = 0, ix = {};
    for (let r = 1; r <= Math.min(10, ws.rowCount); r++) { const m = {}; ws.getRow(r).eachCell((c, n) => { m[celdaTxt(c).toUpperCase()] = n; }); if (m.COD_MERCA && m.XDESC) { hr = r; ix = m; break; } }
    if (!hr) throw new Error('No encontré las columnas COD_MERCA y XDESC en la primera hoja.');
    const items = [];
    for (let r = hr + 1; r <= ws.rowCount; r++) {
      const g = k => ix[k] ? celdaTxt(ws.getRow(r).getCell(ix[k])) : '';
      const o = { cod_merca: g('COD_MERCA'), cod_barra: g('COD_BARRA'), xdesc: g('XDESC'), xdesc_divi: g('XDESC_DIVI'), categoria: g('CATEGORIA'), linea: g('LINEA'), rel_ucp: Number(g('REL_UCP')) || null, encargado: g('ENCARGADO') };
      if (o.cod_merca && o.xdesc) items.push(o);
    }
    if (!items.length) throw new Error('El archivo no tiene filas válidas.');
    const actual = new Map(O.prods.map(p => [p.cod_merca, p])), nuevosC = new Set(items.map(i => i.cod_merca.toUpperCase()));
    const nuevos = items.filter(i => !actual.has(i.cod_merca.toUpperCase())).length;
    const bajas = O.prods.filter(p => p.activo && !nuevosC.has(p.cod_merca)).length;
    const cambios = items.filter(i => { const a = actual.get(i.cod_merca.toUpperCase()); return a && (a.encargado || '') !== (i.encargado || '').toUpperCase().trim(); }).length;
    const sin = items.filter(i => !i.encargado).length;
    O.up = items;
    box.innerHTML = `<div class="alert info"><b>${items.length}</b> productos leídos de “${esc(ws.name)}”.<br>Nuevos: <b>${nuevos}</b> · Se dan de baja: <b>${bajas}</b> · Cambian de encargado: <b>${cambios}</b> · Sin encargado: <b>${sin}</b></div>
      <div class="row sp" style="margin-top:.6rem"><button class="btn sec" id="up-x">Cancelar</button><button class="btn" id="up-ok">Aplicar cambios</button></div>`;
    $('#up-x').onclick = () => { O.up = null; box.innerHTML = ''; $('#up-f').value = ''; };
    $('#up-ok').onclick = async () => {
      const btn = $('#up-ok'); btnBusy(btn, true, 'Aplicando…');
      const { data, error } = await sb.rpc('sync_productos', { p_items: O.up });
      if (error) { btnBusy(btn, false); return toast(errMsg(error), 'bad', 7000); }
      O.up = null; await recargar('prods'); toast(`Base actualizada: ${data.total} productos (${data.nuevos} nuevos, ${data.dados_de_baja} de baja)`, 'ok', 6000); pintarProductos();
    };
  } catch (err) { box.innerHTML = `<div class="alert bad">${esc(errMsg(err))}</div>`; }
}
