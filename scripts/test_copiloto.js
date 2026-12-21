// Pruebas del copiloto de batería: node scripts/test_copiloto.js
const assert = require("assert");
const path = require("path");
global.window = {};
const front = (f) => path.join(__dirname, "..", "frontend", f);
require(front("tesla-data.js"));
require(front("viaje-data.js"));
require(front("copiloto.js"));
const C = window.COPILOTO;
const at = (sentido, km, soc) => C.evaluar({ sentido, kmIda: km, soc });

// Sin batería escrita: solo lo esperado según el plan.
let r = at("ida", 195.2, "");
assert.strictEqual(r.nivel, null);
assert(r.esperado > 55 && r.esperado < 72, "esperado en Remedios: " + r.esperado);
assert.strictEqual(r.proximo.id, "fatima");

// Plan de ida: llegada prevista a Fátima ≈ 26 % (Popalito → Fátima 307 km).
assert(Math.abs(at("ida", 52.1 + 0.001, "").proximo.llegadaPlan - 26) <= 2);

// Umbrales sobre la llegada prevista: ≥15 bien, 10–15 despacio, <10 no llega.
const falta = r.esperado - r.proximo.llegadaPlan;
assert.strictEqual(at("ida", 195.2, Math.ceil(falta + 16)).nivel, "bien");
assert.strictEqual(at("ida", 195.2, Math.round(falta + 12)).nivel, "despacio");
assert.strictEqual(at("ida", 195.2, Math.floor(falta + 8)).nivel, "noLlega");

// Entradas inválidas no dan veredicto.
for (const mal of ["abc", -1, 101, "1e3"]) {
  const x = at("ida", 195.2, mal);
  assert.strictEqual(x.nivel, null, String(mal));
  assert(x.error, String(mal));
}
assert.strictEqual(at("ida", 195.2, "62,5").error, undefined);

// Sin posición no hay cálculo.
assert.strictEqual(C.evaluar({ sentido: "ida", kmIda: null, soc: 50 }), null);

// En un cargador dice hasta cuánto cargar y mira el tramo siguiente.
let f = at("ida", 372, 29);
assert.strictEqual(f.aqui.id, "fatima");
assert.strictEqual(f.aqui.cargarA, 45);
assert.strictEqual(f.proximo.id, "castellana");
assert.strictEqual(at("regreso", 372, 73).aqui.cargarA, 100);

// Regreso Fátima → Popalito: llega ≈ 25 % menos 5 de colchón por la subida.
const v = at("regreso", 371.9 - 4, "");
assert.strictEqual(v.proximo.id, "popalito");
assert(Math.abs(v.proximo.llegadaPlan - 20) <= 2, "popalito: " + v.proximo.llegadaPlan);

// En el destino no hay próximo tramo.
assert.strictEqual(at("ida", 551.9, 70).proximo, null);
console.log("OK copiloto");
