// Pestaña "Contingencia": reparto de la cabaña si cambian las noches de algunas personas.
// Por cada familia muestra lo que le faltaba de la cuota original, el pago extra (o el
// descuento) por la salida y el total a consignar, con un mensaje listo para copiar.
// Los números los calcula la API a partir de la pestaña "Escenario" de la hoja.
(function () {
  function pesos(n) { return (n < 0 ? "-" : "") + "$" + Math.abs(Math.round(n)).toLocaleString("es-CO"); }

  function unir(nombres) {
    if (nombres.length <= 1) return nombres.join("");
    return nombres.slice(0, -1).join(", ") + " y " + nombres[nombres.length - 1];
  }

  function mensaje(g, e) {
    var l = ["Hola " + unir(g.viajan) + " 👋",
      "Por la salida de " + unir(e.salen) + ", la cabaña pasa de " + pesos(e.tarifaOriginal) + " a " +
      pesos(e.tarifaNoche) + " por persona y noche."];
    if (g.falta <= 0) {
      l.push("Con lo que ya abonaron están al día. ¡Gracias!");
      if (g.sobra > 0) l.push("Quedan " + pesos(g.sobra) + " a favor.");
      return l.join("\n");
    }
    l.push("Lo que faltaba de la cuota original: " + pesos(g.faltaOriginal));
    if (g.ajuste > 0) l.push("Pago extra por la salida: " + pesos(g.ajuste));
    else if (g.ajuste < 0) l.push("Descuento por la salida: " + pesos(g.ajuste));
    l.push("Total a consignar: " + pesos(g.falta));
    if (g.viajan.length > 1) l.push("(Dividido en partes iguales: " + pesos(g.falta / g.viajan.length) + " c/u)");
    return l.join("\n");
  }

  function conMensaje(e) { return e.grupos.filter(function (g) { return g.viajan.length > 0; }); }

  function mensajes(e) {
    return conMensaje(e).map(function (g) { return { nombre: g.nombre, texto: mensaje(g, e) }; });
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
    res.appendChild(el("p", "section-note", "Falta de la cabaña: " + pesos(e.faltaOriginalTotal) + " con la cuota original, " +
      pesos(e.faltaTotal) + " con el cambio. Lo ya abonado se mantiene."));
    box.appendChild(res);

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

    e.grupos.forEach(function (g) {
      var card = el("div", "b-card"); card.style.marginTop = "12px";
      card.appendChild(el("div", "b-name", g.nombre));
      if (!g.viajan.length) {
        card.appendChild(el("p", "section-note", "Nadie de este grupo viaja. No tiene mensaje."));
        box.appendChild(card);
        return;
      }
      card.appendChild(el("p", "section-note", "Viajan: " + unir(g.viajan) + " · ya abonaron " + pesos(g.pagado)));
      var pre = el("pre", null, mensaje(g, e));
      pre.style.cssText = "white-space:pre-wrap;font:inherit;font-size:14px;margin:8px 0;padding:10px;border-radius:10px;background:var(--surface-2)";
      card.appendChild(pre);
      var b = el("button", "share-btn", "Copiar mensaje"); b.type = "button";
      b.addEventListener("click", function () { copiar(mensaje(g, e), b); });
      card.appendChild(b);
      box.appendChild(card);
    });
  }

  window.ESCENARIO = { mensaje: mensaje, mensajes: mensajes, render: render, pesos: pesos };
})();
