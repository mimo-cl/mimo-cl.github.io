/**
 * Registro de usuarios de mis apps (YUNQUE, y luego Mimo, Silla y Contador).
 * Guarda nombre, celular e ID de cada teléfono en la hoja "Registros"
 * y le entrega la lista al Panel solo si trae la clave correcta.
 *
 * CÓMO INSTALARLO (una sola vez):
 * 1. Crea una Planilla de Google nueva (ej: "Registros apps").
 * 2. En la planilla: Extensiones → Apps Script. Borra lo que haya y pega TODO este archivo.
 * 3. Cambia la CLAVE de abajo por una tuya (mínimo 8 letras/números). Es la que usarás en el Panel.
 * 4. Guarda (ícono de disquete).
 * 5. Implementar → Nueva implementación → tipo "Aplicación web".
 *    Ejecutar como: Yo.  Quién tiene acceso: Cualquier persona.  → Implementar → Autorizar.
 * 6. Copia la "URL de la aplicación web" (termina en /exec) y pásasela a Claude.
 */
const CLAVE = 'CAMBIA-ESTA-CLAVE';
const HOJA = 'Registros';
const APPS = ['Yunque', 'Mimo', 'Silla', 'Contador'];
const COLS = ['Fecha de registro', 'App', 'ID', 'Nombre', 'Celular', 'Plataforma', 'Última vez'];

function doGet() { return out_({ ok: true, servicio: 'registro' }); }

function doPost(e) {
  let b = {};
  try { b = JSON.parse(e.postData.contents); } catch (x) { return out_({ ok: false, error: 'json' }); }
  if (b.accion === 'registro') return registro_(b);
  if (b.accion === 'lista') return lista_(b);
  return out_({ ok: false, error: 'accion' });
}

function registro_(b) {
  const app = String(b.app || ''), id = String(b.id || '');
  if (APPS.indexOf(app) < 0 || !/^[A-Za-z0-9_-]{4,40}$/.test(id)) return out_({ ok: false, error: 'datos' });
  const nombre = limpio_(b.nombre, 60), celular = String(b.celular || '').replace(/[^\d+]/g, '').slice(0, 16);
  if (nombre.length < 2 || celular.replace(/\D/g, '').length < 8) return out_({ ok: false, error: 'datos' });
  const plat = limpio_(b.plat, 10);
  // freno: máximo 6 envíos por teléfono cada 10 minutos
  const cache = CacheService.getScriptCache(), ck = 'r' + app + id, n = +(cache.get(ck) || 0);
  if (n >= 6) return out_({ ok: false, error: 'limite' });
  cache.put(ck, String(n + 1), 600);

  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    const h = hoja_(), ahora = new Date();
    const f = h.getRange('C:C').createTextFinder(id).matchEntireCell(true).findAll()
      .filter(c => h.getRange(c.getRow(), 2).getValue() === app)[0];
    if (f) h.getRange(f.getRow(), 4, 1, 4).setValues([[nombre, celular, plat, ahora]]);
    else h.appendRow([ahora, app, id, nombre, celular, plat, ahora]);
  } finally { lock.releaseLock(); }
  return out_({ ok: true });
}

function lista_(b) {
  const cache = CacheService.getScriptCache(), fallos = +(cache.get('fallos') || 0);
  if (fallos >= 10) return out_({ ok: false, error: 'bloqueado' });
  if (CLAVE === 'CAMBIA-ESTA-CLAVE' || String(b.clave || '') !== CLAVE) {
    cache.put('fallos', String(fallos + 1), 900);
    return out_({ ok: false, error: 'clave' });
  }
  const h = hoja_(), n = h.getLastRow();
  const filas = n < 2 ? [] : h.getRange(2, 1, n - 1, 7).getValues();
  const tz = Session.getScriptTimeZone(), f = d => d instanceof Date ? Utilities.formatDate(d, tz, 'yyyy-MM-dd HH:mm') : String(d || '');
  const lista = filas.filter(r => r[2]).map(r => ({ alta: f(r[0]), app: r[1], id: String(r[2]), nombre: String(r[3]), celular: String(r[4]), plat: String(r[5]), ultima: f(r[6]) }))
    .sort((a, b) => a.alta < b.alta ? 1 : -1);
  return out_({ ok: true, lista: lista });
}

function hoja_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let h = ss.getSheetByName(HOJA);
  if (!h) { h = ss.insertSheet(HOJA); h.appendRow(COLS); h.setFrozenRows(1); h.getRange('C:E').setNumberFormat('@'); }
  return h;
}
// Quita saltos y evita que la planilla lo lea como fórmula
function limpio_(s, max) { s = String(s || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, max); return /^[=+\-@]/.test(s) ? "'" + s : s; }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
