// Prueba de los mensajes de escenario.js (sin DOM).
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const ctx = {}; ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync("frontend/escenario.js", "utf8"), ctx);
const E = ctx.ESCENARIO;
const e = {
  tarifaNoche: 250000, nochesTotales: 30, personasQueVan: 5, faltaTotal: 4600000, costoTotal: 7500000,
  grupos: [{ nombre: "Sandra", noches: 6, debe: 1500000, pagado: 400000, falta: 1100000, sobra: 0 }],
  personas: [
    { nombre: "Sandra", grupo: "Sandra", nochesAntes: 6, noches: 0, va: false, debe: 0, falta: 0 },
    { nombre: "Juanjo", grupo: "Sandra", nochesAntes: 6, noches: 6, va: true, debe: 1500000, falta: 1100000 }
  ]
};
const m = E.mensaje(e.personas[1], e);
assert.ok(m.includes("Hola Juanjo"));
assert.ok(m.includes("6 noches suman"));
assert.ok(/Te falta consignar: \$1[.,]100[.,]000/.test(m), m);
assert.ok(/ya abonó \$400[.,]000/.test(m), m);
assert.ok(!/Hola Sandra/.test(E.mensajes(e).map(x => x.texto).join("\n")));
assert.strictEqual(E.mensajes(e).length, 1);
const alDia = E.mensaje({ ...e.personas[1], falta: 0 }, e);
assert.ok(alDia.includes("al día"));
console.log("ok");
