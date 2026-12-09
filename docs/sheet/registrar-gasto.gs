/**
 * Recibe los gastos que se registran desde la página y los escribe en la pestaña "Gastos".
 *
 * Instalar: en la hoja, Extensiones > Apps Script, crear un archivo nuevo y pegar esto.
 *  1. Configuración del proyecto > Propiedades del script: crear CLAVE_GASTOS con una clave
 *     de 12 caracteres o más. La clave vive solo ahí: nunca en el código ni en el repositorio.
 *  2. Implementar > Nueva implementación > Aplicación web. Ejecutar como: yo.
 *     Quién tiene acceso: cualquier persona.
 *
 * Solo agrega filas en Gastos (filas 3 a 100): no borra, no inserta y no toca otras pestañas.
 */

var GASTOS_CATEGORIAS = ['Comida/Mercado/Bebidas', 'Transporte', 'Actividades/Paseos', 'Otros'];
var GASTOS_MAXIMO = 20000000;
var GASTOS_FALLOS_MAXIMOS = 10;

function doPost(e) {
  var datos;
  try {
    datos = JSON.parse(e.postData.contents);
  } catch (err) {
    return responder_({ ok: false, error: 'Envío ilegible.' });
  }
  var candado = LockService.getScriptLock();
  try {
    candado.waitLock(20000);
    return responder_(registrar_(datos || {}));
  } catch (err) {
    return responder_({ ok: false, error: 'No se pudo guardar. Intenta de nuevo.' });
  } finally {
    candado.releaseLock();
  }
}

function responder_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function registrar_(d) {
  var cache = CacheService.getScriptCache();
  var clave = PropertiesService.getScriptProperties().getProperty('CLAVE_GASTOS');
  if (!clave || clave.length < 12) return error_('Falta configurar la clave en la hoja.');
  var fallos = Number(cache.get('fallos') || 0);
  if (fallos >= GASTOS_FALLOS_MAXIMOS) return error_('Demasiados intentos con clave errada. Espera 10 minutos.');
  if (d.clave !== clave) {
    cache.put('fallos', String(fallos + 1), 600);
    return error_('Clave incorrecta.');
  }

  var id = String(d.id || '').slice(0, 60);
  if (!id) return error_('Falta el identificador del envío.');
  if (cache.get('id:' + id)) return { ok: true, repetido: true };

  var hoja = SpreadsheetApp.getActiveSpreadsheet();
  var gastos = hoja.getSheetByName('Gastos');
  var encabezado = gastos.getRange('A2:F2').getValues()[0].join('|').toLowerCase();
  if (!/^fecha\|qui[eé]n pag[oó]\|categor[ií]a\|descripci[oó]n\|valor\|nota$/.test(encabezado)) {
    return error_('La pestaña Gastos cambió de estructura; anótalo directo en la hoja.');
  }

  var nombres = hoja.getSheetByName('Personas').getRange('A3:A60').getValues()
    .map(function (r) { return String(r[0]).trim(); })
    .filter(function (n) { return n && !/^total/i.test(n); });
  if (nombres.indexOf(d.quien) === -1) return error_('Elige quién pagó.');
  if (GASTOS_CATEGORIAS.indexOf(d.categoria) === -1) return error_('Elige una categoría.');
  var descripcion = String(d.descripcion || '').trim();
  if (!descripcion || descripcion.length > 120) return error_('Escribe una descripción corta.');
  var valor = Number(d.valor);
  if (!(valor > 0 && valor <= GASTOS_MAXIMO && Math.floor(valor) === valor)) return error_('Revisa el valor.');
  var fecha = fecha_(d.fecha);
  if (!fecha) return error_('Revisa la fecha.');
  var nota = String(d.nota || '').trim().slice(0, 200);

  var filas = gastos.getRange('A3:F100').getValues();
  var libre = -1;
  for (var i = 0; i < filas.length; i++) {
    if (filas[i].slice(0, 5).every(function (c) { return c === ''; })) { libre = i + 3; break; }
  }
  if (libre === -1) return error_('La pestaña Gastos está llena.');

  gastos.getRange(libre, 1, 1, 6).setValues([[fecha, d.quien, d.categoria, texto_(descripcion), valor, texto_(nota)]]);
  SpreadsheetApp.flush();
  cache.put('id:' + id, '1', 21600);
  return { ok: true, fila: libre };
}

function error_(mensaje) { return { ok: false, error: mensaje }; }

/** Evita que un texto escrito en la página se interprete como fórmula. */
function texto_(s) { return /^[=+\-@]/.test(s) ? "'" + s : s; }

/** "AAAA-MM-DD" a fecha (al mediodía, para que la zona horaria no la corra de día). */
function fecha_(s) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  if (!m) return null;
  var f = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12);
  return f.getDate() === Number(m[3]) && f.getMonth() === Number(m[2]) - 1 ? f : null;
}
