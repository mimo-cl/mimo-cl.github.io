/**
 * Registro de usuarios de mis apps (YUNQUE, Nutri, Kine, Mimo, Silla y Contador).
 * Guarda los datos de cada teléfono en la hoja "Registros"
 * y le entrega la lista al Panel solo si trae la clave correcta.
 *
 * Versión 2 (11-dic-2026): además de nombre, celular e ID guarda RUT, fecha de nacimiento,
 * peso, correo y WhatsApp. Son opcionales. El Panel junta por RUT a la misma persona
 * en YUNQUE, Nutri y Kine: el RUT es el identificador del enlace entre las tres apps.
 *
 * CÓMO INSTALARLO (una sola vez):
 * 1. Crea una Planilla de Google nueva (ej: "Registros apps").
 * 2. En la planilla: Extensiones → Apps Script. Borra lo que haya y pega TODO este archivo.
 * 3. Cambia la CLAVE de abajo por una tuya (mínimo 8 letras/números). Es la que usarás en el Panel.
 * 4. Guarda (ícono de disquete).
 * 5. Implementar → Nueva implementación → tipo "Aplicación web".
 *    Ejecutar como: Yo.  Quién tiene acceso: Cualquier persona.  → Implementar → Autorizar.
 * 6. Copia la "URL de la aplicación web" (termina en /exec) y pásasela a Claude.
 * Para actualizar: pega el archivo nuevo SIN cambiar tu CLAVE, guarda, y en
 * Implementar → Administrar implementaciones → Editar → Nueva versión → Implementar (la URL no cambia).
 * Las columnas nuevas se agregan solas a la hoja que ya existe; no se borra nada.
 *
 * QUÉ RECIBE (POST con JSON):
 *   { accion:'registro', app, id, nombre, celular, plat, rut?, nacimiento?, peso?, correo?, whatsapp? }
 *     app        'Yunque' | 'Nutri' | 'Kine' | 'Mimo' | 'Silla' | 'Contador'
 *     rut        con o sin puntos y guion ("12.345.678-5" o "123456785"). Se revisa el dígito verificador
 *                y se guarda como "12345678-5".
 *     nacimiento "AAAA-MM-DD" o "DD-MM-AAAA" (también con /). Edad entre 5 y 110 años.
 *     peso       kilos, de 20 a 300 (acepta "72,5").
 *     correo     se guarda en minúsculas.
 *     whatsapp   igual que celular; un celular chileno de 9 dígitos queda como +569…
 *     Lo que no venga, o venga vacío, no se toca: si la persona ya tenía RUT y la app no lo manda, queda el que estaba.
 *     Respuesta: {ok:true}  o  {ok:false, error:'datos'|'rut'|'nacimiento'|'peso'|'correo'|'whatsapp'|'limite'}
 *   { accion:'borrar', app, id }   borra el registro de ese teléfono (lo manda YUNQUE cuando el socio borra todo).
 *   { accion:'lista', clave }      solo el Panel: devuelve todos los registros.
 *
 * RESPALDO CIFRADO (versión 3, para YUNQUE Kine y las apps que lo usen):
 *   La app cifra en el teléfono, con un código que solo tiene el usuario, y manda solo texto cifrado.
 *   Aquí no se puede leer: sin el código no hay forma de abrirlo.
 *   { accion:'respaldo_subir', app, id, datos }   id = 32 letras hex (huella del código); datos = base64, máx. 2 MB. Reemplaza el anterior.
 *   { accion:'respaldo_bajar', app, id }          → { ok, fecha, datos }  o  { ok:false, error:'no_hay' }
 *   { accion:'respaldo_borrar', app, id }         borra el respaldo.
 *
 * AVANCE DEL PACIENTE (versión 4, para YUNQUE Kine):
 *   El link de la pauta lleva un id al azar (32 letras hex). El paciente marca lo que hizo cada día y su dolor;
 *   el kine lo lee con el mismo id. Aquí no hay nombres ni datos personales: solo el id, la fecha,
 *   los ejercicios marcados, el dolor (0 a 10) y una nota corta.
 *   { accion:'avance_subir', app, id, fecha:'AAAA-MM-DD', hechos:['rod01',…], total, dolor?, nota? }   una fila por día (se reemplaza)
 *   { accion:'avance_ver', app, id }     → { ok, dias:[{ fecha, hechos, total, dolor, nota }] }  últimos 30 días
 *   { accion:'avance_borrar', app, id }  borra todo el avance de esa pauta (cuando el kine borra al paciente).
 */
