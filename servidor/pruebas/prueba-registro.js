// Prueba de registro.gs con una planilla simulada:  node servidor/pruebas/prueba-registro.js
const fs = require('fs'), path = require('path'), vm = require('vm');

function planilla() {
  const hojas = {};
  const nueva = nombre => {
    const d = { filas: [], formatos: {} };
    const sh = {
      d,
      appendRow(r) { d.filas.push(r.map(x => typeof x === 'string' && /^\+\d{8,15}$/.test(x) ? Number(x) : x)); }, // como Sheets: +569… queda como número
      setFrozenRows() { },
      getLastRow() { return d.filas.length; },
      getLastColumn() { return d.filas.reduce((m, r) => Math.max(m, r.length), 0); },
      getMaxRows() { return Math.max(d.filas.length, 1000); },
      deleteRow(n) { d.filas.splice(n - 1, 1); },
      getRange(f, c, nf, nc) {
        nf = nf || 1; nc = nc || 1;
        return {
          getValues() { const out = []; for (let i = 0; i < nf; i++) { const r = d.filas[f - 1 + i] || []; const o = []; for (let j = 0; j < nc; j++) o.push(r[c - 1 + j] === undefined ? '' : r[c - 1 + j]); out.push(o); } return out; },
          setValues(v) { v.forEach((r, i) => { const fila = d.filas[f - 1 + i] || (d.filas[f - 1 + i] = []); r.forEach((x, j) => { fila[c - 1 + j] = x; }); }); return this; },
          setValue(x) { const fila = d.filas[f - 1] || (d.filas[f - 1] = []); fila[c - 1] = x; return this; },
          setNumberFormat(fm) { for (let j = 0; j < nc; j++) d.formatos[c + j] = fm; return this; }
        };
      }
    };
    return sh;
  };
  return {
    hojas,
    getActiveSpreadsheet() { return { getSheetByName: n => hojas[n] || null, insertSheet: n => (hojas[n] = nueva(n)) }; },
    nueva
  };
}

function cargar(clave) {
  const SS = planilla(), cache = {}, props = {};
  const ctx = {
    SpreadsheetApp: SS,
    CacheService: { getScriptCache: () => ({ get: k => cache[k] || null, put: (k, v) => { cache[k] = v; } }) },
    LockService: { getScriptLock: () => ({ waitLock() { }, releaseLock() { } }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ t, setMimeType() { return this; } }) },
    Session: { getScriptTimeZone: () => 'America/Santiago' },
    Utilities: { formatDate: (d, tz, f) => { const p = n => String(n).padStart(2, '0'); const s = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); return f === 'yyyy-MM-dd' ? s : s + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); } },
    console, Date, JSON, Math, String, Number, Object, Array, isFinite
  };
  let src = fs.readFileSync(path.join(__dirname, '..', 'registro.gs'), 'utf8');
  src = src.replace("const CLAVE = 'CAMBIA-ESTA-CLAVE';", "const CLAVE = '" + clave + "';");
  vm.createContext(ctx); vm.runInContext(src + '\nthis.doPost = doPost; this.doGet = doGet;', ctx);
  const llamar = b => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(b) } }).t);
  return { llamar, SS, cache, ctx };
}

// RUT válido a partir de un cuerpo
function conDv(cuerpo) { let s = 0, m = 2; const t = String(cuerpo); for (let i = t.length - 1; i >= 0; i--) { s += +t[i] * m; m = m === 7 ? 2 : m + 1; } const r = 11 - s % 11; return cuerpo + '-' + (r === 11 ? '0' : r === 10 ? 'K' : r); }
const puntos = r => { const [c, d] = r.split('-'); return c.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + '-' + d; };

let fallas = 0, total = 0;
const ok = (c, msg) => { total++; if (c) console.log('  ✔ ' + msg); else { fallas++; console.log('  ✘ ' + msg); } };

const CL = 'clave-de-prueba-123';
const s = cargar(CL);
const R1 = conDv(16123456), R2 = conDv(9876543), RK = (() => { for (let i = 10000000; ; i++) { const r = conDv(i); if (r.endsWith('K')) return r; } })();

