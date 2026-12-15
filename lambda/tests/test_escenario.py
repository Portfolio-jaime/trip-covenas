"""Escenario: dos personas del grupo Sandra no viajan; la cabaña se reparte entre 75 noches."""

import unittest

from test_cuotas import handler  # reutiliza los stubs de requests/google

CABANA = [["Fecha de entrada", 46385], ["Fecha de salida", 46391], ["Costo total cabaña", 7_500_000]]
PERS = [["Nombre", "Grupo familiar", "Noches en cabaña", "Participa gastos variables (Sí/No)", "Nota"]]
for nombre, grupo, noches in [
    ("Andrés", "Andrés", 6), ("Diana", "Andrés", 6), ("Thomas", "Andrés", 6),
    ("Sandra", "Sandra", 6), ("Juanjo", "Sandra", 6), ("Ruben", "Sandra", 6),
    ("Paty", "Paty", 6),
]:
    PERS.append([nombre, grupo, noches, "Sí", ""])
ABON = [["Fecha", "Nombre", "Grupo familiar", "Concepto", "Valor"], [46000, "Sandra", "Sandra", "Abono", 400_000],
        [46001, "Andrés", "Andrés", "Abono", 1_000_000]]
ESC = [["Persona", "Noches"], ["Sandra", 0], ["Ruben", 0]]


def resumen(esc=None):
    extra = {"Escenario": esc} if esc is not None else {}
    return handler.build_summary(CABANA, PERS, ABON, [["Fecha", "Quién pagó", "Categoría", "Descripción", "Valor"]], extra)


class EscenarioTest(unittest.TestCase):
    def test_sin_pestana_no_hay_escenario(self):
        self.assertIsNone(resumen()["escenario"])
        self.assertIsNone(resumen([["Persona", "Noches"]])["escenario"])

    def test_la_tarifa_sube_al_salir_dos_personas(self):
        e = resumen(ESC)["escenario"]
        self.assertEqual(e["nochesTotales"], 30)  # 5 personas x 6 noches
        self.assertEqual(e["tarifaNoche"], 250_000)
        self.assertEqual(e["personasQueVan"], 5)

    def test_el_grupo_sandra_paga_solo_a_juanjo(self):
        e = resumen(ESC)["escenario"]
        p = {x["nombre"]: x for x in e["personas"]}
        self.assertFalse(p["Sandra"]["va"])
        self.assertEqual(p["Sandra"]["falta"], 0)
        self.assertTrue(p["Juanjo"]["va"])
        self.assertEqual(p["Juanjo"]["debe"], 1_500_000)
        self.assertEqual(p["Juanjo"]["falta"], 1_100_000)  # 1.500.000 - 400.000 abonados por el grupo

    def test_lo_que_falta_se_reparte_por_noches_dentro_del_grupo(self):
        e = resumen(ESC)["escenario"]
        p = {x["nombre"]: x for x in e["personas"]}
        # Andrés: 3 x 6 noches x 250.000 = 4.500.000, abonó 1.000.000 -> 3.500.000 entre 3
        self.assertAlmostEqual(sum(p[n]["falta"] for n in ("Andrés", "Diana", "Thomas")), 3_500_000, delta=2)  # redondeo por persona
        self.assertAlmostEqual(p["Diana"]["falta"], 3_500_000 / 3, delta=1)

    def test_separa_lo_que_falta_de_la_cuota_original_y_el_ajuste_por_la_salida(self):
        e = resumen(ESC)["escenario"]
        g = {x["nombre"]: x for x in e["grupos"]}
        self.assertEqual(g["Andrés"]["falta"], g["Andrés"]["faltaOriginal"] + g["Andrés"]["ajuste"])
        self.assertGreater(g["Andrés"]["ajuste"], 0)  # los que viajan pagan más
        self.assertEqual(e["salen"], ["Sandra", "Ruben"])
        self.assertEqual(g["Sandra"]["viajan"], ["Juanjo"])
        self.assertEqual(e["tarifaOriginal"], round(7_500_000 / 42))

    def test_por_persona_separa_lo_original_y_el_ajuste(self):
        e = resumen(ESC)["escenario"]
        p = {x["nombre"]: x for x in e["personas"]}
        for x in e["personas"]:
            self.assertEqual(x["falta"], x["faltaOriginal"] + x["ajuste"])
        # Juanjo: su parte original era 1/3 de lo que le faltaba al grupo; ahora paga lo que resta al grupo
        self.assertEqual(p["Juanjo"]["falta"], 1_100_000)
        # Juanjo es el único que viaja de su casa: ve todo lo que le faltaba a la casa (3 x 6 noches)
        g = {x["nombre"]: x for x in e["grupos"]}
        self.assertEqual(p["Juanjo"]["faltaOriginal"], g["Sandra"]["faltaOriginal"])
        self.assertEqual(p["Juanjo"]["ajuste"], p["Juanjo"]["falta"] - g["Sandra"]["faltaOriginal"])
        self.assertEqual(p["Sandra"]["faltaOriginal"], 0)
        self.assertGreater(p["Diana"]["ajuste"], 0)

    def test_acepta_el_nombre_de_pila_si_es_unico_y_avisa_si_no_coincide(self):
        pers = [PERS[0], *[list(r) for r in PERS[1:]]]
        pers[4][0] = "Sandra Arbelaez"  # como figura en la hoja real
        data = handler.build_summary(CABANA, pers, ABON, [["Fecha", "Quién pagó", "Categoría", "Descripción", "Valor"]],
                                     {"Escenario": [["Persona", "Noches"], ["Sandra", 0], ["Ruben", 0], ["Nadie", 0]]})
        e = data["escenario"]
        self.assertEqual(e["salen"], ["Sandra Arbelaez", "Ruben"])
        self.assertEqual(e["sinCoincidencia"], ["nadie"])

    def test_la_pestana_cruda_no_se_muestra_como_extra(self):
        self.assertNotIn("Escenario", resumen(ESC)["extra"])

    def test_un_grupo_que_pago_de_mas_queda_con_saldo_a_favor(self):
        esc = [["Persona", "Noches"], ["Sandra", 0], ["Ruben", 0], ["Juanjo", 0]]
        g = {x["nombre"]: x for x in resumen(esc)["escenario"]["grupos"]}
        self.assertEqual(g["Sandra"]["falta"], 0)
        self.assertEqual(g["Sandra"]["sobra"], 400_000)


if __name__ == "__main__":
    unittest.main()
