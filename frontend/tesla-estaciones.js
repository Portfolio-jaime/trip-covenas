// Datos propios de cada cargador (kW real, estado, horario, teléfono, nota), guardados en este celular.
// Se cargan después de tesla-data.js y antes de tesla.js. aplicar() es repetible: parte de una copia
// de los datos originales, así restaurar una estación devuelve exactamente lo que trae la página.
(function () {
  var CLAVE = "tesla-estaciones";
  var D = window.TESLA_DATA;
  if (!D) return;

  var ESTADOS = {
    ok:   { status: "ok",   texto: "Funciona" },
    warn: { status: "warn", texto: "Intermitente" },
    bad:  { status: "bad",  texto: "Fuera de servicio" }
  };

  var original = {};
  Object.keys(D.chargers).forEach(function (k) {
    var c = D.chargers[k];
    original[k] = { kw: { nominal: c.kw.nominal, realista: c.kw.realista, malo: c.kw.malo }, status: c.status, statusText: c.statusText };
  });

  function texto(v, max) { return String(v == null ? "" : v).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max); }

  function limpiar(d) {
    var kw = parseFloat(d && d.kw);
    var out = {
      estado: ESTADOS[d && d.estado] ? d.estado : "",
      horario: texto(d && d.horario, 80),
      telefono: texto(d && d.telefono, 40),
      nota: texto(d && d.nota, 300)
    };
    if (isFinite(kw) && kw > 0) out.kw = Math.min(350, Math.max(3, Math.round(kw * 10) / 10));
    return out;
  }

  function leer() {
    try {
      var o = JSON.parse(localStorage.getItem(CLAVE) || "{}");
      var res = {};
      Object.keys(o || {}).forEach(function (k) { if (original[k]) res[k] = limpiar(o[k]); });
      return res;
    } catch (e) { return {}; }
  }

  function escribir(todo) {
    try { localStorage.setItem(CLAVE, JSON.stringify(todo)); return true; } catch (e) { return false; }
  }

  function guardar(id, datos) {
    if (!original[id]) return false;
    var todo = leer();
    todo[id] = limpiar(datos);
    return escribir(todo) && (aplicar(), true);
  }

  function restaurar(id) {
    var todo = leer();
    delete todo[id];
    return escribir(todo) && (aplicar(), true);
  }

  function aplicar() {
    var datos = leer();
    Object.keys(original).forEach(function (k) {
      var c = D.chargers[k], o = original[k], d = datos[k];
      c.kw.nominal = o.kw.nominal; c.kw.realista = o.kw.realista; c.kw.malo = o.kw.malo;
      c.status = o.status; c.statusText = o.statusText;
      delete c.horario; delete c.telefono; delete c.miNota; delete c.propio;
      if (!d) return;
      c.propio = true;
      if (d.kw) { c.kw.realista = d.kw; c.kw.malo = Math.min(o.kw.malo, d.kw); }
      if (d.estado) { c.status = ESTADOS[d.estado].status; c.statusText = ESTADOS[d.estado].texto + " (mi dato)"; }
      if (d.horario) c.horario = d.horario;
      if (d.telefono) c.telefono = d.telefono;
      if (d.nota) c.miNota = d.nota;
    });
  }

  window.TESLA_ESTACIONES = { leer: leer, guardar: guardar, restaurar: restaurar, aplicar: aplicar, ESTADOS: ESTADOS, limpiar: limpiar };
  aplicar();
})();