console.log('Hoja vieja (versión 1, 7 columnas) con datos');
const h = s.SS.getActiveSpreadsheet().insertSheet('Registros');
h.appendRow(['Fecha de registro', 'App', 'ID', 'Nombre', 'Celular', 'Plataforma', 'Última vez']);
h.appendRow([new Date(2026, 11, 1, 10, 0), 'Yunque', 'telAna01', 'Ana', '+56911112222', 'android', new Date(2026, 11, 1, 10, 0)]);
h.appendRow([new Date(2026, 10, 20, 9, 0), 'Mimo', 'mimoX123', 'Pía', '+56933334444', 'ios', new Date(2026, 10, 20, 9, 0)]);
ok(s.llamar({ accion: 'registro', app: 'Silla', id: 'sillaZ99', nombre: 'Beto', celular: '+56955556666', plat: 'android' }).ok, 'un registro como los de siempre (sin datos nuevos) sigue funcionando');
ok(h.d.filas[0].length === 12 && h.d.filas[0][7] === 'RUT' && h.d.filas[0][11] === 'WhatsApp', 'se agregaron las 5 columnas nuevas al final, sin mover las viejas');
ok(h.d.filas[1][3] === 'Ana' && h.d.filas[2][3] === 'Pía', 'las filas viejas quedan intactas');
ok(h.d.formatos[8] === '@' && h.d.formatos[9] === '@' && h.d.formatos[12] === '@' && h.d.formatos[10] !== '@', 'RUT, nacimiento y WhatsApp quedan como texto; el peso como número');

console.log('Datos nuevos');
const nuevo = { accion: 'registro', app: 'Kine', id: 'kineAna1', nombre: 'Ana Pérez', celular: '+56911112222', plat: 'android',
  rut: puntos(R1), nacimiento: '12-05-1992', peso: '64,5', correo: '  Ana.Perez@Gmail.com ', whatsapp: '9 1111 2222' };
ok(s.llamar(nuevo).ok, 'Kine registra a Ana con RUT con puntos, fecha DD-MM-AAAA, peso con coma, correo y WhatsApp');
let L = s.llamar({ accion: 'lista', clave: CL }).lista, a = L.find(x => x.id === 'kineAna1');
ok(a && a.rut === R1 && a.nacimiento === '1992-05-12' && a.peso === 64.5 && a.correo === 'ana.perez@gmail.com' && a.whatsapp === '+56911112222', 'se guardan normalizados: ' + JSON.stringify({ rut: a && a.rut, nac: a && a.nacimiento, peso: a && a.peso, correo: a && a.correo, wa: a && a.whatsapp }));
ok(s.llamar({ ...nuevo, app: 'Nutri', id: 'nutriAna', rut: R1.replace('-', ''), nacimiento: '1992-05-12', peso: 64 }).ok, 'Nutri registra a la misma Ana con el RUT sin guion');
ok(s.llamar({ accion: 'registro', app: 'Yunque', id: 'telAna01', nombre: 'Ana', celular: '+56911112222', plat: 'android', rut: R1 }).ok, 'YUNQUE le agrega el RUT a la Ana que ya existía');
L = s.llamar({ accion: 'lista', clave: CL }).lista;
ok(L.filter(x => x.rut === R1).map(x => x.app).sort().join() === 'Kine,Nutri,Yunque', 'el mismo RUT queda en YUNQUE, Nutri y Kine (el panel los enlaza)');
ok(L.filter(x => x.app === 'Yunque' && x.id === 'telAna01').length === 1, 'no se duplicó la fila de YUNQUE');
ok(s.llamar({ accion: 'registro', app: 'Yunque', id: 'pedroK01', nombre: 'Pedro', celular: '+56977778888', plat: 'ios', rut: RK.toLowerCase() }).ok, 'RUT con dígito verificador K (en minúscula)');
ok(s.llamar({ accion: 'lista', clave: CL }).lista.find(x => x.id === 'pedroK01').rut === RK, 'queda con K mayúscula: ' + RK);

console.log('Actualizar sin perder datos');
ok(s.llamar({ accion: 'registro', app: 'Kine', id: 'kineAna1', nombre: 'Ana P.', celular: '+56911112222', plat: 'android' }).ok, 'la app vuelve a registrar sin mandar los datos nuevos');
a = s.llamar({ accion: 'lista', clave: CL }).lista.find(x => x.id === 'kineAna1');
ok(a.nombre === 'Ana P.' && a.rut === R1 && a.peso === 64.5 && a.correo === 'ana.perez@gmail.com', 'cambia el nombre y conserva RUT, peso y correo');
ok(s.llamar({ accion: 'registro', app: 'Kine', id: 'kineAna1', nombre: 'Ana P.', celular: '+56911112222', plat: 'android', peso: 63.2, rut: '' }).ok, 'actualiza solo el peso (RUT vacío no borra)');
a = s.llamar({ accion: 'lista', clave: CL }).lista.find(x => x.id === 'kineAna1');
ok(a.peso === 63.2 && a.rut === R1, 'peso 63,2 y RUT intacto');

