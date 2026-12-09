// Formulario para registrar un gasto. Lo envía al script publicado en la hoja
// (docs/sheet/registrar-gasto.gs). Sin DASHBOARD_GASTOS_URL en config.js, no aparece.
(function () {
  "use strict";

  var URL_GASTOS = window.DASHBOARD_GASTOS_URL;
  var CATEGORIAS = ["Comida/Mercado/Bebidas", "Transporte", "Actividades/Paseos", "Otros"];

  function $(id) { return document.getElementById(id); }
  function nuevoId() { return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10); }
  function opciones(lista) {
    return '<option value="">— elegir —</option>' + lista.map(function (x) {
      var v = String(x).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
      return '<option value="' + v + '">' + v + "</option>";
    }).join("");
  }

  function iniciar(personas) {
    var form = $("gasto-form");
    if (!form || !URL_GASTOS || !personas.length) return;
    $("gasto-bloque").hidden = false;
    $("g-quien").innerHTML = opciones(personas);
    $("g-categoria").innerHTML = opciones(CATEGORIAS);
    var hoy = new Date();
    $("g-fecha").value = new Date(hoy.getTime() - hoy.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

    // El mismo id mientras no cambie nada: reintentar no duplica el gasto.
    var id = nuevoId();
    form.addEventListener("input", function () { id = nuevoId(); });

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var boton = $("g-enviar"), estado = $("g-estado");
      var datos = {
        id: id, clave: $("g-clave").value, fecha: $("g-fecha").value, quien: $("g-quien").value,
        categoria: $("g-categoria").value, descripcion: $("g-descripcion").value,
        valor: Number($("g-valor").value.replace(/[.\s$]/g, "")), nota: $("g-nota").value
      };
      boton.disabled = true;
      estado.textContent = "Enviando…";
      var corte = new AbortController(), reloj = setTimeout(function () { corte.abort(); }, 30000);
      // Sin cabeceras propias: así el navegador no hace la consulta previa que Apps Script no responde.
      fetch(URL_GASTOS, { method: "POST", body: JSON.stringify(datos), signal: corte.signal })
        .then(function (r) { return r.json(); })
        .then(function (r) {
          if (!r.ok) { estado.textContent = "❌ " + r.error; return; }
          estado.textContent = "✓ Guardado en la hoja. ";
          var ver = document.createElement("button");
          ver.type = "button"; ver.className = "share-btn"; ver.textContent = "Actualizar cuentas";
          ver.onclick = function () { location.hash = "gastos"; location.reload(); };
          estado.appendChild(ver);
          $("g-descripcion").value = ""; $("g-valor").value = ""; $("g-nota").value = "";
          id = nuevoId();
        })
        .catch(function () {
          estado.textContent = "⚠️ No hubo respuesta: puede que no se haya guardado. Revisa la lista y, si no está, vuelve a enviar sin cambiar nada.";
        })
        .then(function () { clearTimeout(reloj); boton.disabled = false; });
    });
  }

  window.GASTOS = { iniciar: iniciar };
})();