const CLAVE = 'CAMBIA-ESTA-CLAVE';
const HOJA = 'Registros';
const VERSION = 'registro-4';
const APPS = ['Yunque', 'Nutri', 'Kine', 'Mimo', 'Silla', 'Contador'];
const COLS = ['Fecha de registro', 'App', 'ID', 'Nombre', 'Celular', 'Plataforma', 'Última vez',
  'RUT', 'Fecha de nacimiento', 'Peso (kg)', 'Correo', 'WhatsApp'];
const TEXTO = ['ID', 'Nombre', 'Celular', 'RUT', 'Fecha de nacimiento', 'Correo', 'WhatsApp']; // que la planilla no los convierta en número o fecha
const EXTRA = { rut: 'RUT', nacimiento: 'Fecha de nacimiento', peso: 'Peso (kg)', correo: 'Correo', whatsapp: 'WhatsApp' };

function doGet() { return out_({ ok: true, servicio: 'registro', version: VERSION }); }

function doPost(e) {
  let b = {};
  try { b = JSON.parse(e.postData.contents); } catch (x) { return out_({ ok: false, error: 'json' }); }
  if (b.accion === 'registro') return registro_(b);
  if (b.accion === 'borrar') return borrar_(b);
  if (b.accion === 'lista') return lista_(b);
  if (b.accion === 'respaldo_subir') return respaldoSubir_(b);
  if (b.accion === 'respaldo_bajar') return respaldoBajar_(b);
  if (b.accion === 'respaldo_borrar') return respaldoBorrar_(b);
  if (b.accion === 'avance_subir') return avanceSubir_(b);
  if (b.accion === 'avance_ver') return avanceVer_(b);
  if (b.accion === 'avance_borrar') return avanceBorrar_(b);
  return out_({ ok: false, error: 'accion' });
}

function registro_(b) {
  const app = String(b.app || ''), id = String(b.id || '');
  if (APPS.indexOf(app) < 0 || !/^[A-Za-z0-9_-]{4,40}$/.test(id)) return out_({ ok: false, error: 'datos' });
  const nombre = limpio_(b.nombre, 60), celular = String(b.celular || '').replace(/[^\d+]/g, '').slice(0, 16);
  if (nombre.length < 2 || celular.replace(/\D/g, '').length < 8) return out_({ ok: false, error: 'datos' });
  const plat = limpio_(b.plat, 10);
  const extra = extras_(b);
  if (extra.error) return out_({ ok: false, error: extra.error });
  // freno: máximo 6 envíos por teléfono cada 10 minutos
  const cache = CacheService.getScriptCache(), ck = 'r' + app + id, n = +(cache.get(ck) || 0);
  if (n >= 6) return out_({ ok: false, error: 'limite' });
  cache.put(ck, String(n + 1), 600);

  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    const h = hoja_(), c = columnas_(h), ahora = new Date();
    const fila = filaDe_(h, c, app, id);
    if (fila) {
      const ancho = h.getLastColumn(), r = h.getRange(fila, 1, 1, ancho).getValues()[0];
      r[c['Nombre'] - 1] = nombre; r[c['Celular'] - 1] = celular; r[c['Plataforma'] - 1] = plat; r[c['Última vez'] - 1] = ahora;
      Object.keys(extra.datos).forEach(k => { r[c[EXTRA[k]] - 1] = extra.datos[k]; });
      h.getRange(fila, 1, 1, ancho).setValues([r]);
    } else {
      const r = new Array(h.getLastColumn()).fill('');
      const v = { 'Fecha de registro': ahora, 'App': app, 'ID': id, 'Nombre': nombre, 'Celular': celular, 'Plataforma': plat, 'Última vez': ahora };
      Object.keys(extra.datos).forEach(k => { v[EXTRA[k]] = extra.datos[k]; });
      Object.keys(v).forEach(k => { r[c[k] - 1] = v[k]; });
      h.appendRow(r);
    }
  } finally { lock.releaseLock(); }
  return out_({ ok: true });
}

