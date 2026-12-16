// Pestaña "Contingencia": reparto de la cabaña si cambian las noches de algunas personas.
// Por persona muestra la cuota original y, aparte, la contingente, con un mensaje para copiar.
// Los números los calcula la API a partir de la pestaña "Escenario" de la hoja.
(function () {
  function pesos(n) { return (n < 0 ? "-" : "") + "$" + Math.abs(Math.round(n)).toLocaleString("es-CO"); }

  function unir(nombres) {
    if (nombres.length <= 1) return nombres.join("");
    return nombres.slice(0, -1).join(", ") + " y " + nombres[nombres.length - 1];
  }

  function estado(cuota, falta) { return falta > 0 ? "falta " + pesos(falta) : (cuota > 0 ? "pagada ✓" : "al día"); }

  function mensaje(p, e) {
    var l = ["Hola " + p.nombre + " 👋",
      "Por la salida de " + unir(e.salen) + ", la cabaña pasa de " + pesos(e.tarifaOriginal) + " a " +
      pesos(e.tarifaNoche) + " por persona y noche.",
      "Cuota original: " + pesos(p.cuotaOriginal) + " (" + estado(p.cuotaOriginal, p.faltaOriginal) + ")",
      (p.cuotaContingente < 0 ? "Descuento: " : "Cuota contingente: ") + pesos(p.cuotaContingente) +
        " (" + estado(p.cuotaContingente, p.faltaContingente) + ")"];
    l.push(p.falta > 0 ? "Te falta consignar: " + pesos(p.falta) + "." : "Estás al día. ¡Gracias!");
    return l.join("\n");
  }

  function mensajes(e) {
    return e.personas.filter(function (p) { return p.va; }).map(function (p) { return { nombre: p.nombre, texto: mensaje(p, e) }; });
  }

  // Texto corto para el grupo de WhatsApp: una línea por persona, con las dos cuotas separadas.
  function resumenTexto(e) {
    var l = ["🏖️ Coveñas · cabaña sin " + unir(e.salen), ""];
    e.personas.forEach(function (p) {
      if (!p.va) return;
      l.push(p.nombre + ": original " + pesos(p.cuotaOriginal) + " (" + estado(p.cuotaOriginal, p.faltaOriginal) + ")" +
        " · contingente " + pesos(p.cuotaContingente) + " (" + estado(p.cuotaContingente, p.faltaContingente) + ")");
    });
    return l.join("\n");
  }

  function el(tag, cls, txt) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt != null) n.textContent = txt;
    return n;
  }

  function copiar(texto, btn) {
    var ok = function () { var t = btn.textContent; btn.textContent = "Copiado ✓"; setTimeout(function () { btn.textContent = t; }, 1800); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(texto).then(ok, function () {});
    else {
      var ta = el("textarea"); ta.value = texto; document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); ok(); } catch (x) {}
      document.body.removeChild(ta);
    }
  }

  function render(box, e) {
    box.textContent = "";
    var res = el("div", "b-card");
    res.appendChild(el("div", "b-name", "Sin " + unir(e.salen)));
    res.appendChild(el("p", "section-note", e.personasQueVan + " personas · " + e.nochesTotales + " noches · " +
      pesos(e.tarifaNoche) + " por persona y noche (antes " + pesos(e.tarifaOriginal) + ")"));
    res.appendChild(el("p", "section-note", "Falta de la cabaña: " + pesos(e.faltaOriginalTotal) + " de cuotas originales y " +
      pesos(e.faltaContingenteTotal) + " de contingentes. Lo ya abonado se mantiene."));
    box.appendChild(res);
    if (e.sinCoincidencia && e.sinCoincidencia.length) {
      var av = el("div", "b-card", "No encontré en Personas a: " + e.sinCoincidencia.join(", ") + ". Revisa el nombre en la pestaña Escenario.");
      av.style.cssText = "margin-top:12px;border-color:var(--amber)";
      box.appendChild(av);
    }

    var cabeza = el("div", "section-head"); cabeza.style.marginTop = "22px";
    cabeza.appendChild(el("h2", null, "Mensajes para enviar"));
    box.appendChild(cabeza);

    var todos = mensajes(e);
    var btnTodos = el("button", "share-btn", "Copiar todos los mensajes");
    btnTodos.type = "button";
    btnTodos.addEventListener("click", function () {
      copiar(todos.map(function (m) { return m.nombre + ":\n" + m.texto; }).join("\n\n———\n\n"), btnTodos);
    });
    box.appendChild(btnTodos);

    e.personas.forEach(function (p) {
      var card = el("div", "b-card"); card.style.marginTop = "12px";
      card.appendChild(el("div", "b-name", p.nombre + " · " + p.grupo));
      if (!p.va) {
        card.appendChild(el("p", "section-note", "No viaja. No tiene nada que consignar."));
        box.appendChild(card);
        return;
      }
      card.appendChild(el("p", "section-note", p.noches + " noches"));
      var pre = el("pre", null, mensaje(p, e));
      pre.style.cssText = "white-space:pre-wrap;font:inherit;font-size:14px;margin:8px 0;padding:10px;border-radius:10px;background:var(--surface-2)";
      card.appendChild(pre);
      var b = el("button", "share-btn", "Copiar mensaje"); b.type = "button";
      b.addEventListener("click", function () { copiar(mensaje(p, e), b); });
      card.appendChild(b);
      box.appendChild(card);
    });
  }

  // Lista por persona para Resumen y Personas: cuota original y, abajo y aparte, la contingente.
  // `extras` trae lo que cada quien tiene en gastos variables (la API normal), por nombre.
  function cuotas(box, e, extras) {
    box.textContent = "";
    e.personas.forEach(function (p) {
      var card = el("div", "b-card");
      var top = el("div", "b-top");
      var nombre = el("div");
      nombre.appendChild(el("span", "b-name", p.nombre));
      if (p.principal) nombre.appendChild(el("span", "pill rol", "Principal"));
      top.appendChild(nombre);
      var pill = !p.va ? ["pendiente", "No viaja"] : (p.falta > 0 ? ["debe", "Falta " + pesos(p.falta)] : ["aldia", "Al día"]);
      top.appendChild(el("span", "pill " + pill[0], pill[1]));
      card.appendChild(top);
      if (p.va) {
        card.appendChild(linea("Cuota original", p.cuotaOriginal, p.faltaOriginal));
        card.appendChild(linea(p.cuotaContingente < 0 ? "Descuento por la salida" : "Cuota contingente", p.cuotaContingente, p.faltaContingente));
        var g = extras && extras[p.nombre];
        if (g && g.costoGastos) card.appendChild(el("p", "section-note", "Gastos variables: " + pesos(g.costoGastos)));
      }
      box.appendChild(card);
    });
  }

  function linea(titulo, cuota, falta) {
    var f = el("div");
    f.style.cssText = "display:flex;justify-content:space-between;gap:10px;margin-top:8px;font-size:14px";
    f.appendChild(el("span", null, titulo + " " + pesos(cuota)));
    var est = el("b", null, estado(cuota, falta));
    est.style.color = falta > 0 ? "var(--coral)" : "var(--sea-green)";
    f.appendChild(est);
    return f;
  }

  window.ESCENARIO = { mensaje: mensaje, mensajes: mensajes, resumenTexto: resumenTexto, render: render, cuotas: cuotas, pesos: pesos };
})();
