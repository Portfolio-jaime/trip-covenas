// Prueba de tesla-config.js: aplica capacidad y ajuste, y limpia valores inválidos.
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const store = {};
const ctx = { localStorage: { getItem: k => store[k] || null, setItem: (k, v) => { store[k] = v; } } };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync("frontend/tesla-data.js", "utf8"), ctx);
const base = ctx.TESLA_DATA.legs["popalito>corredor"].wh;
store["tesla-config"] = JSON.stringify({ usableKwh: "70", ajustePct: "10" });
vm.runInContext(fs.readFileSync("frontend/tesla-config.js", "utf8"), ctx);
assert.strictEqual(ctx.TESLA_DATA.vehicle.usableKwh, 70);
assert.strictEqual(ctx.TESLA_DATA.legs["popalito>corredor"].wh, Math.round(base * 1.1));
store["tesla-config"] = "basura";
assert.deepStrictEqual(Object.assign({}, ctx.TESLA_CONFIG.leer()), { usableKwh: 60, ajustePct: 0 });
store["tesla-config"] = JSON.stringify({ usableKwh: "999", ajustePct: "-80" });
assert.deepStrictEqual(Object.assign({}, ctx.TESLA_CONFIG.leer()), { usableKwh: 100, ajustePct: -30 });
console.log("ok");
