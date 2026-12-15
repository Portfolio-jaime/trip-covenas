// Prueba de los mensajes por persona de escenario.js (sin DOM).
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const ctx = {}; ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync("frontend/escenario.js", "utf8"), ctx);
const E = ctx.ESCENARIO;
const e = {
  tarifaNoche: 100000, tarifaOriginal: 86207, nochesTotales: 75, personasQueVan: 13, faltaTotal: 1669432, faltaOriginalTotal: 1669449,
  salen: ["Sandra", "Ruben"],
  grupos: [{ nombre: "Ana", sobra: 0 }, { nombre: "Sandra", sobra: 0 }],
  personas: [
    { nombre: "Isabella", grupo: "Ana", nochesAntes: 6, noches: 6, va: true, debe: 600000, faltaOriginal: 172575, ajuste: 82759, falta: 255334 },
    { nombre: "Juanjo", grupo: "Sandra", nochesAntes: 6, noches: 6, va: true, debe: 600000, faltaOriginal: 383908, ajuste: -183908, falta: 200000 },
    { nombre: "Sandra", grupo: "Sandra", nochesAntes: 6, noches: 0, va: false, debe: 0, faltaOriginal: 383908, ajuste: -383908, falta: 0 }
  ]
};
const m = E.mensaje(e.personas[0], e);
assert.ok(m.includes("Hola Isabella"), m);
assert.ok(m.includes("salida de Sandra y Ruben"), m);
assert.ok(/tu cuota original: \$172[.,]575/.test(m), m);
assert.ok(/Pago extra por la salida: \$82[.,]759/.test(m), m);
assert.ok(/Total a consignar: \$255[.,]334/.test(m), m);
const j = E.mensaje(e.personas[1], e);
assert.ok(/Descuento por la salida: -\$183[.,]908/.test(j), j);
assert.ok(/Total a consignar: \$200[.,]000/.test(j), j);
const ms = E.mensajes(e);
assert.strictEqual(ms.length, 2);
assert.ok(!ms.some(x => x.nombre === "Sandra"));
const alDia = E.mensaje({ ...e.personas[0], falta: 0 }, { ...e, grupos: [{ nombre: "Ana", sobra: 5000 }] });
assert.ok(alDia.includes("al día") && /a favor/.test(alDia));
console.log("ok");
