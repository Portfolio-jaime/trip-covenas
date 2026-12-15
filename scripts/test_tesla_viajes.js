// Prueba de tesla-viajes.js: validación, análisis, sugerencia e importación.
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const store = {};
const ctx = { localStorage: { getItem: k => store[k] || null, setItem: (k, v) => { store[k] = v; } } };
ctx.window = ctx;
vm.createContext(ctx);
["tesla-data.js", "tesla-config.js", "tesla-viajes.js"].forEach(f => vm.runInContext(fs.readFileSync("frontend/" + f, "utf8"), ctx));
const V = ctx.TESLA_VIAJES, D = ctx.TESLA_DATA;

// Un tramo igual al modelo da razón 1.
const km = D.legs["popalito>corredor"].km + D.legs["corredor>fatima"].km;
const wh = (D.legs["popalito>corredor"].km * D.legs["popalito>corredor"].wh + D.legs["corredor>fatima"].km * D.legs["corredor>fatima"].wh) / km;
const drop = km * wh / 1000 / D.vehicle.usableKwh * 100;
const ok = V.agregar({ desde: "popalito", hasta: "fatima", sale: 100, llega: 100 - drop, velocidad: 95, clima: "calor", personas: 5 });
assert.ok(ok);
assert.ok(Math.abs(V.analizar(ok).razon - 1) < 0.01);

// Entradas inválidas
assert.strictEqual(V.agregar({ desde: "popalito", hasta: "popalito", sale: 90, llega: 50 }), null);
assert.strictEqual(V.agregar({ desde: "popalito", hasta: "fatima", sale: 50, llega: 60 }), null);
assert.strictEqual(V.agregar({ desde: "x", hasta: "fatima", sale: 90, llega: 50 }), null);
assert.strictEqual(V.agregar({ desde: "popalito", hasta: "fatima", sale: "abc", llega: 50 }), null);

// Con menos de 2 tramos no hay sugerencia; con consumo 20% mayor, sugiere ~+20.
assert.strictEqual(V.sugerencia().ajustePct, null);
V.agregar({ desde: "popalito", hasta: "fatima", sale: 100, llega: 100 - drop * 1.2 });
V.agregar({ desde: "popalito", hasta: "fatima", sale: 100, llega: 100 - drop * 1.2 });
const s = V.sugerencia();
assert.strictEqual(s.tramos, 3);
assert.strictEqual(s.ajustePct, 20);

// Regreso usa el factor de subida: mismo gasto que la ida da razón menor a 1.
const r = V.agregar({ desde: "fatima", hasta: "popalito", sale: 100, llega: 100 - drop });
assert.ok(V.analizar(r).razon < 1);

// Borrar, exportar e importar sin duplicar.
const antes = V.leer().length;
V.borrar(r.id);
assert.strictEqual(V.leer().length, antes - 1);
const txt = V.exportar();
assert.strictEqual(V.importar(txt), 0);
assert.strictEqual(V.importar("no es json"), -1);
store["tesla-viajes"] = "basura";
assert.strictEqual(V.leer().length, 0);
console.log("ok");
