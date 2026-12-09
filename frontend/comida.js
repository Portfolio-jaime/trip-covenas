// Página Comida: arma el menú, calcula el presupuesto y lo comparte. Datos en comida-data.js.
(function () {
  "use strict";

  var D = window.COMIDA_DATA;

  function personasValidas(v) {
    var n = Number(v);
    return Number.isInteger(n) && n >= 1 && n <= 60 ? n : D.personasBase;
  }

  function plato(tipo, id, base) {
    var lista = D.platos[tipo];
    return lista.filter(function (x) { return x.id === id; })[0] || lista.filter(function (x) { return x.id === base; })[0];
  }

  // estado: { personas, platos: {"30-almuerzo": id}, extras: {id: true}, dosCocineras }
  function calcular(estado) {
    var n = personasValidas(estado.personas), f = n / D.personasBase;
    var elegidos = estado.platos || {}, extras = estado.extras || {};
    function ajustar(precio) { return Math.round(precio * f / 1000) * 1000; }
    var dias = D.dias.map(function (d) {
      var comidas = d.comidas.map(function (c) {
        var key = d.id + "-" + c.tipo, p = plato(c.tipo, elegidos[key], c.base);
        return { key: key, tipo: c.tipo, id: p.id, nombre: p.nombre, precio: ajustar(p.precio) };
      });
      var bebidas = d.bebidas ? ajustar(D.bebidasPorDia) : 0;
      return { nombre: d.nombre, comidas: comidas, bebidas: bebidas,
        total: comidas.reduce(function (s, c) { return s + c.precio; }, bebidas) };
    });
    var extra = D.extras.reduce(function (s, x) { return s + (extras[x.id] ? ajustar(x.precio) : 0); }, 0);
    var mercado = dias.reduce(function (s, d) { return s + d.total; }, extra);
    var cocina = D.cocinera + (estado.dosCocineras ? D.segundaCocinera : 0);
    var total = mercado + D.despensa + cocina;
    return { personas: n, dias: dias, extra: extra, mercado: mercado, despensa: D.despensa, cocina: cocina,
      total: total, porPersona: Math.round(total / n / 1000) * 1000, ajustar: ajustar };
  }

  window.COMIDA = { calcular: calcular };
  if (typeof document === "undefined") return;

  // ---------------- Pantalla ----------------
  var estado = {};
  try { estado = JSON.parse(localStorage.getItem("comida") || "{}") || {}; } catch (e) { estado = {}; }
  estado.platos = estado.platos || {};
  estado.extras = estado.extras || {};

  function $(id) { return document.getElementById(id); }
  function plata(n) { return "$" + n.toLocaleString("es-CO"); }
  function guardar() {
    try { localStorage.setItem("comida", JSON.stringify(estado)); } catch (e) { /* modo privado */ }
  }

  function pintar() {
    var r = calcular(estado);
    $("dias").innerHTML = r.dias.map(function (d) {
      return '<div class="b-card c-dia"><h3>' + d.nombre + " <span>" + plata(d.total) + "</span></h3>" +
        d.comidas.map(function (c) {
          return '<label class="c-comida">' + D.etiquetas[c.tipo] + '<select data-k="' + c.key + '">' +
            D.platos[c.tipo].map(function (p) {
              return '<option value="' + p.id + '"' + (p.id === c.id ? " selected" : "") + ">" + p.nombre + " · " + plata(r.ajustar(p.precio)) + "</option>";
            }).join("") + "</select></label>";
        }).join("") +
        (d.bebidas ? '<p class="section-note">Incluye bebidas y hielo: ' + plata(d.bebidas) + "</p>" : "") + "</div>";
    }).join("");
    $("extras").innerHTML = D.extras.map(function (x) {
      return '<label class="c-extra"><input type="checkbox" data-x="' + x.id + '"' + (estado.extras[x.id] ? " checked" : "") + "> " +
        x.nombre + " · " + plata(r.ajustar(x.precio)) + "</label>";
    }).join("");
    $("t-total").textContent = plata(r.total);
    $("t-persona").textContent = plata(r.porPersona) + " por persona (" + r.personas + ")";
    $("t-detalle").textContent = "Mercado " + plata(r.mercado) + " · despensa " + plata(r.despensa) + " · cocina " + plata(r.cocina);
  }

  function mensaje() {
    var r = calcular(estado);
    return "🍽 *Menú Coveñas* (" + r.personas + " personas)\n\n" + r.dias.map(function (d) {
      return "*" + d.nombre + "*\n" + d.comidas.map(function (c) { return "• " + D.etiquetas[c.tipo] + ": " + c.nombre; }).join("\n");
    }).join("\n\n") + "\n\nPresupuesto estimado: " + plata(r.total) + " (" + plata(r.porPersona) + " por persona), sin licor.";
  }

  $("c-personas").value = personasValidas(estado.personas);
  $("c-dos").checked = !!estado.dosCocineras;
  $("c-personas").addEventListener("input", function (e) { estado.personas = e.target.value; guardar(); pintar(); });
  $("c-dos").addEventListener("change", function (e) { estado.dosCocineras = e.target.checked; guardar(); pintar(); });
  document.addEventListener("change", function (e) {
    var k = e.target.getAttribute("data-k"), x = e.target.getAttribute("data-x");
    if (k) estado.platos[k] = e.target.value;
    else if (x) estado.extras[x] = e.target.checked;
    else return;
    guardar(); pintar();
  });
  $("c-compartir").addEventListener("click", function () {
    window.open("https://wa.me/?text=" + encodeURIComponent(mensaje()), "_blank", "noopener");
  });
  pintar();

  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(function () {});
})();
