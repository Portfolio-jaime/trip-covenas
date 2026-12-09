// Copiloto de batería: compara lo que marca el Tesla con "Mi plan" (presets IDA y VUELTA de
// tesla-data.js). Sin DOM ni red. Necesita tesla-data.js y viaje-data.js cargados antes.
(function () {
  "use strict";

  var T = window.TESLA_DATA, V = window.VIAJE_DATA;
  var MASA = "medio";          // 4 personas + maletas
  var EN_PARADA_KM = 3;        // a menos de esto de un cargador, se considera "aquí"
  var BIEN = 15, MINIMO = 10;  // % previsto al llegar al próximo punto
  // El tramo Fátima → Popalito sube sobre todo al final y el cálculo reparte parejo:
  // sin este colchón el copiloto sería optimista justo donde menos margen hay.
  var COLCHON = { "fatima>popalito": 5 };

  var kmDe = {};
  V.paradas.forEach(function (p) { if (p.ref) kmDe[p.ref] = p.km; });

  var PUNTOS = {
    casa: { id: "casa", nombre: "Medellín", km: 0 },
    popalito: { id: "popalito", nombre: "Popalito", km: kmDe.popalito },
    fatima: { id: "fatima", nombre: "Fátima", km: kmDe.fatima },
    castellana: { id: "castellana", nombre: "MubOn Montería", km: kmDe.castellana },
    covenas: { id: "covenas", nombre: "Coveñas", km: V.kmTotal }
  };
  var NODO = { castellana: "monteria" }; // nombre del punto dentro de TESLA_DATA.legs y presets
  var ORDEN = ["casa", "popalito", "fatima", "castellana", "covenas"];
  var TRAMOS = {
    "casa>popalito": ["casa>popalito"],
    "popalito>fatima": ["popalito>corredor", "corredor>fatima"],
    "fatima>castellana": ["fatima>planetarica", "planetarica>monteria"],
    "castellana>covenas": ["monteria>covenas"]
  };

  function preset(sentido) {
    var id = sentido === "regreso" ? "VUELTA" : "IDA";
    return T.presets.filter(function (p) { return p.id === id; })[0];
  }

  // % de batería que gasta ir de un punto al siguiente con el estilo del plan.
  function gasto(desde, hasta, plan) {
    var regreso = plan.dir === "regreso";
    var legs = TRAMOS[regreso ? hasta + ">" + desde : desde + ">" + hasta];
    var mult = T.styles[plan.style].mult * T.loads[MASA].mult;
    return legs.reduce(function (s, k) {
      var l = T.legs[k];
      return s + l.km * l.wh * (regreso ? l.ret : 1) * mult / 1000 / T.vehicle.usableKwh * 100;
    }, 0);
  }

  function meta(plan, id) {
    var s = plan.stops[NODO[id] || id];
    return s ? s.target : null;
  }

  // Los puntos en orden de viaje, con la batería con la que el plan sale de cada uno.
  function recorrido(plan) {
    var ids = plan.dir === "regreso" ? ORDEN.slice().reverse() : ORDEN;
    var soc = plan.startSoc, out = [];
    ids.forEach(function (id, i) {
      var llega = soc;
      if (i > 0) llega = soc - gasto(ids[i - 1], id, plan);
      var cargarA = i > 0 && i < ids.length - 1 ? meta(plan, id) : null;
      soc = cargarA != null && cargarA > llega ? cargarA : llega;
      out.push({ id: id, nombre: PUNTOS[id].nombre, km: PUNTOS[id].km, llega: llega, sale: soc, cargarA: cargarA });
    });
    return out;
  }

  function leer(soc) {
    var txt = String(soc == null ? "" : soc).trim();
    if (!txt) return { valor: null };
    var n = /^\d{1,3}([.,]\d+)?$/.test(txt) ? parseFloat(txt.replace(",", ".")) : NaN;
    if (!(n >= 0 && n <= 100)) return { valor: null, error: "Escribe un número entre 0 y 100." };
    return { valor: n };
  }

  // opts: { sentido: "ida"|"regreso", kmIda: km desde Medellín, soc: lo que marca el carro }
  function evaluar(opts) {
    if (opts.kmIda == null) return null;
    var plan = preset(opts.sentido), pts = recorrido(plan);
    var signo = plan.dir === "regreso" ? -1 : 1;
    function adelante(p) { return (p.km - opts.kmIda) * signo; }

    var aqui = pts.filter(function (p) { return p.cargarA != null && Math.abs(adelante(p)) <= EN_PARADA_KM; })[0] || null;
    var i = 0;
    while (i < pts.length - 1 && (adelante(pts[i + 1]) <= EN_PARADA_KM)) i++;
    var desde = pts[i], hasta = pts[i + 1] || null;
    var lectura = leer(opts.soc);
    var res = { aqui: aqui, proximo: null, esperado: desde.llega, nivel: null };
    if (lectura.error) res.error = lectura.error;

    if (!hasta) return res;

    var total = gasto(desde.id, hasta.id, plan);
    var frac = Math.max(0, Math.min(1, (opts.kmIda - desde.km) / (hasta.km - desde.km)));
    var colchon = COLCHON[desde.id + ">" + hasta.id] || 0;
    var falta = total * (1 - frac) + colchon;
    res.esperado = desde.sale - total * frac;
    res.proximo = {
      id: hasta.id, nombre: hasta.nombre, km: adelante(hasta), cargarA: hasta.cargarA,
      llegadaPlan: desde.sale - total - colchon, colchon: colchon
    };
    if (lectura.valor != null) {
      var llegada = lectura.valor - falta;
      res.proximo.llegada = llegada;
      res.nivel = llegada >= BIEN ? "bien" : llegada >= MINIMO ? "despacio" : "noLlega";
    }
    return res;
  }

  window.COPILOTO = { evaluar: evaluar };
})();
