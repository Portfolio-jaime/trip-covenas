// Pestaña "Contingencia": reparto de la cabaña si cambian las noches de algunas personas,
// con un mensaje listo para copiar y enviar a cada una. Los números los calcula la API
// a partir de la pestaña "Escenario" de la hoja; aquí solo se redactan y se muestran.
(function () {
  function pesos(n) { return "$" + Math.round(n).toLocaleString("es-CO"); }

  function mensaje(p, e) {
    var g = e.grupos.filter(function (x) { return x.nombre === p.grupo; })[0] || null;
    var l = ["Hola " + p.nombre + " 👋",
      "Cambió el número de personas que viajan, así que la cabaña se reparte distinto: " +
      pesos(e.tarifaNoche) + " por persona y noche (" + e.personasQueVan + " personas).",
      "Tus " + p.noches + (p.noches === 1 ? " noche suman " : " noches suman ") + pesos(p.debe) + "."];
    if (g && g.pagado) l.push("Tu grupo ya abonó " + pesos(g.pagado) + ".");
    var enGrupo = e.personas.filter(function (x) { return x.grupo === p.grupo && x.va; }).length;
    if (p.falta > 0) {
      l.push("Te falta consignar: " + pesos(p.falta) + ".");
      if (g && enGrupo > 1 && g.falta > 0) l.push("Entre todo tu grupo faltan " + pesos(g.falta) + ".");
    }
    else l.push("Con lo abonado estás al día. ¡Gracias!");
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
    res.appendChild(el("div", "b-name", "Si cambian las personas que viajan"));
    res.appendChild(el("p", "section-note", e.personasQueVan + " personas · " + e.nochesTotales + " noches en total · " + pesos(e.tarifaNoche) + " por persona y noche"));
    res.appendChild(el("p", "section-note", "Falta por consignar de la cabaña: " + pesos(e.faltaTotal) + ". Lo ya abonado se mantiene."));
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

    e.personas.forEach(function (p) {
      var card = el("div", "b-card"); card.style.marginTop = "12px";
      var top = el("div", "b-name", p.nombre + " · " + p.grupo);
      card.appendChild(top);
      if (!p.va) {
        card.appendChild(el("p", "section-note", "No viaja (antes " + p.nochesAntes + " noches). No tiene nada que consignar."));
      } else {
        var cambio = p.nochesAntes !== p.noches ? " (antes " + p.nochesAntes + ")" : "";
        card.appendChild(el("p", "section-note", p.noches + " noches" + cambio + " · cuota " + pesos(p.debe) + " · falta " + pesos(p.falta)));
        var pre = el("pre", null, mensaje(p, e));
        pre.style.cssText = "white-space:pre-wrap;font:inherit;font-size:14px;margin:8px 0;padding:10px;border-radius:10px;background:var(--surface-2)";
        card.appendChild(pre);
        var b = el("button", "share-btn", "Copiar mensaje"); b.type = "button";
        b.addEventListener("click", function () { copiar(mensaje(p, e), b); });
        card.appendChild(b);
      }
      box.appendChild(card);
    });

    var g = e.grupos.filter(function (x) { return x.sobra > 0; });
    g.forEach(function (x) {
      box.appendChild(el("p", "section-note", "Saldo a favor de " + x.nombre + ": " + pesos(x.sobra) + " (abonaron más de lo que les toca)."));
    });
  }

  window.ESCENARIO = { mensaje: mensaje, mensajes: mensajes, render: render, pesos: pesos };
})();