console.log('Rechazos');
const base = { accion: 'registro', app: 'Kine', id: 'malo0001', nombre: 'Malo', celular: '+56900000000', plat: 'web' };
const dvMalo = R2.slice(0, -1) + (R2.endsWith('1') ? '2' : '1');
ok(s.llamar({ ...base, rut: dvMalo }).error === 'rut', 'RUT con dígito verificador equivocado → error rut');
ok(s.llamar({ ...base, rut: '12345' }).error === 'rut', 'RUT muy corto → error rut');
ok(s.llamar({ ...base, nacimiento: '31-02-1990' }).error === 'nacimiento', '31 de febrero → error nacimiento');
ok(s.llamar({ ...base, nacimiento: '2025-01-01' }).error === 'nacimiento', 'menos de 5 años → error nacimiento');
ok(s.llamar({ ...base, peso: 700 }).error === 'peso' && s.llamar({ ...base, peso: 'mucho' }).error === 'peso', 'peso fuera de rango o no numérico → error peso');
ok(s.llamar({ ...base, correo: 'ana@' }).error === 'correo', 'correo inválido → error correo');
ok(s.llamar({ ...base, whatsapp: '123' }).error === 'whatsapp', 'WhatsApp muy corto → error whatsapp');
ok(s.llamar({ ...base, app: 'Gym' }).error === 'datos', 'app desconocida → error datos');
ok(!s.llamar({ accion: 'lista', clave: CL }).lista.some(x => x.id === 'malo0001'), 'nada de lo rechazado quedó guardado');
ok(s.llamar({ ...base, nombre: '=HYPERLINK("x")', id: 'formu001' }).ok && s.llamar({ accion: 'lista', clave: CL }).lista.find(x => x.id === 'formu001').nombre.startsWith("'"), 'un nombre que parte con = no se lee como fórmula');

console.log('Borrar (lo manda YUNQUE cuando el socio borra todo)');
const antes = s.llamar({ accion: 'lista', clave: CL }).lista.length;
const br = s.llamar({ accion: 'borrar', app: 'Yunque', id: 'telAna01' });
ok(br.ok && br.borrados === 1, 'borra la fila de YUNQUE de Ana');
L = s.llamar({ accion: 'lista', clave: CL }).lista;
ok(L.length === antes - 1 && !L.some(x => x.id === 'telAna01') && L.some(x => x.id === 'kineAna1'), 'las de Kine y Nutri siguen (cada app borra lo suyo)');
ok(s.llamar({ accion: 'borrar', app: 'Yunque', id: 'noexiste' }).borrados === 0, 'borrar algo que no está no falla');

console.log('Clave');
ok(s.llamar({ accion: 'lista', clave: 'otra' }).error === 'clave', 'sin la clave no se ve la lista');
ok(JSON.parse(s.ctx.doGet().t).version === 'registro-4', 'doGet dice la versión');

console.log('Respaldo cifrado (YUNQUE Kine)');
const ID = 'a'.repeat(31) + 'b', OTRO = 'c'.repeat(32);
const grande = 'QUJD'.repeat(30000) + '+/=';   // 120 003 caracteres: se parte en 3 trozos
ok(s.llamar({ accion: 'respaldo_bajar', app: 'Kine', id: ID }).error === 'no_hay', 'sin respaldo todavía: no_hay');
const sub = s.llamar({ accion: 'respaldo_subir', app: 'Kine', id: ID, datos: grande });
ok(sub.ok && sub.bytes === grande.length, 'sube un respaldo de 120 mil caracteres');
const hr = s.SS.hojas.Respaldos;
ok(hr.d.filas.length === 4 && hr.d.filas.slice(1).every(r => String(r[5]).startsWith('b:')), 'queda en 3 filas, cada trozo con «b:» para que no se lea como fórmula');
let baj = s.llamar({ accion: 'respaldo_bajar', app: 'Kine', id: ID });
ok(baj.ok && baj.datos === grande, 'lo baja completo y en orden');
ok(s.llamar({ accion: 'respaldo_subir', app: 'Kine', id: ID, datos: '=HOLA+' }).ok && s.llamar({ accion: 'respaldo_bajar', app: 'Kine', id: ID }).datos === '=HOLA+', 'subir otra vez reemplaza el anterior (y un base64 que parte con = vuelve igual)');
ok(hr.d.filas.length === 2, 'del respaldo anterior no quedan filas');
ok(s.llamar({ accion: 'respaldo_bajar', app: 'Kine', id: OTRO }).error === 'no_hay', 'otro código no ve nada');
ok(s.llamar({ accion: 'respaldo_bajar', app: 'Nutri', id: ID }).error === 'no_hay', 'otra app con el mismo id no ve nada');
ok(s.llamar({ accion: 'respaldo_subir', app: 'Kine', id: 'corto', datos: 'QUJD' }).error === 'datos', 'id que no es una huella de 32 → datos');
ok(s.llamar({ accion: 'respaldo_subir', app: 'Kine', id: OTRO, datos: '<script>' }).error === 'datos', 'datos que no son base64 → datos');
ok(s.llamar({ accion: 'respaldo_subir', app: 'Kine', id: OTRO, datos: 'A'.repeat(2000001) }).error === 'datos', 'más de 2 MB → datos');
ok(s.llamar({ accion: 'lista', clave: CL }).lista.every(r => r.app !== 'Kine' || r.id !== ID), 'los respaldos no aparecen en la lista del Panel');
ok(s.llamar({ accion: 'respaldo_borrar', app: 'Kine', id: ID }).borrados === 1 && s.llamar({ accion: 'respaldo_bajar', app: 'Kine', id: ID }).error === 'no_hay', 'borrar el respaldo lo elimina');

