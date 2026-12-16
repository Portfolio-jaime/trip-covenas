// Guarda las páginas "Día de viaje", "Comida" y las de Tesla y sus datos para usarla sin señal en carretera.
// Solo maneja estos archivos; el resto del sitio (cuentas, API) va siempre a la red.
var CACHE = "dia-de-viaje-v8";
var ARCHIVOS = ["viaje.html", "viaje.css", "viaje.js", "viaje-data.js", "copiloto.js", "tesla-config.js", "tesla-estaciones.js", "mi-tesla.html", "mi-tesla.css", "mis-viajes.html", "mis-viajes.js", "tesla-viajes.js", "tesla-data.js", "site.css", "tesla.html", "tesla.css", "tesla.js", "tesla-kit.js", "config.js", "favicon.svg", "comida.html", "comida-data.js", "comida.js"];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(ARCHIVOS); }));
  self.skipWaiting();
});

self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

// Red primero (para tener lo último). Si no hay señal, o la red tarda más de 4 s
// (señal débil en carretera), lo guardado.
self.addEventListener("fetch", function (e) {
  var url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  var nombre = url.pathname.split("/").pop() || "index.html";
  if (ARCHIVOS.indexOf(nombre) === -1) return;

  var red = fetch(e.request).then(function (resp) {
    if (resp.ok) {
      var copia = resp.clone();
      caches.open(CACHE).then(function (c) { c.put(nombre, copia); });
    }
    return resp;
  });
  var guardado = caches.match(nombre);
  var espera = new Promise(function (resolve) { setTimeout(resolve, 4000); }).then(function () { return guardado; });

  e.respondWith(
    Promise.race([red, espera]).then(function (resp) {
      return resp || red;  // sin copia guardada todavía: esperar a la red
    }).catch(function () {
      return guardado.then(function (resp) { return resp || Response.error(); });
    })
  );
});