// Los 5 datos nuevos. Solo se devuelven los que vienen con algo; si alguno viene mal, se avisa cuál.
function extras_(b) {
  const d = {}, hay = k => b[k] != null && String(b[k]).trim() !== '';
  if (hay('rut')) { const r = rut_(b.rut); if (!r) return { error: 'rut' }; d.rut = r; }
  if (hay('nacimiento')) { const f = nacimiento_(b.nacimiento); if (!f) return { error: 'nacimiento' }; d.nacimiento = f; }
  if (hay('peso')) {
    const p = Number(String(b.peso).replace(',', '.'));
    if (!isFinite(p) || p < 20 || p > 300) return { error: 'peso' };
    d.peso = Math.round(p * 10) / 10;
  }
  if (hay('correo')) {
    const m = String(b.correo).trim().toLowerCase();
    if (m.length > 80 || !/^[^\s@"'<>]+@[^\s@"'<>]+\.[a-z]{2,}$/.test(m)) return { error: 'correo' };
    d.correo = m;
  }
  if (hay('whatsapp')) { const w = fono_(b.whatsapp); if (!w) return { error: 'whatsapp' }; d.whatsapp = w; }
  return { datos: d };
}

// RUT chileno con dígito verificador (módulo 11). Devuelve "12345678-5" o '' si no es válido.
function rut_(s) {
  const t = String(s || '').toUpperCase().replace(/[^0-9K]/g, '');
  if (!/^\d{7,8}[0-9K]$/.test(t)) return '';
  const cuerpo = t.slice(0, -1), dv = t.slice(-1);
  let suma = 0, m = 2;
  for (let i = cuerpo.length - 1; i >= 0; i--) { suma += +cuerpo[i] * m; m = m === 7 ? 2 : m + 1; }
  const r = 11 - (suma % 11), esperado = r === 11 ? '0' : r === 10 ? 'K' : String(r);
  return dv === esperado ? String(+cuerpo) + '-' + dv : '';
}

// "AAAA-MM-DD", "DD-MM-AAAA" o "DD/MM/AAAA" → "AAAA-MM-DD"; edad entre 5 y 110 años.
function nacimiento_(s) {
  const t = String(s || '').trim();
  let m = t.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/), y, mo, d;
  if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; }
  else { m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/); if (!m) return ''; d = +m[1]; mo = +m[2]; y = +m[3]; }
  const f = new Date(y, mo - 1, d);
  if (f.getFullYear() !== y || f.getMonth() !== mo - 1 || f.getDate() !== d) return '';
  const hoy = new Date(), edad = (hoy - f) / (365.25 * 864e5);
  if (edad < 5 || edad > 110) return '';
  return y + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0');
}

// Teléfono: solo dígitos; un celular chileno (9 dígitos que parten en 9) queda como +569…
function fono_(s) {
  const d = String(s || '').replace(/\D/g, '');
  if (d.length < 8 || d.length > 15) return '';
  return '+' + (/^9\d{8}$/.test(d) ? '56' + d : d);
}

