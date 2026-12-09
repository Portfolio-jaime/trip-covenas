// Pruebas del script de la hoja (con Google simulado): node scripts/test_gasto_gs.js
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const code = fs.readFileSync(path.join(__dirname, "..", "docs", "sheet", "registrar-gasto.gs"), "utf8");

function entorno({ clave = "una-clave-bien-larga", ocupadas = 0, encabezado } = {}) {
  const gastos = {};
  const head = encabezado || ["Fecha", "Quién pagó", "Categoría", "Descripción", "Valor", "Nota"];
  for (let i = 0; i < ocupadas; i++) gastos[3 + i] = ["x", "x", "x", "x", 1, ""];
  const cache = {};
  const rango = (hoja) => (a, b, c, d) => {
    if (typeof a === "string") {
      if (hoja === "Gastos" && a === "A2:F2") return { getValues: () => [head] };
      if (hoja === "Gastos" && a === "A3:F100")
        return { getValues: () => Array.from({ length: 98 }, (_, i) => gastos[3 + i] || ["", "", "", "", "", ""]) };
      if (hoja === "Personas") return { getValues: () => [["Andrés"], ["Julián"], ["Total noches-persona:"], [""]] };
      throw new Error("rango inesperado " + hoja + " " + a);
    }
    return { setValues: (v) => { gastos[a] = v[0]; } };
  };
  const ctx = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: (n) => ({ getRange: rango(n) }) }), flush() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => clave }) },
    CacheService: { getScriptCache: () => ({ get: (k) => (k in cache ? cache[k] : null), put: (k, v) => { cache[k] = v; } }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: "json" }, createTextOutput: (s) => ({ setMimeType: () => JSON.parse(s) }) },
  };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  const post = (extra) => ctx.doPost({ postData: { contents: JSON.stringify(Object.assign(
    { clave: "una-clave-bien-larga", id: "a1", fecha: "2026-12-30", quien: "Andrés", categoria: "Comida/Mercado/Bebidas",
      descripcion: "Mercado", valor: 250000, nota: "" }, extra)) } });
  return { post, gastos, ctx };
}

// Guarda en la primera fila libre.
let e = entorno({ ocupadas: 2 });
assert.strictEqual(e.post().ok, true);
assert.deepStrictEqual(Array.from(e.gastos[5]).slice(1, 5), ["Andrés", "Comida/Mercado/Bebidas", "Mercado", 250000]);

// El mismo envío repetido no duplica.
assert.strictEqual(e.post().repetido, true);
assert.strictEqual(e.gastos[6], undefined);

// Clave errada: no escribe, y tras muchos intentos bloquea incluso la correcta.
e = entorno();
for (let i = 0; i < 10; i++) assert.strictEqual(e.post({ clave: "mala" }).ok, false);
assert.strictEqual(e.post().ok, false);
assert.deepStrictEqual(e.gastos, {});

// Sin clave configurada o corta: nadie escribe.
for (const clave of [null, "corta"]) assert.strictEqual(entorno({ clave }).post({ clave: clave || "" }).ok, false);

// Datos inválidos.
for (const mal of [{ quien: "Pedro" }, { quien: "Total noches-persona:" }, { categoria: "Licor" }, { descripcion: " " },
  { valor: 0 }, { valor: -5 }, { valor: "abc" }, { valor: 1.5 }, { valor: 30000000 }, { fecha: "30/12/2026" },
  { fecha: "2026-02-31" }, { id: "" }]) {
  const x = entorno();
  assert.strictEqual(x.post(mal).ok, false, JSON.stringify(mal));
  assert.deepStrictEqual(x.gastos, {}, JSON.stringify(mal));
}
assert.strictEqual(entorno().ctx.doPost({ postData: { contents: "no es json" } }).ok, false);

// Un texto que parece fórmula queda como texto.
e = entorno();
e.post({ descripcion: '=HYPERLINK("x")', nota: "+57" });
assert.strictEqual(e.gastos[3][3], "'=HYPERLINK(\"x\")");
assert.strictEqual(e.gastos[3][5], "'+57");

// Hoja llena o con otra estructura: no escribe.
assert.strictEqual(entorno({ ocupadas: 98 }).post().ok, false);
assert.strictEqual(entorno({ encabezado: ["Fecha", "Valor", "", "", "", ""] }).post().ok, false);
console.log("OK registrar-gasto");
