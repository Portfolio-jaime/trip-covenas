// Prueba de tesla-kit.js: qué se puede cargar en cada toma según el equipo.
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const store = {};
const ctx = { localStorage: { getItem: k => store[k] || null, setItem: (k, v) => { store[k] = v; } } };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync("frontend/tesla-kit.js", "utf8"), ctx);
const K = ctx.TESLA_KIT;
const todo = { movil: true, "14-50": true, "10-50": true, ccs1: true };
const base = { desde: 45, usable: 60 };

let r = K.calcular({ toma: "14-50", voltios: 220 }, todo, base);
assert.ok(r.puede);
assert.strictEqual(r.amps, 32);
assert.strictEqual(r.kw.toFixed(2), "7.04");
assert.strictEqual(r.horas.toFixed(1), "5.2");

// El adaptador 14-50 no sirve en una toma 10-50.
r = K.calcular({ toma: "10-50" }, { movil: true, "14-50": true }, base);
assert.strictEqual(r.puede, false);
assert.ok(/10-50/.test(r.motivo));

// Sin cargador móvil no se carga en ninguna toma.
assert.strictEqual(K.calcular({ toma: "14-50" }, { "14-50": true }, base).puede, false);

// Breaker pequeño: bajar amperios al 80 %.
r = K.calcular({ toma: "14-50", breaker: 30 }, todo, base);
assert.strictEqual(r.amps, 24);
assert.ok(r.avisos.some(a => /24 A/.test(a)));

r = K.calcular({ toma: "5-15" }, { movil: true }, base);
assert.strictEqual(r.amps, 12);
assert.strictEqual(K.calcular({ toma: "desconocida" }, todo, base).puede, false);

// Sin nada guardado: los cuatro equipos y los lugares de base.
assert.strictEqual(Object.values(K.leer().equipo).filter(Boolean).length, 4);
assert.strictEqual(K.leer().lugares.find(l => l.id === "botanico").toma, "10-50");

assert.ok(K.guardar({ equipo: { movil: true }, lugares: [{ id: "x", nombre: "a".repeat(200), toma: "rara", voltios: 9999, breaker: -1 }] }));
const l = K.leer().lugares[0];
assert.strictEqual(l.nombre.length, 60);
assert.strictEqual(l.toma, "desconocida");
assert.strictEqual(l.voltios, 250);
assert.strictEqual(l.breaker, 0);
store["tesla-kit"] = "basura";
assert.ok(K.leer().lugares.length >= 3);
