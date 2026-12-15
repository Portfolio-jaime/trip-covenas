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

  function grupoDe(p, e) { return e.grupos.filter(function (x) { return x.nombre === p.grupo; })[0] || null; }

  function mensaje(p, e) {
    var l = ["Hola " + p.nombre + " 👋",
      "Por la salida de " + unir(e.salen) + ", la cabaña pasa de " + pesos(e.tarifaOriginal) + " a " +
      pesos(e.tarifaNoche) + " por persona y noche."];
    var g = grupoDe(p, e);
    if (p.falta <= 0) {
      l.push("Con lo que ya abonó tu grupo estás al día. ¡Gracias!");
      if (g && g.sobra > 0) l.push("Quedan " + pesos(g.sobra) + " a favor del grupo.");
      return l.join("\n");
    }
    l.push("Lo que te faltaba de tu cuota original: " + pesos(p.faltaOriginal));
    if (p.ajuste > 0) l.push("Pago extra por la salida: " + pesos(p.ajuste));
    else if (p.ajuste < 0) l.push("Descuento por la salida: " + pesos(p.ajuste));
    l.push("Total a consignar: " + pesos(p.falta));
    return l.join("\n");
  }

  function mensajes(e) {
    return e.personas.filter(function (p) { return p.va; }).map(function (p) { return { nombre: p.nombre, texto: mensaje(p, e) }; });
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
      card.appendChild(el("p", "section-note", p.noches + " noches · cuota " + pesos(p.debe)));
      var pre = el("pre", null, mensaje(p, e));
      pre.style.cssText = "white-space:pre-wrap;font:inherit;font-size:14px;margin:8px 0;padding:10px;border-radius:10px;background:var(--surface-2)";
      card.appendChild(pre);
      var b = el("button", "share-btn", "Copiar mensaje"); b.type = "button";
      b.addEventListener("click", function () { copiar(mensaje(p, e), b); });
      card.appendChild(b);
      box.appendChild(card);
    });
  }

  window.ESCENARIO = { mensaje: mensaje, mensajes: mensajes, render: render, pesos: pesos };
})();
