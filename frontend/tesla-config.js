// Ajustes del carro guardados en este celular. Se cargan después de tesla-data.js
// y antes de tesla.js / copiloto.js, así el simulador y el copiloto usan los mismos valores.
(function () {
  var CLAVE = "tesla-config";
  var PREDETERMINADO = { usableKwh: 60, ajustePct: 0 };

  function limpiar(c) {
    var kwh = parseFloat(c && c.usableKwh);
    var aj = parseFloat(c && c.ajustePct);
    return {
      usableKwh: isFinite(kwh) ? Math.min(100, Math.max(40, kwh)) : PREDETERMINADO.usableKwh,
      ajustePct: isFinite(aj) ? Math.min(30, Math.max(-30, aj)) : PREDETERMINADO.ajustePct
    };
  }

  function leer() {
    try { return limpiar(JSON.parse(localStorage.getItem(CLAVE) || "null")); }
    catch (e) { return limpiar(null); }
  }

  function guardar(c) {
    var v = limpiar(c);
    try { localStorage.setItem(CLAVE, JSON.stringify(v)); } catch (e) { return false; }
    return true;
  }

  // Aplica una sola vez por carga: capacidad útil y ajuste porcentual a todos los Wh/km.
  function aplicar() {
    var D = window.TESLA_DATA;
    if (!D || D.__configAplicada) return;
    var c = leer();
    D.vehicle.usableKwh = c.usableKwh;
    if (c.ajustePct) {
      Object.keys(D.legs).forEach(function (k) {
        D.legs[k].wh = Math.round(D.legs[k].wh * (1 + c.ajustePct / 100));
      });
    }
    D.__configAplicada = true;
  }

  window.TESLA_CONFIG = { leer: leer, guardar: guardar, aplicar: aplicar, PREDETERMINADO: PREDETERMINADO };
  aplicar();
})();