function borrar_(b) {
  const app = String(b.app || ''), id = String(b.id || '');
  if (APPS.indexOf(app) < 0 || !/^[A-Za-z0-9_-]{4,40}$/.test(id)) return out_({ ok: false, error: 'datos' });
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  let n = 0;
  try {
    const h = hoja_(), c = columnas_(h);
    let f;
    while ((f = filaDe_(h, c, app, id))) { h.deleteRow(f); n++; }
  } finally { lock.releaseLock(); }
  return out_({ ok: true, borrados: n });
}

/* ---------- respaldo cifrado ---------- */
const HOJA_R = 'Respaldos', MAX_R = 2000000, PARTE = 45000;
function respaldoOk_(b) {
  const app = String(b.app || ''), id = String(b.id || '');
  return APPS.indexOf(app) >= 0 && /^[a-f0-9]{32}$/.test(id) ? { app, id } : null;
}
function hojaR_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let h = ss.getSheetByName(HOJA_R);
  if (!h) { h = ss.insertSheet(HOJA_R); h.appendRow(['ID', 'App', 'Fecha', 'Parte', 'Total', 'Datos']); h.setFrozenRows(1); h.getRange(2, 1, h.getMaxRows() - 1, 6).setNumberFormat('@'); }
  return h;
}
function filasR_(h, app, id) {
  const n = h.getLastRow();
  if (n < 2) return [];
  return h.getRange(2, 1, n - 1, 6).getValues().map((r, i) => ({ r, fila: i + 2 })).filter(x => String(x.r[0]) === id && String(x.r[1]) === app);
}
function frenoR_(k, max) {
  const c = CacheService.getScriptCache(), n = +(c.get(k) || 0);
  if (n >= max) return false;
  c.put(k, String(n + 1), 600);
  return true;
}
function respaldoSubir_(b) {
  const k = respaldoOk_(b), d = String(b.datos || '');
  if (!k || !d || d.length > MAX_R || !/^[A-Za-z0-9+/=]+$/.test(d)) return out_({ ok: false, error: 'datos' });
  if (!frenoR_('rs' + k.id, 30)) return out_({ ok: false, error: 'limite' });
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  const fecha = new Date();
  try {
    const h = hojaR_();
    filasR_(h, k.app, k.id).reverse().forEach(x => h.deleteRow(x.fila));
    const partes = [];
    for (let i = 0; i < d.length; i += PARTE) partes.push(d.slice(i, i + PARTE));
    // cada parte parte con «b:» para que la planilla nunca la lea como fórmula (el base64 puede empezar con + o =)
    partes.forEach((p, i) => h.appendRow([k.id, k.app, fecha.toISOString(), i + 1, partes.length, 'b:' + p]));
  } finally { lock.releaseLock(); }
  return out_({ ok: true, fecha: fecha.toISOString(), bytes: d.length });
}
function respaldoBajar_(b) {
  const k = respaldoOk_(b);
  if (!k) return out_({ ok: false, error: 'datos' });
  if (!frenoR_('rb' + k.id, 20)) return out_({ ok: false, error: 'limite' });
  const f = filasR_(hojaR_(), k.app, k.id).map(x => x.r).sort((a, b2) => a[3] - b2[3]);
  if (!f.length) return out_({ ok: false, error: 'no_hay' });
  const total = +f[0][4];
  if (f.length !== total) return out_({ ok: false, error: 'incompleto' });
  const fe = f[0][2];
  return out_({ ok: true, fecha: fe instanceof Date ? fe.toISOString() : String(fe), datos: f.map(r => String(r[5]).replace(/^b:/, '')).join('') });
}
function respaldoBorrar_(b) {
  const k = respaldoOk_(b);
  if (!k) return out_({ ok: false, error: 'datos' });
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  let n = 0;
  try { const h = hojaR_(); filasR_(h, k.app, k.id).reverse().forEach(x => { h.deleteRow(x.fila); n++; }); } finally { lock.releaseLock(); }
  return out_({ ok: true, borrados: n });
}

