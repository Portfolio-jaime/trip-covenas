// Pruebas del presupuesto de comida: node scripts/test_comida.js
const assert = require("assert");
const path = require("path");
global.window = {};
const front = (f) => path.join(__dirname, "..", "frontend", f);
require(front("comida-data.js"));
require(front("comida.js"));
const D = window.COMIDA_DATA, calc = window.COMIDA.calcular;

const base = calc({});
assert.strictEqual(base.personas, 14);
assert.strictEqual(base.mercado, 3370000);
assert.strictEqual(base.total, 4350000);

// Cambiar un plato recalcula; un id que ya no existe vuelve al plato base.
assert.strictEqual(calc({ platos: { "30-almuerzo": "pasta" } }).total, 4350000 - 130000);
assert.strictEqual(calc({ platos: { "30-almuerzo": "no-existe" } }).total, 4350000);

// El mercado escala con las personas; despensa y cocinera no.
assert.strictEqual(calc({ personas: 28 }).total, 3370000 * 2 + 980000);
for (const mal of [0, -3, "abc", 999, null]) assert.strictEqual(calc({ personas: mal }).personas, 14, String(mal));

// Segunda cocinera y extras suman.
assert.strictEqual(calc({ dosCocineras: true }).total, 4850000);
assert.strictEqual(calc({ extras: { olla: true } }).total, 4550000);

// Cada plato base existe y es del tipo correcto.
D.dias.forEach((d) => d.comidas.forEach((c) => assert(D.platos[c.tipo].some((p) => p.id === c.base), d.id + " " + c.base)));
console.log("OK comida");
