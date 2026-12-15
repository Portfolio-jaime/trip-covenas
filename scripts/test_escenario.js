// Prueba de los mensajes de escenario.js (sin DOM).
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const ctx = {}; ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync("frontend/escenario.js", "utf8"), ctx);
const E = ctx.ESCENARIO;
const e = {
  tarifaNoche: 100000, tarifaOriginal: 86207, nochesTotales: 75, personasQueVan: 13, faltaTotal: 1669432, faltaOriginalTotal: 1669449,
  salen: ["Sandra", "Ruben"],
  grupos: [
    { nombre: "Ana", viajan: ["Ana", "Isabella", "Jhon"], noches: 18, debe: 1800000, pagado: 1034000, faltaOriginal: 517724, ajuste: 248276, falta: 766000, sobra: 0 },
    { nombre: "Sandra", viajan: ["Juanjo"], noches: 6, debe: 600000, pagado: 400000, faltaOriginal: 1151724, ajuste: -951724, falta: 200000, sobra: 0 },
    { nombre: "Fuera", viajan: [], noches: 0, debe: 0, pagado: 0, faltaOriginal: 0, ajuste: 0, falta: 0, sobra: 0 }
  ]
};
const m = E.mensaje(e.grupos[0], e);
assert.ok(m.includes("Hola Ana, Isabella y Jhon"), m);
assert.ok(m.includes("por la salida de Sandra y Ruben") || m.includes("salida de Sandra y Ruben"), m);
assert.ok(/cuota original: \$517[.,]724/.test(m), m);
assert.ok(/Pago extra por la salida: \$248[.,]276/.test(m), m);
assert.ok(/Total a consignar: \$766[.,]000/.test(m), m);
assert.ok(/\$255[.,]333 c\/u/.test(m), m);
const j = E.mensaje(e.grupos[1], e);
assert.ok(j.includes("Hola Juanjo"), j);
assert.ok(/Descuento por la salida: -\$951[.,]724/.test(j), j);
assert.ok(/Total a consignar: \$200[.,]000/.test(j), j);
assert.ok(!/c\/u/.test(j), j);
assert.strictEqual(E.mensajes(e).length, 2);
const alDia = E.mensaje({ ...e.grupos[0], falta: 0, sobra: 5000 }, e);
assert.ok(alDia.includes("al día") && /a favor/.test(alDia));
console.log("ok");
