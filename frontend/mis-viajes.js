// Pantalla "Mis viajes". Toda la lógica de datos vive en tesla-viajes.js.
(function () {
  var V = window.TESLA_VIAJES, D = window.TESLA_DATA, C = window.TESLA_CONFIG;
  function $(id) { return document.getElementById(id); }
  function nombre(k) { return D.nodes[k] ? D.nodes[k].short : k; }

  function llenarSelect(sel, pares, val) {
    sel.textContent = "";
    pares.forEach(function (p) {
      var o = document.createElement("option");
      o.value = p[0]; o.textContent = p[1];
      if (p[0] === val) o.selected = true;
      sel.appendChild(o);
    });
  }

  function init() {
    var pts = V.puntos().map(function (k) { return [k, nombre(k)]; });
    llenarSelect($("v-desde"), pts, "popalito");
    llenarSelect($("v-hasta"), pts, "fatima");
    llenarSelect($("v-clima"), Object.keys(V.CLIMAS).map(function (k) { return [k, V.CLIMAS[k]]; }), "normal");
    var h = new Date();
    $("v-fecha").value = h.getFullYear() + "-" + ("0" + (h.getMonth() + 1)).slice(-2) + "-" + ("0" + h.getDate()).slice(-2);
    pintar();
  }

  function pintar() {
    var lista = V.leer(), box = $("v-list");
    $("v-count").textContent = lista.length ? lista.length + (lista.length === 1 ? " tramo" : " tramos") : "";
    box.textContent = "";
    if (!lista.length) {
      var e = document.createElement("div"); e.className = "mt-empty";
      e.textContent = "Aún no hay tramos. Después de tu primer tramo con carga real, anótalo aquí.";
      box.appendChild(e);
    }
    lista.forEach(function (x) {
      var a = V.analizar(x), card = document.createElement("div"); card.className = "mt-trip";
      var top = document.createElement("div"); top.className = "mt-trip-top";
      var t = document.createElement("b"); t.textContent = nombre(x.desde) + " → " + nombre(x.hasta);
      var f = document.createElement("small"); f.textContent = x.fecha;
      top.appendChild(t); top.appendChild(f); card.appendChild(top);
      var bar = document.createElement("div"); bar.className = "mt-bar";
      var diff = a ? Math.round((a.razon - 1) * 100) : 0;
      [[x.sale + "% → " + x.llega + "%", ""],
       [a ? a.whKmReal + " Wh/km real" : "", diff > 5 ? "mal" : (diff < -5 ? "bien" : "")],
       [a ? a.whKmModelo + " Wh/km modelo" : "", ""],
       [x.velocidad ? x.velocidad + " km/h" : "", ""],
       [V.CLIMAS[x.clima] + ", " + x.personas + " pers.", ""]].forEach(function (p) {
        if (!p[0]) return;
        var s = document.createElement("span"); s.textContent = p[0]; if (p[1]) s.className = p[1]; bar.appendChild(s);
      });
      card.appendChild(bar);
      if (x.nota) { var n = document.createElement("small"); n.textContent = x.nota; card.appendChild(n); }
      var d = document.createElement("button"); d.type = "button"; d.className = "mt-del"; d.textContent = "Borrar";
      d.addEventListener("click", function () { V.borrar(x.id); pintar(); });
      var row = document.createElement("div"); row.appendChild(d); card.appendChild(row);
      box.appendChild(card);
    });

    var s = V.sugerencia(lista), el = $("v-sug"), btn = $("v-aplicar");
    var actual = C ? C.leer().ajustePct : 0;
    btn.hidden = true;
    if (s.ajustePct === null) {
      el.className = "mt-sug neutral";
      el.textContent = "Registra al menos 2 tramos para recibir una sugerencia. Llevas " + s.tramos + ".";
    } else if (s.ajustePct === actual) {
      el.className = "mt-sug";
      el.textContent = "Con " + s.tramos + " tramos tu ajuste actual (" + actual + "%) ya coincide con lo que gastas.";
    } else {
      el.className = "mt-sug";
      el.textContent = "Con " + s.tramos + " tramos gastas " + (s.ajustePct > 0 ? s.ajustePct + "% más" : Math.abs(s.ajustePct) + "% menos") +
        " que el modelo base. Ajuste sugerido: " + s.ajustePct + "% (ahora tienes " + actual + "%).";
      btn.hidden = false; btn.setAttribute("data-pct", String(s.ajustePct));
    }
  }

  $("v-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var x = V.agregar({ fecha: $("v-fecha").value, desde: $("v-desde").value, hasta: $("v-hasta").value,
      sale: $("v-sale").value, llega: $("v-llega").value, velocidad: $("v-vel").value, clima: $("v-clima").value,
      personas: $("v-pers").value, nota: $("v-nota").value });
    $("v-msg").textContent = x ? "Guardado." : "Revisa los datos: 'llegas' debe ser menor que 'sales' y los puntos distintos.";
    if (x) { $("v-sale").value = ""; $("v-llega").value = ""; $("v-nota").value = ""; pintar(); }
  });
  $("v-aplicar").addEventListener("click", function () {
    var pct = parseFloat($("v-aplicar").getAttribute("data-pct"));
    if (!C || !isFinite(pct)) return;
    C.guardar({ usableKwh: C.leer().usableKwh, ajustePct: pct });
    $("v-sug").textContent = "Listo: ajuste de " + pct + "% guardado. El planificador lo usa al abrirse.";
    $("v-aplicar").hidden = true;
  });
  $("v-exp").addEventListener("click", function () {
    var t = V.exportar();
    $("v-io").value = t;
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).catch(function () {});
  });
  $("v-imp").addEventListener("click", function () {
    var n = V.importar($("v-io").value);
    $("v-sug").className = "mt-sug neutral";
    $("v-sug").textContent = n < 0 ? "El texto no es válido." : "Importados " + n + " tramos nuevos.";
    pintar();
  });
  init();
})();