console.log('Hoja nueva desde cero');
const s2 = cargar(CL);
ok(s2.llamar({ ...nuevo, id: 'kine0002' }).ok, 'primer registro en una planilla vacía');
const h2 = s2.SS.hojas.Registros;
ok(h2.d.filas[0].length === 12 && h2.d.filas[1][7] === R1 && h2.d.filas[1][1] === 'Kine', 'crea la hoja con las 12 columnas');


console.log('— avance del paciente');
{
  const s4 = cargar('clave-prueba'), AV = 'b'.repeat(32), OT = 'c'.repeat(32);
  const hoy = s4.ctx.Utilities.formatDate(new Date(), 'America/Santiago', 'yyyy-MM-dd'), ayer = s4.ctx.Utilities.formatDate(new Date(Date.now() - 864e5), 'America/Santiago', 'yyyy-MM-dd');
  ok(s4.llamar({ accion: 'avance_ver', app: 'Kine', id: AV }).dias.length === 0, 'sin avance todavía: lista vacía');
  ok(s4.llamar({ accion: 'avance_subir', app: 'Kine', id: AV, fecha: ayer, hechos: ['rod01', 'rod05'], total: 3, dolor: 4, nota: 'me costó' }).ok, 'sube el avance de ayer');
  ok(s4.llamar({ accion: 'avance_subir', app: 'Kine', id: AV, fecha: hoy, hechos: ['rod01'], total: 3, dolor: '' }).ok, 'sube el avance de hoy sin dolor');
  ok(s4.llamar({ accion: 'avance_subir', app: 'Kine', id: AV, fecha: hoy, hechos: ['rod01', 'rod05', '3_4_Sit-Up'], total: 3, dolor: 2, nota: '=HACK()' }).ok, 'marcar más el mismo día reemplaza la fila');
  const v = s4.llamar({ accion: 'avance_ver', app: 'Kine', id: AV });
  ok(v.dias.length === 2 && v.dias[0].fecha === ayer && v.dias[1].hechos.length === 3 && v.dias[1].dolor === 2 && v.dias[0].dolor === 4, 've dos días, en orden, con lo marcado y el dolor');
  ok(v.dias[1].nota.startsWith("'"), 'una nota que parece fórmula se guarda como texto');
  ok(s4.SS.hojas['Avances'].d.filas.length === 3, 'una fila por día (más el encabezado)');
  ok(s4.llamar({ accion: 'avance_ver', app: 'Kine', id: OT }).dias.length === 0, 'otra pauta no ve nada');
  ok(s4.llamar({ accion: 'avance_subir', app: 'Kine', id: AV, fecha: '2020-01-01', hechos: [], total: 1 }).error === 'datos', 'fecha muy antigua → datos');
  ok(s4.llamar({ accion: 'avance_subir', app: 'Kine', id: AV, fecha: hoy, hechos: ['<b>'], total: 1 }).error === 'datos', 'id de ejercicio raro → datos');
  ok(s4.llamar({ accion: 'avance_subir', app: 'Kine', id: AV, fecha: hoy, hechos: [], total: 1, dolor: 11 }).error === 'datos', 'dolor fuera de 0–10 → datos');
  ok(s4.llamar({ accion: 'avance_subir', app: 'Kine', id: 'corto', fecha: hoy, hechos: [], total: 1 }).error === 'datos', 'id que no es de 32 → datos');
  ok(s4.llamar({ accion: 'avance_borrar', app: 'Kine', id: AV }).borrados === 2 && s4.llamar({ accion: 'avance_ver', app: 'Kine', id: AV }).dias.length === 0, 'borrar deja la pauta sin avance');
  ok(JSON.parse(s4.ctx.doGet().t).version === 'registro-4', 'versión registro-4');
}
console.log(fallas ? `\n✘ FALLARON ${fallas} de ${total}` : `\n✔ TODO OK (${total} de ${total})`);
process.exit(fallas ? 1 : 0);