/* ---------- avance del paciente ---------- */
const HOJA_A = 'Avances', DIAS_A = 30;
function hojaA_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let h = ss.getSheetByName(HOJA_A);
  if (!h) { h = ss.insertSheet(HOJA_A); h.appendRow(['ID', 'App', 'Fecha', 'Hechos', 'Total', 'Dolor', 'Nota', 'Hora']); h.setFrozenRows(1); h.getRange(2, 1, h.getMaxRows() - 1, 8).setNumberFormat('@'); }
  return h;
}
function hoyA_(dd) { const d = new Date(Date.now() + (dd || 0) * 864e5); return Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function fechaA_(x) { return x instanceof Date ? Utilities.formatDate(x, Session.getScriptTimeZone(), 'yyyy-MM-dd') : String(x); }
function avanceSubir_(b) {
  const k = respaldoOk_(b), fecha = String(b.fecha || '');
  if (!k || !/^\d{4}-\d{2}-\d{2}$/.test(fecha) || fecha < hoyA_(-3) || fecha > hoyA_(1)) return out_({ ok: false, error: 'datos' });
  const hechos = Array.isArray(b.hechos) ? b.hechos.map(String) : [];
  if (hechos.length > 40 || hechos.some(x => !/^[A-Za-z0-9_\-]{1,60}$/.test(x))) return out_({ ok: false, error: 'datos' });
  const total = Math.round(+b.total || 0), dolor = b.dolor === '' || b.dolor == null ? '' : Math.round(+b.dolor);
  if (total < 0 || total > 60 || (dolor !== '' && !(dolor >= 0 && dolor <= 10))) return out_({ ok: false, error: 'datos' });
  if (!frenoR_('as' + k.id, 60)) return out_({ ok: false, error: 'limite' });
  const fila = [k.id, k.app, fecha, hechos.join(','), String(total), String(dolor), limpio_(b.nota, 200), new Date().toISOString()];
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    const h = hojaA_(), mias = filasA_(h, k.app, k.id), hoy = mias.filter(x => fechaA_(x.r[2]) === fecha);
    if (hoy.length) h.getRange(hoy[0].fila, 1, 1, 8).setValues([fila]); else h.appendRow(fila);
    // se guardan solo los últimos 60 días de cada pauta
    mias.filter(x => fechaA_(x.r[2]) < hoyA_(-60)).reverse().forEach(x => h.deleteRow(x.fila));
  } finally { lock.releaseLock(); }
  return out_({ ok: true });
}
function filasA_(h, app, id) {
  const n = h.getLastRow();
  if (n < 2) return [];
  return h.getRange(2, 1, n - 1, 8).getValues().map((r, i) => ({ r, fila: i + 2 })).filter(x => String(x.r[0]) === id && String(x.r[1]) === app);
}
function avanceVer_(b) {
  const k = respaldoOk_(b);
  if (!k) return out_({ ok: false, error: 'datos' });
  if (!frenoR_('av' + k.id, 60)) return out_({ ok: false, error: 'limite' });
  const desde = hoyA_(-DIAS_A);
  const dias = filasA_(hojaA_(), k.app, k.id).map(x => x.r).filter(r => fechaA_(r[2]) >= desde)
    .map(r => ({ fecha: fechaA_(r[2]), hechos: String(r[3] || '').split(',').filter(Boolean), total: +r[4] || 0, dolor: r[5] === '' ? null : +r[5], nota: String(r[6] || '') }))
    .sort((a, c) => a.fecha < c.fecha ? -1 : 1);
  return out_({ ok: true, dias });
}
function avanceBorrar_(b) {
  const k = respaldoOk_(b);
  if (!k) return out_({ ok: false, error: 'datos' });
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  let n = 0;
  try { const h = hojaA_(); filasA_(h, k.app, k.id).reverse().forEach(x => { h.deleteRow(x.fila); n++; }); } finally { lock.releaseLock(); }
  return out_({ ok: true, borrados: n });
}

