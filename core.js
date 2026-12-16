'use strict';
/* ===== NÚCLEO: utilidades, cliente Supabase, estado global ===== */
if (window.top !== window.self) { document.documentElement.innerHTML = ''; throw new Error('framed'); }   // anti-clickjacking
const CFG = window.APP_CONFIG;
const TZ = 'America/Asuncion';
const sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  realtime: { params: { eventsPerSecond: 10 } }
});

const S = {            // estado de la sesión
  me: null,            // {id, username, full_name, role, encargado}
  sid: null,           // id de sesión (tabla sesiones)
  channels: [],
  timers: [],
  view: null
};

/* ---------- helpers DOM / texto ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const uid = () => crypto.randomUUID();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const nf = n => new Intl.NumberFormat('es-PY', { maximumFractionDigits: 2 }).format(Number(n) || 0);
const initials = n => String(n || '?').split(/\s+/).slice(0, 2).map(x => x[0]).join('').toUpperCase();

/* ---------- fechas (zona Paraguay) ---------- */
const todayStr = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ });            // AAAA-MM-DD
const fmtDate = d => { if (!d) return ''; const [y, m, dd] = String(d).slice(0, 10).split('-'); return `${dd}/${m}/${y}`; };
const fmtDT = iso => iso ? new Date(iso).toLocaleString('es-PY', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
const fmtTime = iso => iso ? new Date(iso).toLocaleTimeString('es-PY', { timeZone: TZ, hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';
const dayNum = s => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / 86400000); };
const daysTo = d => dayNum(d) - dayNum(todayStr());
const periodoDe = iso => new Date(iso).toLocaleDateString('en-CA', { timeZone: TZ }).slice(0, 7);
const periodoLabel = p => { if (!p) return ''; const [y, m] = p.split('-'); return ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'][+m - 1] + ' ' + y; };
const fmtDur = sec => { sec = Math.max(0, Math.round(sec || 0)); const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60); return h ? `${h} h ${m} min` : `${m} min`; };

/* ---------- riesgo por días hasta el vencimiento ---------- */
const NIVELES = ['Vencido', 'Crítico', 'Alto', 'Medio', 'Bajo'];
const NIVEL_COLOR = { Vencido: '#7f1d1d', Crítico: '#dc2626', Alto: '#ea580c', Medio: '#ca8a04', Bajo: '#16a34a' };
const nivel = dias => dias < 0 ? 'Vencido' : dias <= 30 ? 'Crítico' : dias <= 60 ? 'Alto' : dias <= 90 ? 'Medio' : 'Bajo';
const riskChip = (fecha) => { const d = daysTo(fecha), n = nivel(d); return `<span class="pill r-${n}">${n}${d < 0 ? ` (${-d} d)` : ` · ${d} d`}</span>`; };

/* ---------- iconos ---------- */
const IC = {
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  list: '<svg viewBox="0 0 24 24"><path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/></svg>',
  send: '<svg viewBox="0 0 24 24"><path d="m22 2-7 20-4-9-9-4 20-7Z"/><path d="M22 2 11 13"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  box: '<svg viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8 12 3 3 8v8l9 5 9-5V8Z"/><path d="m3 8 9 5 9-5M12 13v8"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="m5 12 5 5 9-10"/></svg>'
};

/* ---------- avisos y ventanas ---------- */
function toast(msg, tipo = '', ms = 4200, extra = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + tipo;
  el.innerHTML = `<div>${esc(msg)}</div>${extra}`;
  $('#toasts').appendChild(el);
  if (ms) setTimeout(() => el.remove(), ms);
  return el;
}
function modal(html, { wide = false, onClose } = {}) {
  const ov = document.createElement('div');
  ov.className = 'ov';
  ov.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">${html}</div>`;
  const close = () => { ov.remove(); onClose && onClose(); };
  ov.addEventListener('mousedown', e => { if (e.target === ov) close(); });
  ov.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  $('#modal-root').appendChild(ov);
  const f = $('input,select,textarea,button', ov); f && f.focus();
  ov.close = close;
  return ov;
}
function confirmar(texto, { si = 'Confirmar', peligro = false } = {}) {
  return new Promise(res => {
    const m = modal(`<h2>${esc(texto)}</h2><div class="row sp" style="margin-top:1rem"><button class="btn sec" data-r="0">Cancelar</button><button class="btn ${peligro ? 'bad' : ''}" data-r="1">${esc(si)}</button></div>`, { onClose: () => res(false) });
    m.addEventListener('click', e => { const b = e.target.closest('[data-r]'); if (b) { res(b.dataset.r === '1'); m.remove(); } });
  });
}
const setApp = html => { $('#app').innerHTML = html; window.scrollTo(0, 0); };
const loadingHTML = (t = 'Cargando…') => `<div class="loading"><div class="spin"></div><div>${esc(t)}</div></div>`;
function btnBusy(btn, busy, txt) { if (!btn) return; if (busy) { btn._t = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<span class="spin" style="width:16px;height:16px;border-width:2px"></span> ' + esc(txt || 'Procesando…'); } else { btn.disabled = false; if (btn._t) btn.innerHTML = btn._t; } }

/* ---------- datos ---------- */
async function fetchAll(build, page = 1000) {            // pagina automáticamente
  let from = 0, out = [];
  for (;;) {
    const { data, error } = await build().range(from, from + page - 1);
    if (error) throw error;
    out = out.concat(data || []);
    if (!data || data.length < page) return out;
    from += page;
  }
}
const errMsg = e => (e && (e.message || e.error_description || e.error)) || 'Error desconocido';

/* ---------- descarga de archivos ---------- */
function descargar(blob, nombre) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = nombre;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}
const safeName = s => String(s).replace(/[^\p{L}\p{N} ._-]/gu, '').replace(/\s+/g, '_');
