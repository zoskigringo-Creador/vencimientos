'use strict';
/* ===== ARRANQUE, LOGIN, SESIÓN, LATIDO, TIEMPO REAL ===== */
const MOTIVOS = {
  cerrado: 'El acceso está cerrado en este momento. Intentá más tarde o avisá al administrador.',
  deshabilitado: 'Tu usuario está deshabilitado. Hablá con el administrador.',
  sin_perfil: 'Este usuario no tiene permisos en el sistema.',
  expulsado: 'El administrador cerró tu sesión.',
  inactividad: 'Tu sesión se cerró por inactividad.',
  sesion_invalida: 'Tu sesión expiró. Ingresá de nuevo.',
  sin_sesion: 'Tu sesión expiró. Ingresá de nuevo.'
};
let ultimaActividad = Date.now();

function renderLogin(msg, tipo = 'bad') {
  setApp(`<div class="login-wrap"><form class="login" id="f-login" autocomplete="on" novalidate>
    <div class="logo">${IC.box.replace('<svg', '<svg stroke-width="1.8" fill="none"')}</div>
    <h1>Control de vencimientos</h1><p class="s">${esc(CFG.EMPRESA)} · Depósito</p>
    ${msg ? `<div class="alert ${tipo}" role="alert" style="margin-bottom:1rem">${esc(msg)}</div>` : ''}
    <div class="stack">
      <div><label class="f" for="l-u">Usuario</label><input class="inp" id="l-u" name="username" autocomplete="username" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="30" required></div>
      <div><label class="f" for="l-p">Contraseña</label><div class="pw"><input class="inp" id="l-p" name="password" type="password" autocomplete="current-password" maxlength="72" required><button type="button" id="l-eye" aria-label="Mostrar contraseña">Ver</button></div></div>
      <button class="btn block" id="l-go" type="submit" style="min-height:50px;font-size:1.05rem">Ingresar</button>
    </div></form></div>`);
  $('#l-eye').onclick = () => { const p = $('#l-p'); const v = p.type === 'password'; p.type = v ? 'text' : 'password'; $('#l-eye').textContent = v ? 'Ocultar' : 'Ver'; };
  $('#f-login').onsubmit = async e => { e.preventDefault(); await hacerLogin($('#l-u').value, $('#l-p').value); };
  $('#l-u').focus();
}
async function hacerLogin(u, p) {
  u = u.trim().toLowerCase();
  const btn = $('#l-go');
  if (!u || !p) return renderLoginMsg('Escribí tu usuario y contraseña.');
  btnBusy(btn, true, 'Ingresando…');
  try {
    const st = await sb.rpc('login_status', { p_username: u });
    if (st.data && st.data.bloqueado) { btnBusy(btn, false); return renderLoginMsg('Demasiados intentos fallidos. Esperá 15 minutos o pedile al administrador que revise tu clave.'); }
    const { error } = await sb.auth.signInWithPassword({ email: `${u.replace(/[^a-z0-9._-]/g, '')}@${CFG.EMAIL_DOMAIN}`, password: p });
    if (error) {
      sb.rpc('report_login_fail', { p_username: u, p_ua: navigator.userAgent.slice(0, 200) });
      btnBusy(btn, false); return renderLoginMsg('Usuario o contraseña incorrectos.');
    }
    await iniciar(false);
  } catch (e) { btnBusy(btn, false); renderLoginMsg('No se pudo conectar. Revisá tu internet e intentá de nuevo.'); }
}
function renderLoginMsg(m) {
  let a = $('#f-login .alert'); const u = $('#l-u').value;
  if (!a) { a = document.createElement('div'); a.className = 'alert bad'; a.style.marginBottom = '1rem'; a.setAttribute('role', 'alert'); $('#f-login .stack').before(a); }
  a.textContent = m; $('#l-p').value = ''; $('#l-p').focus(); $('#l-u').value = u;
}

