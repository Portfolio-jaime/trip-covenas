// Día de viaje: posición en la ruta, alertas, próximas paradas y mensajes para el grupo.
// Todo corre en el navegador con datos guardados (viaje-data.js, tesla-data.js): sin API,
// para que funcione en los tramos sin señal.
(function () {
  "use strict";

  var D = window.VIAJE_DATA;
  var T = window.TESLA_DATA || { chargers: {} };
  var KMH = 65;            // velocidad media de manejo con pueblos y peajes (OSRM: 552 km en ~8,5 h)
  var HUECO_KM = 45;       // tramo sin gasolina que merece alerta
  var GPS_LEJOS_M = 3000;  // más lejos que esto de la ruta = posición poco confiable

  var ICON = { gasolina: "⛽", carga: "⚡", comida: "🍽", peaje: "🚧" };
  var FILTROS_POR_TIPO = { tesla: ["carga", "comida", "peaje"], gasolina: ["gasolina", "comida", "peaje"] };

  // ---------------- Estado (se recuerda en el celular) ----------------
  var guardado = {};
  try { guardado = JSON.parse(localStorage.getItem("viaje") || "{}"); } catch (e) { guardado = {}; }
  var S = {
    nombre: guardado.nombre || "",
    tipo: guardado.tipo || "gasolina",
    sentido: guardado.sentido || "ida",
    filtros: guardado.filtros || FILTROS_POR_TIPO[guardado.tipo || "gasolina"],
    gps: !!guardado.gps,
    kmIda: null,      // posición en km medidos desde Medellín
    lat: null, lon: null, lejosM: 0, gpsAt: null, gpsError: ""
  };
  function guardar() {
    try {
      localStorage.setItem("viaje", JSON.stringify({
        nombre: S.nombre, tipo: S.tipo, sentido: S.sentido, filtros: S.filtros, gps: S.gps
      }));
    } catch (e) { /* modo privado: no pasa nada */ }
  }

  // ---------------- Utilidades ----------------
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function km1(n) { return Math.round(n).toLocaleString("es-CO"); }
  function hora(d) { return d.toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit" }); }
  function enKm(d) { return d < 1 ? "aquí" : "en " + km1(d) + " km"; }
  function mapsIr(lat, lon) { return "https://www.google.com/maps/dir/?api=1&destination=" + lat + "," + lon; }
  function mapsVer(lat, lon) { return "https://maps.google.com/?q=" + lat.toFixed(5) + "," + lon.toFixed(5); }

  var total = D.kmTotal;
  var ida = function () { return S.sentido === "ida"; };
  var origen = function () { return ida() ? "Medellín" : "Coveñas"; };
  var destino = function () { return ida() ? "Coveñas" : "Medellín"; };

  // km recorridos en el sentido del viaje
  function recorrido() { return S.kmIda == null ? null : (ida() ? S.kmIda : total - S.kmIda); }
  // distancia (en el sentido del viaje) desde la posición actual hasta un km de la ruta; negativa = ya pasó
  function adelante(kmIda) {
    var base = S.kmIda == null ? (ida() ? 0 : total) : S.kmIda;
    return ida() ? kmIda - base : base - kmIda;
  }

  // Punto de la ruta más cercano a una coordenada.
  function enRuta(lat, lon) {
    var best = null, bestD = Infinity, cos = Math.cos(lat * Math.PI / 180);
    for (var i = 0; i < D.ruta.length; i++) {
      var p = D.ruta[i], dy = p[0] - lat, dx = (p[1] - lon) * cos, d = dy * dy + dx * dx;
      if (d < bestD) { bestD = d; best = p; }
    }
    return { km: best[2], lejosM: Math.sqrt(bestD) * 111320 };
  }

  // "cerca de Remedios" si está a menos de 12 km de un pueblo; si no, "entre Popalito y Remedios".
  function lugar(kmIda) {
    var ps = D.pueblos.slice().sort(function (a, b) { return a.km - b.km; });
    var cerca = ps.filter(function (p) { return Math.abs(p.km - kmIda) < 12; })[0];
    if (cerca) return "cerca de " + cerca.nombre;
    var antes = ps.filter(function (p) { return p.km <= kmIda; }).pop() || ps[0];
    var despues = ps.filter(function (p) { return p.km > kmIda; })[0] || ps[ps.length - 1];
    if (!ida()) { var t = antes; antes = despues; despues = t; }
    return "entre " + antes.nombre + " y " + despues.nombre;
  }

  function cargador(p) { return p.ref && T.chargers ? T.chargers[p.ref] : null; }

  function proximas(tipos, limite) {
    return D.paradas
      .filter(function (p) { return tipos.indexOf(p.tipo) !== -1 && adelante(p.km) >= -0.5; })
      .sort(function (a, b) { return adelante(a.km) - adelante(b.km); })
      .slice(0, limite || 999);
  }

  // Tramos largos sin estación de gasolina (en km de ida), incluido el inicio y el final.
  function huecosGasolina() {
    var kms = D.paradas.filter(function (p) { return p.tipo === "gasolina"; }).map(function (p) { return p.km; });
    kms = [0].concat(kms, [total]).sort(function (a, b) { return a - b; });
    var out = [];
    for (var i = 1; i < kms.length; i++) if (kms[i] - kms[i - 1] >= HUECO_KM) out.push({ desde: kms[i - 1], hasta: kms[i] });
    return out;
  }
  var HUECOS = huecosGasolina();

  // ---------------- Configuración ----------------
  function pintarChips(contId, valor, attr) {
    Array.prototype.forEach.call($(contId).querySelectorAll(".chip"), function (b) {
      var v = b.getAttribute(attr);
      b.setAttribute("aria-pressed", String(Array.isArray(valor) ? valor.indexOf(v) !== -1 : v === valor));
    });
  }

  function initConfig() {
    $("cfg-nombre").value = S.nombre;
    $("cfg-nombre").addEventListener("input", function (e) { S.nombre = e.target.value.trim(); guardar(); });
    $("cfg-tipo").addEventListener("click", function (e) {
      var v = e.target.closest(".chip"); if (!v) return;
      S.tipo = v.dataset.v; S.filtros = FILTROS_POR_TIPO[S.tipo].slice(); guardar(); todo();
    });
    $("cfg-sentido").addEventListener("click", function (e) {
      var v = e.target.closest(".chip"); if (!v) return;
      S.sentido = v.dataset.v; guardar(); todo();
    });
    $("filtros").addEventListener("click", function (e) {
      var v = e.target.closest(".chip"); if (!v) return;
      var t = v.dataset.t, i = S.filtros.indexOf(t);
      if (i === -1) S.filtros.push(t); else S.filtros.splice(i, 1);
      guardar(); pintarParadas(); pintarChips("filtros", S.filtros, "data-t");
    });

    // Selector manual: pueblos, cargadores confirmados y peajes.
    var puntos = D.pueblos.map(function (p) { return { km: p.km, txt: p.nombre, lat: p.lat, lon: p.lon }; })
      .concat(D.paradas.filter(function (p) { return p.ref || p.tipo === "peaje"; })
        .map(function (p) { return { km: p.km, txt: ICON[p.tipo] + " " + p.nombre, lat: p.lat, lon: p.lon }; }))
      .sort(function (a, b) { return a.km - b.km; });
    var sel = $("pos-manual");
    sel.innerHTML = '<option value="">— elegir —</option>' + puntos.map(function (p, i) {
      return '<option value="' + i + '">km ' + km1(p.km) + " · " + esc(p.txt) + "</option>";
    }).join("");
    sel.addEventListener("change", function () {
      if (sel.value === "") return;
      var p = puntos[+sel.value];
      pararGps();
      S.kmIda = p.km; S.lat = p.lat; S.lon = p.lon; S.lejosM = 0; S.gpsAt = null; S.gpsError = "";
      todo();
    });
  }

  // ---------------- GPS ----------------
  var watchId = null;
  function iniciarGps() {
    if (!navigator.geolocation) { S.gpsError = "Este navegador no da la ubicación."; todo(); return; }
    S.gps = true; guardar();
    $("gps-btn").textContent = "📍 Buscando…";
    watchId = navigator.geolocation.watchPosition(function (pos) {
      var r = enRuta(pos.coords.latitude, pos.coords.longitude);
      S.lat = pos.coords.latitude; S.lon = pos.coords.longitude;
      S.kmIda = r.km; S.lejosM = r.lejosM; S.gpsAt = new Date(); S.gpsError = "";
      $("pos-manual").value = "";
      todo();
    }, function (err) {
      S.gpsError = err.code === 1 ? "Permiso de ubicación negado: actívalo en el navegador o elige el punto a mano."
        : "No se pudo leer la ubicación (sin señal de GPS). Elige el punto a mano.";
      todo();
    }, { enableHighAccuracy: true, maximumAge: 30000, timeout: 30000 });
  }
  function pararGps() {
    if (watchId != null) navigator.geolocation.clearWatch(watchId);
    watchId = null; S.gps = false; guardar();
  }

  // ---------------- Pintar ----------------
  function pintarPosicion() {
    var r = recorrido();
    $("gps-btn").textContent = watchId != null ? "📍 GPS activo" : "📍 Usar mi ubicación";
    if (r == null) {
      $("pos-km").textContent = "—"; $("pos-falta").textContent = km1(total); $("pos-bar").style.width = "0%";
      $("pos-meta").textContent = S.gpsError || "Activa la ubicación o elige dónde van:";
      return;
    }
    var falta = Math.max(0, total - r);
    $("pos-km").textContent = km1(r);
    $("pos-falta").textContent = km1(falta);
    $("pos-bar").style.width = Math.min(100, r / total * 100) + "%";
    var llegada = new Date(Date.now() + falta / KMH * 3600000);
    var l = lugar(S.kmIda);
    $("pos-meta").textContent = l.charAt(0).toUpperCase() + l.slice(1) + " · llegada aprox. " + hora(llegada) +
      " (manejando, sin contar paradas)" + (S.gpsAt ? " · GPS " + hora(S.gpsAt) : "");
  }

  function alertas() {
    var out = [], r = recorrido();
    if (r == null) {
      out.push({ n: "info", t: "Sin posición todavía", d: "Activa la ubicación o elige el punto a mano para ver las alertas de lo que viene." });
      if (S.tipo === "gasolina") {
        out.push({ n: "media", t: "Salgan con el tanque lleno", d: "En el mapa hay tramos largos sin gasolina: " +
          HUECOS.map(function (h) { return "km " + km1(ida() ? h.desde : total - h.hasta) + "–" + km1(ida() ? h.hasta : total - h.desde); }).join(", ") + "." });
      } else {
        out.push({ n: "media", t: "Carguen al 100% en Popalito", d: "Fátima es el único cargador rápido en ~300 km y la señal ahí se cae: tengan la app de Terpel abierta y el celular cerca del carro." });
      }
      return out;
    }
    if (S.lejosM > GPS_LEJOS_M) {
      out.push({ n: "media", t: "Estás a " + km1(S.lejosM / 1000) + " km de la ruta", d: "¿Desvío o ruta distinta? Los km y las paradas son aproximados hasta volver a la vía." });
    }
    if (total - r < 2) {
      out.push({ n: "info", t: "¡Llegaron a " + destino() + "! 🎉", d: "Avisen al grupo con el botón 🏁." });
      return out;
    }

    if (S.tipo === "gasolina") {
      var g = proximas(["gasolina"], 1)[0];
      var hueco = HUECOS.filter(function (h) {
        var ini = ida() ? h.desde : h.hasta;
        return adelante(ini) >= -0.5 && adelante(ini) < 80;
      })[0];
      if (!g) {
        out.push({ n: "alta", t: "No hay más gasolina en el mapa hasta " + destino(), d: "Si les falta, pregunten en el próximo pueblo." });
      } else if (adelante(g.km) > HUECO_KM) {
        out.push({ n: "alta", t: "Próxima gasolina a " + km1(adelante(g.km)) + " km", d: g.nombre + " (km " + km1(g.km) + "). Si van por debajo de 1/4 de tanque, no se arriesguen." });
      } else if (hueco) {
        var largo = hueco.hasta - hueco.desde;
        var borde = ida() ? hueco.desde : hueco.hasta;
        var ultima = D.paradas.filter(function (p) { return p.tipo === "gasolina" && Math.abs(p.km - borde) < 0.05; })[0];
        out.push({ n: "alta", t: "Tanqueen antes del km " + km1(ida() ? hueco.desde : total - hueco.hasta),
          d: "Después vienen " + km1(largo) + " km sin estación en el mapa." +
            (ultima ? " La última antes del tramo: " + ultima.nombre + ", " + enKm(Math.max(0, adelante(ultima.km))) + "." : "") });
      } else {
        out.push({ n: "info", t: "Próxima gasolina en " + km1(adelante(g.km)) + " km", d: g.nombre + (g.desvioM > 150 ? " · a " + g.desvioM + " m de la vía" : "") });
      }
    } else {
      var c = proximas(["carga"], 99).filter(function (p) { return p.ref; })[0];
      if (!c) {
        out.push({ n: "info", t: "No quedan cargadores confirmados en la ruta", d: "Desde aquí hasta " + destino() + " no hay cargador rápido reportado." });
      } else {
        var info = cargador(c) || {};
        var d = adelante(c.km);
        out.push({ n: d > 150 ? "media" : "info", t: "Próximo cargador: " + (info.name || c.nombre) + " en " + km1(d) + " km",
          d: (info.statusText ? info.statusText + " · " : "") + (info.kw ? "~" + info.kw.realista + " kW reales" : "") +
            (c.ref === "fatima" ? " · La señal se cae: app de Terpel abierta y celular cerca del carro." : "") });
      }
    }

    var peaje = proximas(["peaje"], 1)[0];
    if (peaje && adelante(peaje.km) < 25) {
      out.push({ n: "info", t: "Peaje " + enKm(adelante(peaje.km)), d: peaje.nombre + ". Tengan efectivo a mano." });
    }
    if (S.gpsAt && Date.now() - S.gpsAt > 5 * 60000) {
      out.push({ n: "media", t: "El GPS no se actualiza desde las " + hora(S.gpsAt), d: "Puede ser falta de señal. Los km mostrados son de ese momento." });
    }
    return out;
  }

  var altasPrevias = "";
  function pintarAlertas() {
    var a = alertas();
    $("alertas").innerHTML = a.map(function (x) {
      return '<div class="v-alerta ' + x.n + '"><b>' + esc(x.t) + "</b>" + esc(x.d) + "</div>";
    }).join("");
    // Vibra cuando aparece una alerta roja nueva (sirve con el celular en el soporte).
    var altas = a.filter(function (x) { return x.n === "alta"; }).map(function (x) { return x.t; }).join("|");
    if (altas && altas !== altasPrevias && navigator.vibrate) navigator.vibrate([200, 100, 200]);
    altasPrevias = altas;
  }

  function badge(p) {
    if (p.tipo !== "carga") return "";
    var c = cargador(p);
    if (c) return '<span class="v-badge ' + (c.status === "ok" ? "ok" : "warn") + '">' + esc(c.statusText) + "</span>";
    return '<span class="v-badge osm">sin confirmar</span>';
  }

  function pintarParadas() {
    var lista = proximas(S.filtros, 15);
    var el = $("paradas");
    if (!S.filtros.length) { el.innerHTML = '<div class="empty-state">Elige al menos un tipo de parada.</div>'; return; }
    if (!lista.length) { el.innerHTML = '<div class="empty-state">No hay más paradas de ese tipo en el mapa hasta ' + destino() + ".</div>"; return; }
    el.innerHTML = lista.map(function (p) {
      var d = adelante(p.km);
      var meta = "km " + km1(p.km) + " · " + enKm(d) +
        (p.desvioM > 150 ? " · a " + p.desvioM + " m de la vía" : "") + (p.horario ? " · " + p.horario : "");
      return '<div class="ledger-row v-parada"><div class="ledger-main"><span>' + ICON[p.tipo] + " " + esc(p.nombre) + badge(p) +
        '</span><span class="ledger-meta">' + esc(meta) + "</span></div>" +
        '<a class="v-ir" href="' + mapsIr(p.lat, p.lon) + '" target="_blank" rel="noopener">Ir</a></div>';
    }).join("");
  }

  function pintarTimeline() {
    var items = D.pueblos.map(function (p) { return { km: p.km, cls: "pueblo", txt: p.nombre }; })
      .concat(D.paradas.filter(function (p) { return p.ref; }).map(function (p) {
        var c = cargador(p) || {};
        return { km: p.km, cls: "carga", txt: "⚡ " + (c.name || p.nombre) + (c.statusText ? " · " + c.statusText : "") };
      }))
      .concat(HUECOS.map(function (h) {
        return { km: ida() ? h.desde : h.hasta, cls: "hueco", txt: "⛽ " + km1(h.hasta - h.desde) + " km sin gasolina en el mapa" };
      }));
    items.sort(function (a, b) { return ida() ? a.km - b.km : b.km - a.km; });
    $("timeline").innerHTML = items.map(function (i) {
      var k = ida() ? i.km : total - i.km;
      var pasado = S.kmIda != null && adelante(i.km) < -1;
      return '<li class="' + i.cls + (pasado ? " pasado" : "") + '"><span class="km">km ' + km1(k) + "</span> " + esc(i.txt) + "</li>";
    }).join("");
  }

  // ---------------- Mensajes para el grupo ----------------
  function quien() { return S.nombre || (S.tipo === "tesla" ? "El Tesla" : "Nuestro carro"); }
  function donde() {
    if (S.kmIda == null) return "";
    return "km " + km1(recorrido()) + " (" + lugar(S.kmIda) + ")";
  }
  function linkUbicacion() { return S.lat != null ? "\n📍 " + mapsVer(S.lat, S.lon) : ""; }
  function llegadaTxt() {
    var r = recorrido(); if (r == null) r = 0;
    return hora(new Date(Date.now() + Math.max(0, total - r) / KMH * 3600000));
  }

  var MENSAJES = [
    { k: "salimos", t: "🚗 Salimos", s: "Hora y llegada", f: function () {
      return "🚗 " + quien() + ": salimos de " + origen() + " a las " + hora(new Date()) + ". Llegada aprox. " + llegadaTxt() + " (sin paradas).";
    } },
    { k: "vamos", t: "📍 Dónde vamos", s: "Km, faltan y ubicación", f: function () {
      if (S.kmIda == null) return "📍 " + quien() + ": vamos en camino a " + destino() + ".";
      return "📍 " + quien() + ": vamos por el " + donde() + ", faltan " + km1(total - recorrido()) + " km. Llegada aprox. " + llegadaTxt() + linkUbicacion();
    } },
    { k: "parada", t: "⛽ Paramos", s: "Tanquear o cargar", f: function () {
      var tipo = S.tipo === "tesla" ? "carga" : "gasolina";
      var p = proximas([tipo], 1)[0];
      var aqui = p && Math.abs(adelante(p.km)) < 3;
      var verbo = S.tipo === "tesla" ? "a cargar" : "a tanquear";
      return (S.tipo === "tesla" ? "⚡ " : "⛽ ") + quien() + ": paramos " + verbo +
        (aqui ? " en " + p.nombre : (S.kmIda != null ? " en el " + donde() : "")) + ". Les aviso cuando sigamos." + linkUbicacion();
    } },
    { k: "comida", t: "🍽 ¿Comemos?", s: "Propone el próximo sitio", f: function () {
      var p = proximas(["comida"], 1)[0];
      return "🍽 " + quien() + ": ¿paramos a comer?" + (p ? " Propongo " + p.nombre + " (km " + km1(ida() ? p.km : total - p.km) + ", en " + km1(adelante(p.km)) + " km): " + mapsVer(p.lat, p.lon) : "");
    } },
    { k: "problema", t: "⚠️ Problema", s: "Con ubicación", f: function () {
      return "⚠️ " + quien() + ": tenemos un problema" + (S.kmIda != null ? " en el " + donde() : "") + ". Ya les cuento." + linkUbicacion();
    } },
    { k: "llegamos", t: "🏁 Llegamos", s: "Al destino", f: function () {
      return "🏁 " + quien() + ": ¡llegamos a " + destino() + "! " + hora(new Date());
    } }
  ];

  function initAvisar() {
    $("avisar").innerHTML = MENSAJES.map(function (m) {
      return '<button type="button" class="v-aviso-btn" data-k="' + m.k + '">' + esc(m.t) + "<span>" + esc(m.s) + "</span></button>";
    }).join("");
    $("avisar").addEventListener("click", function (e) {
      var b = e.target.closest(".v-aviso-btn"); if (!b) return;
      var m = MENSAJES.filter(function (x) { return x.k === b.dataset.k; })[0];
      window.open("https://wa.me/?text=" + encodeURIComponent(m.f()), "_blank", "noopener");
    });
  }

  function pintarAvisar() {
    var b = document.querySelector('.v-aviso-btn[data-k="parada"]');
    if (b) b.firstChild.textContent = S.tipo === "tesla" ? "⚡ Paramos" : "⛽ Paramos";
    var l = document.querySelector('.v-aviso-btn[data-k="llegamos"] span');
    if (l) l.textContent = "A " + destino();
  }

  // ---------------- Copiloto de batería ----------------
  var LECTURA_VIGENTE_KM = 20; // más allá, la lectura escrita ya no sirve para opinar
  var lectura = null;          // { soc, km, sentido }

  function pct(n) { return Math.max(0, Math.round(n)) + "%"; }

  function pintarCopiloto() {
    $("copiloto").hidden = S.tipo !== "tesla";
    if (S.tipo !== "tesla" || !window.COPILOTO) return;
    var salida = $("cop-salida");
    function caja(n, t, d) { return '<div class="v-alerta ' + n + '"><b>' + esc(t) + "</b>" + esc(d) + "</div>"; }
    if (S.kmIda == null) {
      salida.innerHTML = caja("info", "Falta la posición", "Activa la ubicación o elige el punto en \"Dónde vamos\".");
      return;
    }
    // La lectura se evalúa donde se escribió, no donde va el carro ahora: si no,
    // el mismo número parecería cada vez mejor al avanzar.
    var vigente = lectura && lectura.sentido === S.sentido && Math.abs(S.kmIda - lectura.km) <= LECTURA_VIGENTE_KM;
    if (lectura && !vigente) { lectura = null; $("cop-soc").value = ""; }
    var r = window.COPILOTO.evaluar({ sentido: S.sentido, kmIda: lectura ? lectura.km : S.kmIda, soc: lectura ? lectura.soc : "" });
    var out = "";
    if (S.lejosM > GPS_LEJOS_M) out += caja("media", "Posición poco confiable", "Estás lejos de la ruta; el cálculo puede estar mal.");
    if (r.aqui) {
      out += caja("info", "En " + r.aqui.nombre + ": carga a " + r.aqui.cargarA + "%",
        r.aqui.id === "fatima" && S.sentido === "ida" ? "Mínimo 37% si está fallando; 60% si carga bien y no hay afán." : "Según tu plan.");
    }
    if (r.error) out += caja("media", "Revisa el número", r.error);
    if (!r.proximo) {
      out += caja("info", "Ya no quedan tramos", "Estás en " + destino() + ".");
    } else if (!r.nivel) {
      out += caja("info", "Aquí deberías tener unos " + pct(r.esperado),
        "Con el plan llegas a " + r.proximo.nombre + " con " + pct(r.proximo.llegadaPlan) + ". Escribe lo que marca el carro.");
    } else {
      var fin = r.proximo.nombre + " con " + pct(r.proximo.llegada) + " (plan: " + pct(r.proximo.llegadaPlan) + ")";
      var sale = r.aqui ? " Es si sales ya con ese %." : "";
      if (r.nivel === "bien") out += caja("info v-bien", "Vas bien", "Llegas a " + fin + "." + sale);
      else if (r.nivel === "despacio") out += caja("media", "Baja a 80 km/h", "Llegarías a " + fin + "." + sale);
      else out += caja("alta", "No llegas con margen", "Llegarías a " + fin + ". Carga antes o baja mucho la velocidad." + sale);
    }
    salida.innerHTML = out;
  }

  function initCopiloto() {
    $("cop-soc").addEventListener("input", function (e) {
      lectura = S.kmIda == null ? null : { soc: e.target.value, km: S.kmIda, sentido: S.sentido };
      pintarCopiloto();
    });
  }

  // ---------------- Antes de salir ----------------
  var LISTA = [
    { k: "grupo", tesla: true, t: "El 28: preguntar en el grupo si Popalito y Fátima funcionan" },
    { k: "mubon", tesla: true, t: "Confirmar el horario de MubOn La Castellana (al regreso se llega hacia las 6 a. m.)" },
    { k: "hotel", tesla: true, t: "Llamar al Botánico Hotel y Spa (Caucasia): respaldo con toma de 220 V (confirmar si es NEMA 10-50)" },
    { k: "apps", tesla: true, t: "Apps de Terpel y MubOn instaladas y con la cuenta lista" },
    { k: "adaptadores", tesla: true, t: "Adaptador CCS1/CCS2 y cargador portátil para 220 V" },
    { k: "toma", tesla: true, t: "Preguntar si la cabaña tiene toma para cargar" },
    { k: "tanque", tesla: false, t: "Tanquear lleno antes de salir" },
    { k: "pagina", t: "Abrir esta página con señal para que quede guardada" },
    { k: "efectivo", t: "Efectivo para peajes" },
    { k: "docs", t: "Documentos del carro y de cada persona" }
  ];
  var hechos = {};
  try { hechos = JSON.parse(localStorage.getItem("viaje-lista") || "{}") || {}; } catch (e) { hechos = {}; }

  function pintarLista() {
    var items = LISTA.filter(function (i) { return i.tesla === undefined || i.tesla === (S.tipo === "tesla"); });
    $("lista").innerHTML = items.map(function (i) {
      return '<li><label><input type="checkbox" data-k="' + i.k + '"' + (hechos[i.k] ? " checked" : "") + "> <span>" + esc(i.t) + "</span></label></li>";
    }).join("");
    $("lista-avance").textContent = items.filter(function (i) { return hechos[i.k]; }).length + " de " + items.length + " listos";
  }

  function initLista() {
    $("lista").addEventListener("change", function (e) {
      var k = e.target.getAttribute("data-k"); if (!k) return;
      hechos[k] = e.target.checked;
      try { localStorage.setItem("viaje-lista", JSON.stringify(hechos)); } catch (err) { /* modo privado */ }
      pintarLista();
    });
  }

  // ---------------- Todo ----------------
  function todo() {
    pintarChips("cfg-tipo", S.tipo, "data-v");
    pintarChips("cfg-sentido", S.sentido, "data-v");
    pintarChips("filtros", S.filtros, "data-t");
    $("ruta-linea").textContent = origen() + " → " + destino() + " · " + km1(total) + " km · ~" +
      Math.round(total / KMH) + " h de manejo sin contar paradas";
    pintarPosicion();
    pintarCopiloto();
    pintarLista();
    pintarAlertas();
    pintarAvisar();
    pintarParadas();
    pintarTimeline();
  }

  initConfig();
  initAvisar();
  initCopiloto();
  initLista();
  $("gps-btn").addEventListener("click", function () { if (watchId == null) iniciarGps(); });
  $("fuente").textContent = D.fuente + " Datos del " + D.generado + ". Cargadores confirmados: reportes de conductores (página Ruta Tesla).";
  todo();
  if (S.gps) iniciarGps();
  setInterval(function () { if (S.kmIda != null) { pintarPosicion(); pintarAlertas(); } }, 60000);

  // Sin señal: el service worker guarda esta página y sus datos al abrirla.
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").then(function () {
      return navigator.serviceWorker.ready;
    }).then(function () {
      $("offline-note").textContent = "✓ Lista para usar sin señal";
    }).catch(function () {});
  }
})();