function lista_(b) {
  const cache = CacheService.getScriptCache(), fallos = +(cache.get('fallos') || 0);
  if (fallos >= 10) return out_({ ok: false, error: 'bloqueado' });
  if (CLAVE === 'CAMBIA-ESTA-CLAVE' || String(b.clave || '') !== CLAVE) {
    cache.put('fallos', String(fallos + 1), 900);
    return out_({ ok: false, error: 'clave' });
  }
  const h = hoja_(), c = columnas_(h), n = h.getLastRow();
  const filas = n < 2 ? [] : h.getRange(2, 1, n - 1, h.getLastColumn()).getValues();
  const tz = Session.getScriptTimeZone();
  const f = d => d instanceof Date ? Utilities.formatDate(d, tz, 'yyyy-MM-dd HH:mm') : String(d || '');
  const dia = d => d instanceof Date ? Utilities.formatDate(d, tz, 'yyyy-MM-dd') : String(d || '');
  const v = (r, k) => r[c[k] - 1];
  const lista = filas.filter(r => v(r, 'ID')).map(r => ({
    alta: f(v(r, 'Fecha de registro')), app: String(v(r, 'App')), id: String(v(r, 'ID')), nombre: String(v(r, 'Nombre')),
    celular: String(v(r, 'Celular')), plat: String(v(r, 'Plataforma')), ultima: f(v(r, 'Última vez')),
    rut: String(v(r, 'RUT') || ''), nacimiento: dia(v(r, 'Fecha de nacimiento')),
    peso: v(r, 'Peso (kg)') === '' || v(r, 'Peso (kg)') == null ? null : Number(v(r, 'Peso (kg)')),
    correo: String(v(r, 'Correo') || ''), whatsapp: fonoTxt_(v(r, 'WhatsApp'))
  })).sort((a, b) => a.alta < b.alta ? 1 : -1);
  return out_({ ok: true, version: VERSION, lista: lista });
}

function hoja_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let h = ss.getSheetByName(HOJA);
  if (!h) { h = ss.insertSheet(HOJA); h.appendRow(COLS); h.setFrozenRows(1); }
  return h;
}

// Ubica cada columna por su título. Si a la hoja le falta alguna (hojas de la versión 1), la agrega al final.
function columnas_(h) {
  const ancho = Math.max(h.getLastColumn(), 1);
  const tit = h.getRange(1, 1, 1, ancho).getValues()[0].map(x => String(x).trim());
  const c = {}, props = PropertiesService.getScriptProperties();
  tit.forEach((t, i) => { if (t && !c[t]) c[t] = i + 1; });
  let nuevas = false;
  COLS.forEach(t => {
    if (c[t]) return;
    const col = h.getLastColumn() + 1;
    h.getRange(1, col).setValue(t);
    c[t] = col; nuevas = true;
  });
  // formato de texto: una vez por versión, o cuando se agregan columnas
  if (nuevas || props.getProperty('formato') !== VERSION) {
    TEXTO.forEach(t => h.getRange(2, c[t], Math.max(h.getMaxRows() - 1, 1), 1).setNumberFormat('@'));
    props.setProperty('formato', VERSION);
  }
  return c;
}

// La planilla puede guardar +569… como número y perder el +: se devuelve siempre con +
function fonoTxt_(x) { const d = String(x == null ? '' : x).replace(/\D/g, ''); return d ? '+' + d : ''; }

function filaDe_(h, c, app, id) {
  const n = h.getLastRow();
  if (n < 2) return 0;
  const ids = h.getRange(2, c['ID'], n - 1, 1).getValues(), apps = h.getRange(2, c['App'], n - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === id && String(apps[i][0]) === app) return i + 2;
  return 0;
}

// Quita saltos y evita que la planilla lo lea como fórmula
function limpio_(s, max) { s = String(s || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, max); return /^[=+\-@]/.test(s) ? "'" + s : s; }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

// Ejecuta esta función una vez desde el editor para crear la hoja y dar permisos
function preparar() { hoja_(); columnas_(hoja_()); }
