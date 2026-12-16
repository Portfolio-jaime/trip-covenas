// "Mi kit de carga": qué adaptadores llevo y dónde puedo cargar con ellos. Se guarda en este celular.
(function () {
  var CLAVE = "tesla-kit";
  var EQUIPO = {
    movil: "Cargador móvil + enchufe 110 V",
    "14-50": "Adaptador NEMA 14-50 (220 V)",
    "10-50": "Adaptador NEMA 10-50 (220 V)",
    ccs1: "Adaptador CCS1 → CCS2 (cargadores rápidos)"
  };
  // amps = máximo que se puede pedir en esa toma; el cargador móvil no pasa de 32 A.
  var TOMAS = {
    desconocida: { label: "No sé qué toma es" },
    "5-15": { label: "Toma normal 110 V", volt: 110, amps: 12, requiere: "movil" },
    "14-50": { label: "NEMA 14-50 (220 V, 4 patas)", volt: 220, amps: 32, requiere: "14-50" },
    "10-50": { label: "NEMA 10-50 (220 V, 3 patas, estufa)", volt: 220, amps: 32, requiere: "10-50" }
  };
  var LUGARES = [
    { id: "cabana", nombre: "Cabaña #2 (Coveñas)", toma: "desconocida", nota: "Preguntar a la propietaria qué toma hay y pedir foto." },
    { id: "botanico", nombre: "Botánico Hotel y Spa (Caucasia)", toma: "10-50", nota: "Según un viajero; llamar antes: +57 312 2094960." },
    { id: "amigos", nombre: "Casa de amigos (Balsillas)", toma: "desconocida", nota: "Reportaron 220 V en el enchufe del fogón." }
  ];

  function texto(v, max) { return String(v == null ? "" : v).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max); }
  function numero(v, min, max) { var n = parseFloat(v); return isFinite(n) && n > 0 ? Math.min(max, Math.max(min, n)) : 0; }

  function limpiar(d) {
    var equipo = {};
    Object.keys(EQUIPO).forEach(function (k) { equipo[k] = d && d.equipo ? !!d.equipo[k] : true; });
    var lugares = (d && Array.isArray(d.lugares) ? d.lugares : LUGARES).slice(0, 20).map(function (l, i) {
      return {
        id: texto(l && l.id, 40) || "l" + i,
        nombre: texto(l && l.nombre, 60) || "Lugar",
        toma: l && TOMAS[l.toma] ? l.toma : "desconocida",
        voltios: numero(l && l.voltios, 100, 250),
        breaker: numero(l && l.breaker, 10, 100),
        nota: texto(l && l.nota, 200)
      };
    });
    return { equipo: equipo, lugares: lugares };
  }

  function leer() {
    try { return limpiar(JSON.parse(localStorage.getItem(CLAVE) || "null")); }
    catch (e) { return limpiar(null); }
  }

  function guardar(d) {
    try { localStorage.setItem(CLAVE, JSON.stringify(limpiar(d))); return true; } catch (e) { return false; }
  }

  function calcular(lugar, equipo, bateria) {
    var t = TOMAS[lugar.toma] || TOMAS.desconocida;
    if (!t.volt) return { puede: false, motivo: "Falta saber qué toma hay. Pide una foto antes de ir.", avisos: [] };
    if (!equipo.movil) return { puede: false, motivo: "Sin el cargador móvil no se carga en una toma de pared.", avisos: [] };
    if (!equipo[t.requiere]) return { puede: false, motivo: "Te falta: " + EQUIPO[t.requiere] + ". Otro adaptador no entra en esa toma.", avisos: [] };
    var avisos = [], amps = t.amps;
    var volt = t.volt > 110 && lugar.voltios ? lugar.voltios : t.volt;
    if (lugar.breaker && Math.floor(lugar.breaker * 0.8) < amps) {
      amps = Math.floor(lugar.breaker * 0.8);
      avisos.push("Breaker de " + lugar.breaker + " A: baja la carga a " + amps + " A en la pantalla del carro.");
    } else if (!lugar.breaker && amps > 12) {
      avisos.push("Confirma que el breaker sea de 40 A o más; si no sabes, baja a 24 A.");
    }
    if (lugar.toma === "10-50") avisos.push("La 10-50 no tiene tierra dedicada: revisa que la toma esté en buen estado y no caliente.");
    var kw = volt * amps / 1000;
    var util = kw * 0.9; // pérdidas de carga
    return {
      puede: true, amps: amps, volt: volt, kw: kw,
      porHora: util / bateria.usable * 100,
      horas: Math.max(0, 100 - bateria.desde) / 100 * bateria.usable / util,
      avisos: avisos
    };
  }

  window.TESLA_KIT = { EQUIPO: EQUIPO, TOMAS: TOMAS, leer: leer, guardar: guardar, limpiar: limpiar, calcular: calcular };

  // ---- Pantalla (solo en mi-tesla.html) ----
  if (typeof document === "undefined") return;
  var raiz = document.getElementById("kit");
  if (!raiz) return;

  function nodo(tag, cls, txt) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt != null) n.textContent = txt;
    return n;
  }

  var datos = leer();
  var lista = document.getElementById("kit-lugares");
  var desde = document.getElementById("kit-desde");
  var msg = document.getElementById("kit-msg");

  function persistir() { if (!guardar(datos)) msg.textContent = "No se pudo guardar en este navegador."; }

  function usable() { return window.TESLA_CONFIG ? window.TESLA_CONFIG.leer().usableKwh : 60; }

  function resultado(box, lugar) {
    var r = calcular(lugar, datos.equipo, { desde: parseFloat(desde.value) || 0, usable: usable() });
    box.textContent = "";
    box.className = "mt-sug" + (r.puede ? "" : " neutral");
    if (!r.puede) { box.textContent = r.motivo; return; }
    var h = Math.floor(r.horas), m = Math.round((r.horas - h) * 60);
    if (m === 60) { h++; m = 0; }
    box.appendChild(nodo("b", null, "Sí puedes: " + r.amps + " A · " + r.kw.toFixed(1) + " kW · +" + r.porHora.toFixed(1) + "% por hora"));
    box.appendChild(nodo("div", null, "Hasta 100%: " + h + " h " + m + " min"));
    r.avisos.forEach(function (a) { box.appendChild(nodo("div", null, "⚠️ " + a)); });
  }

  function campo(etiqueta, control) {
    var l = nodo("label", null, etiqueta);
    l.appendChild(control);
    return l;
  }

  function entrada(lugar, clave, placeholder, salida) {
    var i = nodo("input");
    i.type = "number"; i.inputMode = "numeric"; i.placeholder = placeholder; i.value = lugar[clave] || "";
    i.addEventListener("change", function () {
      lugar[clave] = parseFloat(i.value) || 0;
      datos = limpiar(datos); persistir(); pintar();
    });
    return i;
  }

  function pintar() {
    lista.textContent = "";
    datos.lugares.forEach(function (lugar, idx) {
      var card = nodo("div", "mt-trip");
      var top = nodo("div", "mt-trip-top");
      top.appendChild(nodo("b", null, lugar.nombre));
      var quitar = nodo("button", "mt-del", "Quitar");
      quitar.type = "button";
      quitar.addEventListener("click", function () { datos.lugares.splice(idx, 1); persistir(); pintar(); });
      top.appendChild(quitar);
      card.appendChild(top);
      if (lugar.nota) card.appendChild(nodo("small", null, lugar.nota));

      var form = nodo("div", "mt-form cols3");
      var sel = nodo("select");
      Object.keys(TOMAS).forEach(function (k) {
        var o = nodo("option", null, TOMAS[k].label); o.value = k; sel.appendChild(o);
      });
      sel.value = lugar.toma;
      sel.addEventListener("change", function () { lugar.toma = sel.value; persistir(); pintar(); });
      form.appendChild(campo("Toma", sel));
      form.appendChild(campo("Voltios", entrada(lugar, "voltios", "220")));
      form.appendChild(campo("Breaker (A)", entrada(lugar, "breaker", "no sé")));
      card.appendChild(form);

      var box = nodo("div");
      resultado(box, lugar);
      card.appendChild(box);
      lista.appendChild(card);
    });
    if (!datos.lugares.length) lista.appendChild(nodo("div", "mt-empty", "Aún no hay lugares. Añade uno abajo."));
  }

  var equipoBox = document.getElementById("kit-equipo");
  Object.keys(EQUIPO).forEach(function (k) {
    var l = nodo("label", "mt-check"), c = nodo("input");
    c.type = "checkbox"; c.checked = datos.equipo[k];
    c.addEventListener("change", function () { datos.equipo[k] = c.checked; persistir(); pintar(); });
    l.appendChild(c); l.appendChild(nodo("span", null, EQUIPO[k]));
    equipoBox.appendChild(l);
  });

  desde.addEventListener("input", pintar);
  document.getElementById("kit-add").addEventListener("submit", function (e) {
    e.preventDefault();
    var n = document.getElementById("kit-nombre");
    if (!n.value.trim()) return;
    datos.lugares.push({ id: "l" + Date.now(), nombre: n.value, toma: "desconocida" });
    datos = limpiar(datos); n.value = ""; persistir(); pintar();
  });
  pintar();
})();