async function iniciar(resume) {
  setApp(loadingHTML('Ingresando…'));
  const prev = resume ? sessionStorage.getItem('vto_sid') : null;
  const { data, error } = await sb.rpc('start_session', { p_ua: navigator.userAgent.slice(0, 200), p_resume: prev || null });
  if (error || !data || !data.ok) {
    await sb.auth.signOut().catch(() => { });
    sessionStorage.removeItem('vto_sid');
    return renderLogin((data && MOTIVOS[data.motivo]) || 'No se pudo iniciar la sesión.');
  }
  S.me = data; S.sid = data.session_id; S.t0 = Date.now();
  sessionStorage.setItem('vto_sid', S.sid);
  arrancarSesion();
  data.role === 'owner' ? renderOwner() : renderUsuario();
}

function arrancarSesion() {
  latido();
  S.timers.push(setInterval(latido, 30000));
  ['pointerdown', 'keydown', 'touchstart', 'scroll'].forEach(ev => window.addEventListener(ev, () => { ultimaActividad = Date.now(); }, { passive: true }));
  S.timers.push(setInterval(() => {
    if (Date.now() - ultimaActividad > CFG.MINUTOS_INACTIVIDAD * 60000) cerrarSesion('inactividad');
  }, 30000));
  if (S.me.role !== 'owner') {
    const ch = sb.channel('user-live')
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'app_settings' }, p => { if (p.new && p.new.access_open === false) forzarSalida('cerrado'); })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${S.me.id}` }, p => { if (p.new && p.new.enabled === false) forzarSalida('deshabilitado'); })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'mensajes' }, p => {
        if (new Date(p.new.created_at).getTime() < S.t0 - 5000) return;
        const m = modal(`<h2>Mensaje del administrador</h2><p style="font-size:1.05rem">${esc(p.new.texto)}</p><button class="btn block" id="m-ok">Entendido</button>`);
        $('#m-ok', m).onclick = () => m.close();
      }).subscribe();
    S.channels.push(ch);
  }
}
async function latido() {
  if (!S.sid) return;
  const { data, error } = await sb.rpc('heartbeat', { p_session: S.sid, p_vista: S.view });
  const dot = $('#net-dot');
  if (error) { dot && dot.classList.remove('on'); return; }
  dot && dot.classList.add('on');
  if (data && data.ok === false) forzarSalida(data.motivo);
}
function limpiarYRecargar(msg) {
  S.timers.forEach(clearInterval); S.timers = [];
  S.channels.forEach(c => sb.removeChannel(c)); S.channels = [];
  sessionStorage.removeItem('vto_sid');
  if (msg) sessionStorage.setItem('vto_msg', msg);
  location.reload();                         // borra todos los datos en memoria
}
async function forzarSalida(motivo) {
  if (!S.me) return;
  const yo = S.me; S.me = null; S.sid = null;
  try { await sb.auth.signOut(); } catch (e) { /* */ }
  limpiarYRecargar(MOTIVOS[motivo] || 'Tu sesión se cerró.');
}
async function cerrarSesion(motivo) {
  const sid = S.sid; S.me = null; S.sid = null;
  try { if (sid) await sb.rpc('end_session', { p_session: sid, p_motivo: motivo }); } catch (e) { /* */ }
  try { await sb.auth.signOut(); } catch (e) { /* */ }
  limpiarYRecargar(motivo === 'inactividad' ? MOTIVOS.inactividad : '');
}

window.addEventListener('offline', () => { const d = $('#net-dot'); d && d.classList.remove('on'); toast('Sin internet: tus cambios se guardarán cuando vuelva la conexión.', 'bad', 5000); });
window.addEventListener('online', () => { toast('Conexión recuperada', 'ok', 2000); latido(); });
sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT' && S.me) { S.me = null; location.reload(); } });

(async function boot() {
  if (!CFG.SUPABASE_URL || CFG.SUPABASE_URL.includes('TU-PROYECTO') || CFG.SUPABASE_ANON_KEY.includes('TU-CLAVE')) {
    return setApp('<div class="login-wrap"><div class="login"><h1>Falta configurar</h1><p class="s">Editá el archivo <b>config.js</b> con la URL y la clave pública de tu proyecto de Supabase.</p></div></div>');
  }
  const msg = sessionStorage.getItem('vto_msg'); sessionStorage.removeItem('vto_msg');
  const { data: { session } } = await sb.auth.getSession();
  if (session) return iniciar(true);
  renderLogin(msg || '', 'warn');
})();
