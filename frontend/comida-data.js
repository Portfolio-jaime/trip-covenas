// Menú y presupuesto de comida. Todos los precios son estimados (COP) para 14 personas:
// no hay precios de plaza verificados en Coveñas. No incluye licor.
(function () {
  "use strict";
  function p(id, nombre, precio) { return { id: id, nombre: nombre, precio: precio }; }
  function c(tipo, base) { return { tipo: tipo, base: base }; }

  window.COMIDA_DATA = {
    personasBase: 14,
    bebidasPorDia: 90000,        // jugos, agua, café y hielo en los días completos
    despensa: 180000,            // aceite, sal, condimentos, aseo de cocina
    cocinera: 800000,            // 6 días, con recargo del 31 y el 1
    segundaCocinera: 500000,

    etiquetas: { desayuno: "Desayuno", almuerzo: "Almuerzo", cena: "Cena", anonuevo: "Cena de Año Nuevo" },

    platos: {
      desayuno: [
        p("huevos", "Huevos con bollo y queso costeño", 100000),
        p("arepahuevo", "Arepa de huevo", 120000),
        p("caldo", "Caldo de costilla o mote", 150000),
        p("frutas", "Frutas, avena y pan", 80000)
      ],
      almuerzo: [
        p("mojarra", "Mojarra frita, arroz de coco y patacón", 310000),
        p("sancocho", "Sancocho de gallina", 210000),
        p("mote", "Mote de queso", 200000),
        p("camaron", "Arroz con camarón", 330000),
        p("pollo", "Pollo guisado con yuca", 220000),
        p("cazuela", "Cazuela de mariscos", 420000),
        p("posta", "Posta negra con arroz de coco", 300000),
        p("sierra", "Sierra en salsa", 280000),
        p("parrillada", "Parrillada", 350000),
        p("pasta", "Pasta boloñesa o con pollo", 180000),
        p("chino", "Arroz chino casero", 230000),
        p("frijoles", "Fríjoles paisas", 220000),
        p("vegetariano", "Almuerzo vegetariano", 180000)
      ],
      cena: [
        p("arepahuevo", "Arepa de huevo y patacón con queso", 160000),
        p("carimanolas", "Carimañolas", 130000),
        p("patacon", "Patacón con carne", 130000),
        p("perros", "Perros o hamburguesas", 180000),
        p("pizza", "Pizza casera", 200000),
        p("sandwich", "Sándwiches o sobras", 100000)
      ],
      anonuevo: [
        p("cerdo", "Cerdo asado, arroz de coco y ensalada", 350000),
        p("pavo", "Pavo o pollo relleno", 400000),
        p("mixta", "Parrillada mixta", 450000)
      ]
    },

    dias: [
      { id: "29", nombre: "Martes 29 · llegada", bebidas: false, comidas: [c("cena", "arepahuevo")] },
      { id: "30", nombre: "Miércoles 30", bebidas: true, comidas: [c("desayuno", "huevos"), c("almuerzo", "mojarra"), c("cena", "carimanolas")] },
      { id: "31", nombre: "Jueves 31", bebidas: true, comidas: [c("desayuno", "huevos"), c("almuerzo", "sancocho"), c("anonuevo", "cerdo")] },
      { id: "1", nombre: "Viernes 1 de enero", bebidas: true, comidas: [c("desayuno", "huevos"), c("almuerzo", "mote"), c("cena", "sandwich")] },
      { id: "2", nombre: "Sábado 2", bebidas: true, comidas: [c("desayuno", "huevos"), c("almuerzo", "camaron"), c("cena", "patacon")] },
      { id: "3", nombre: "Domingo 3", bebidas: true, comidas: [c("desayuno", "huevos"), c("almuerzo", "pollo"), c("cena", "perros")] },
      { id: "4", nombre: "Lunes 4 · salida", bebidas: false, comidas: [c("desayuno", "huevos")] }
    ],

    extras: [
      p("olla", "Paseo de olla", 200000),
      p("postres", "Cocadas y postres", 80000),
      p("ceviche", "Ceviche de camarón", 150000),
      p("picada", "Picada para la playa", 120000)
    ]
  };
})();
