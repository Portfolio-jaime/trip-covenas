// Registro de tramos reales (sale %, llega %, velocidad, clima) y recalibración del consumo.
// Se guarda solo en este celular. Depende de tesla-data.js; usa tesla-config.js si está cargado.
(function () {
  var CLAVE = "tesla-viajes";
  var D = window.TESLA_DATA;
  var CLIMAS = { fresco: "Fresco", normal: "Normal", calor: "Calor", lluvia: "Lluvia" };
  var MAX = 200;

  function ruta() { return D.routes.monteria.nodes; }

  function texto(v, max) { return String(v == null ? "" : v).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max); }
  function num(v) { var n = parseFloat(v); return isFinite(n) ? n : null; }

  function ajusteActual() {
    var c = window.TESLA_CONFIG ? window.TESLA_CONFIG.leer() : null;
    return c ? c.ajustePct : 0;
  }

  // Tramos base (sin el ajuste del usuario) entre dos puntos de la ruta, en el sentido recorrido.
  function tramos(desde, hasta) {
    var seq = ruta(), i = seq.indexOf(desde), j = seq.indexOf(hasta);
    if (i < 0 || j < 0 || i === j) return null;
    var regreso = i > j, out = [], f = 1 + ajusteActual() / 100;
    var a = Math.min(i, j), b = Math.max(i, j);
    for (var k = a; k < b; k++) {
      var leg = D.legs[seq[k] + ">" + seq[k + 1]];
      if (!leg) return null;
      out.push({ km: leg.km, whBase: leg.wh / f, ret: regreso ? leg.ret : 1 });
    }
    return out;
  }

  function limpiar(v) {
    var d = tramos(v && v.desde, v && v.hasta);
    var sale = num(v && v.sale), llega = num(v && v.llega), vel = num(v && v.velocidad);
    if (!d || sale === null || llega === null) return null;
    if (sale < 1 || sale > 100 || llega < 0 || llega >= sale) return null;
    return {
      id: texto(v.id, 40) || String(Date.now()) + Math.random().toString(36).slice(2, 6),
      fecha: texto(v.fecha, 10),
      desde: v.desde, hasta: v.hasta,
      sale: sale, llega: llega,
      velocidad: vel !== null && vel >= 30 && vel <= 160 ? Math.round(vel) : null,
      clima: CLIMAS[v.clima] ? v.clima : "normal",
      personas: Math.min(8, Math.max(1, Math.round(num(v.personas) || 1))),
      nota: texto(v.nota, 200)
    };
  }

  function leer() {
    try {
      var a = JSON.parse(localStorage.getItem(CLAVE) || "[]");
      if (!Array.isArray(a)) return [];
      var out = [];
      a.slice(0, MAX).forEach(function (x) { var y = limpiar(x); if (y) out.push(y); });
      return out;
    } catch (e) { return []; }
  }

  function escribir(lista) {
    try { localStorage.setItem(CLAVE, JSON.stringify(lista)); return true; } catch (e) { return false; }
  }

  function agregar(v) {
    var x = limpiar(v);
    if (!x) return null;
    var l = leer();
    l.unshift(x);
    return escribir(l.slice(0, MAX)) ? x : null;
  }

  function borrar(id) {
    return escribir(leer().filter(function (x) { return x.id !== id; }));
  }

  // Consumo real vs. el del modelo (sin ajuste) de un tramo registrado.
  function analizar(x) {
    var t = tramos(x.desde, x.hasta);
    if (!t) return null;
    var km = 0, whModelo = 0;
    t.forEach(function (s) { km += s.km; whModelo += s.km * s.whBase * s.ret; });
    var kwhReal = (x.sale - x.llega) / 100 * D.vehicle.usableKwh;
    return { km: km, whKmReal: Math.round(kwhReal * 1000 / km), whKmModelo: Math.round(whModelo / km), razon: kwhReal * 1000 / whModelo };
  }

  function mediana(a) {
    var s = a.slice().sort(function (p, q) { return p - q; }), m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }

  // Ajuste sugerido (%) para tesla-config: mediana de real/modelo, con el mínimo de 2 tramos.
  function sugerencia(lista) {
    var r = [];
    (lista || leer()).forEach(function (x) { var a = analizar(x); if (a && isFinite(a.razon)) r.push(a.razon); });
    if (r.length < 2) return { tramos: r.length, ajustePct: null };
    var pct = Math.round((mediana(r) - 1) * 100);
    return { tramos: r.length, ajustePct: Math.min(30, Math.max(-30, pct)) };
  }

  function exportar() { return JSON.stringify(leer()); }

  function importar(txt) {
    var a;
    try { a = JSON.parse(txt); } catch (e) { return -1; }
    if (!Array.isArray(a)) return -1;
    var actual = leer(), vistos = {};
    actual.forEach(function (x) { vistos[x.id] = true; });
    var n = 0;
    a.slice(0, MAX).forEach(function (v) { var x = limpiar(v); if (x && !vistos[x.id]) { actual.push(x); vistos[x.id] = true; n++; } });
    escribir(actual.slice(0, MAX));
    return n;
  }

  window.TESLA_VIAJES = { leer: leer, agregar: agregar, borrar: borrar, analizar: analizar, sugerencia: sugerencia,
    exportar: exportar, importar: importar, CLIMAS: CLIMAS, puntos: function () { return ruta().filter(function (k) { return k !== "corredor"; }); } };
})();
