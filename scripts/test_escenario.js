// Prueba de los mensajes por persona de escenario.js (sin DOM).
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const ctx = {}; ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync("frontend/escenario.js", "utf8"), ctx);
const E = ctx.ESCENARIO;
const base = { grupo: "Sandra", nochesAntes: 6, noches: 6, va: true, cuotaOriginal: 517241, cuotaContingente: 82759 };
const e = {
  tarifaNoche: 100000, tarifaOriginal: 86207, salen: ["Sandra", "Ruben"],
  personas: [
    { ...base, nombre: "Juanjo", faltaOriginal: 117241, faltaContingente: 82759, falta: 200000 },
    { ...base, nombre: "Ana", faltaOriginal: 0, faltaContingente: 0, falta: 0 },
    { ...base, nombre: "Sandra", va: false, noches: 0, cuotaOriginal: 0, cuotaContingente: 0, faltaOriginal: 0, faltaContingente: 0, falta: 0 }
  ]
};
const m = E.mensaje(e.personas[0], e);
assert.ok(/Cuota original: \$517[.,]241 \(falta \$117[.,]241\)/.test(m), m);
assert.ok(/Cuota contingente: \$82[.,]759 \(falta \$82[.,]759\)/.test(m), m);
assert.ok(/Te falta consignar: \$200[.,]000/.test(m), m);
assert.ok(!/\$600[.,]000/.test(m), "no debe sumar las dos cuotas en una sola");
assert.ok(E.mensaje(e.personas[1], e).includes("Estás al día"));
const r = E.resumenTexto(e);
assert.ok(r.includes("Juanjo: original") && !/\nSandra:/.test(r), r);
assert.strictEqual(E.mensajes(e).length, 2);
console.log("ok");
