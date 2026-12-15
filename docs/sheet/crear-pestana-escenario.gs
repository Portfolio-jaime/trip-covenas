/**
 * Crea la pestaña "Escenario" para la vista "Contingencia" del dashboard.
 *
 * Para qué sirve: si alguien deja de viajar (o cambia de noches), se anota aquí y la
 * página recalcula el reparto de la cabaña y arma un mensaje por persona.
 * Solo se escribe a quienes cambian: Persona | Noches. Noches = 0 significa "no viaja".
 *
 * Cómo usarlo (una sola vez): en la hoja, Extensiones > Apps Script, pegar este archivo
 * completo, guardar y ejecutar `crearPestanaEscenario`. Google pedirá permiso para editar
 * esta hoja. Solo escribe en la pestaña "Escenario"; no toca Personas, Abonos, Cabaña,
 * Cuotas ni ninguna otra.
 *
 * Es seguro volver a ejecutarlo: si la pestaña ya tiene datos, no los borra; solo
 * restablece las listas desplegables. Para quitar la vista Contingencia, borra la pestaña.
 *
 * Para otro caso, cambia CAMBIOS_INICIALES o edita la pestaña a mano después.
 */

var ESCENARIO = {
  SHEET: 'Escenario',
  FILAS: 40  // filas con lista desplegable de nombres
};

// Solo se usa cuando la pestaña es nueva o está vacía. Los nombres como en Personas.
var CAMBIOS_INICIALES = [
  ['Sandra Arbelaez', 0],
  ['Ruben', 0]
];

function crearPestanaEscenario() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var personas = ss.getSheetByName('Personas');
  if (!personas) {
    ss.toast('No encuentro la pestaña "Personas". No se creó nada.', 'Escenario', 15);
    return;
  }

  var sh = ss.getSheetByName(ESCENARIO.SHEET);
  var nueva = !sh;
  if (nueva) sh = ss.insertSheet(ESCENARIO.SHEET);

  var vacia = sh.getLastRow() < 2;
  if (vacia) {
    sh.getRange('A1:B1').setValues([['Persona', 'Noches']]);
    if (CAMBIOS_INICIALES.length) {
      sh.getRange(2, 1, CAMBIOS_INICIALES.length, 2).setValues(CAMBIOS_INICIALES);
    }
  }

  // Formato del encabezado y de las columnas.
  sh.getRange('A1:B1').setFontWeight('bold').setBackground('#0E5C63').setFontColor('#FFFFFF');
  sh.setColumnWidth(1, 220);
  sh.setColumnWidth(2, 90);
  sh.getRange(2, 2, ESCENARIO.FILAS, 1).setNumberFormat('0').setHorizontalAlignment('center');
  sh.setFrozenRows(1);

  // Lista desplegable con los nombres de Personas (para no equivocarse al escribirlos).
  var nombres = nombresDePersonas_(personas);
  if (nombres.length) {
    var lista = SpreadsheetApp.newDataValidation()
      .requireValueInList(nombres, true)
      .setAllowInvalid(true)  // permite el nombre de pila ("Sandra"); la página lo resuelve si es único
      .build();
    sh.getRange(2, 1, ESCENARIO.FILAS, 1).setDataValidation(lista);
  }
  var noches = SpreadsheetApp.newDataValidation()
    .requireNumberGreaterThanOrEqualTo(0)
    .setAllowInvalid(false)
    .setHelpText('Número de noches que se queda esa persona. 0 = no viaja.')
    .build();
  sh.getRange(2, 2, ESCENARIO.FILAS, 1).setDataValidation(noches);

  // Explicación al lado, fuera de las columnas que lee la página.
  sh.getRange('D1').setValue('Cómo usar esta pestaña').setFontWeight('bold');
  sh.getRange('D2').setValue('Escribe solo a quienes cambian. Noches = 0 significa que no viaja.');
  sh.getRange('D3').setValue('La página recalcula el reparto y muestra la vista "Contingencia" con un mensaje por persona.');
  sh.getRange('D4').setValue('Para quitar la vista, borra esta pestaña.');
  sh.setColumnWidth(4, 520);

  ss.setActiveSheet(sh);
  ss.toast(
    nueva ? 'Pestaña creada. Recarga la página de Cuentas.' : 'Pestaña revisada; no se borró nada.',
    'Escenario listo', 15);
}

// Nombres de la columna A de Personas, debajo del encabezado "Nombre" y sin filas de totales.
function nombresDePersonas_(personas) {
  var valores = personas.getRange(1, 1, Math.max(personas.getLastRow(), 1), 1).getValues();
  var inicio = -1;
  for (var i = 0; i < valores.length; i++) {
    if (String(valores[i][0]).trim().toLowerCase() === 'nombre') { inicio = i + 1; break; }
  }
  var out = [];
  for (var j = Math.max(inicio, 0); j < valores.length; j++) {
    var n = String(valores[j][0]).trim();
    if (!n || /^total/i.test(n)) continue;
    out.push(n);
  }
  return out;
}
