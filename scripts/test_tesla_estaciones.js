// Prueba de tesla-estaciones.js: datos propios por cargador, restaurar y validación.
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const store = {};
const ctx = { localStorage: { getItem: k => store[k] || null, setItem: (k, v) => { store[k] = v; } } };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync("frontend/tesla-data.js", "utf8"), ctx);
vm.runInContext(fs.readFileSync("frontend/tesla-estaciones.js", "utf8"), ctx);
const D = ctx.TESLA_DATA, E = ctx.TESLA_ESTACIONES;
const kw0 = D.chargers.fatima.kw.realista, malo0 = D.chargers.fatima.kw.malo;

assert.ok(E.guardar("fatima", { kw: "18", estado: "bad", horario: "24 h", telefono: "123", nota: "caída" }));
assert.strictEqual(D.chargers.fatima.kw.realista, 18);
assert.strictEqual(D.chargers.fatima.kw.malo, Math.min(malo0, 18));
assert.strictEqual(D.chargers.fatima.status, "bad");
assert.strictEqual(D.chargers.fatima.miNota, "caída");
assert.strictEqual(D.chargers.popalito.propio, undefined);

E.restaurar("fatima");
assert.strictEqual(D.chargers.fatima.kw.realista, kw0);
assert.strictEqual(D.chargers.fatima.kw.malo, malo0);
assert.strictEqual(D.chargers.fatima.horario, undefined);

assert.strictEqual(E.guardar("no-existe", { kw: "5" }), false);
const l = E.limpiar({ kw: "9999", estado: "raro", nota: "x".repeat(500) });
assert.strictEqual(l.kw, 350);
assert.strictEqual(l.estado, "");
assert.strictEqual(l.nota.length, 300);
store["tesla-estaciones"] = "basura";
assert.strictEqual(JSON.stringify(E.leer()), "{}");
console.log("ok");
