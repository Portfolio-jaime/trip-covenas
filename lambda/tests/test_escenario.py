"""Escenario: dos personas del grupo Sandra no viajan; cada quien ve su cuota original y la contingente."""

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
        self.assertEqual(e["tarifaOriginal"], round(7_500_000 / 42))
        self.assertEqual(e["personasQueVan"], 5)
        self.assertEqual(e["salen"], ["Sandra", "Ruben"])

    def test_cada_persona_ve_su_cuota_original_y_la_contingente_por_separado(self):
        p = personas(ESC)
        for n in ("Andrés", "Diana", "Juanjo", "Paty"):
            self.assertEqual(p[n]["cuotaOriginal"], ORIGINAL)
            self.assertEqual(p[n]["cuotaContingente"], 1_500_000 - ORIGINAL)

    def test_juanjo_queda_como_principal_y_recibe_lo_que_abono_sandra(self):
        p = personas(ESC)
        self.assertTrue(p["Juanjo"]["principal"])
        self.assertFalse(p["Sandra"]["va"])
        self.assertEqual(p["Sandra"]["falta"], 0)
        self.assertEqual(p["Juanjo"]["abonoOriginal"], 400_000)
        self.assertEqual(p["Juanjo"]["falta"], 1_100_000)
        self.assertEqual(p["Juanjo"]["falta"], p["Juanjo"]["faltaOriginal"] + p["Juanjo"]["faltaContingente"])

    def test_el_abono_cubre_primero_a_quien_pago_y_luego_a_la_familia(self):
        p = personas(ESC)
        self.assertEqual(p["Andrés"]["abonoOriginal"], 1_000_000)  # pagó él; todo cabe en su cuota
        self.assertEqual(p["Andrés"]["abonoContingente"], 0)
        self.assertEqual(p["Diana"]["abonoOriginal"], 0)

    def test_lo_que_paga_alguien_cubre_su_contingente_antes_que_la_del_principal(self):
        abonos = ABON + [[46002, "Diana", "Andrés", "Abono", 1_500_000]]
        data = handler.build_summary(CABANA, PERS, abonos, [["Fecha", "Quién pagó", "Categoría", "Descripción", "Valor"]],
                                     {"Escenario": ESC})
        p = {x["nombre"]: x for x in data["escenario"]["personas"]}
        self.assertEqual(p["Diana"]["falta"], 0)  # pagó lo suyo completo
        self.assertEqual(p["Diana"]["abonoContingente"], 1_500_000 - ORIGINAL)

    def test_con_la_cabana_pagada_no_queda_deuda_por_redondeo(self):
        def con(abonos):
            data = handler.build_summary(CABANA, PERS, ABON[:1] + abonos, [["Fecha", "Quién pagó", "Categoría", "Descripción", "Valor"]],
                                         {"Escenario": ESC})
            return {x["nombre"]: x for x in data["escenario"]["personas"]}
        justo = [[46000, "Sandra", "Sandra", "Abono", 1_502_000], [46000, "Andrés", "Andrés", "Abono", 4_498_000],
                 [46000, "Paty", "Paty", "Abono", 1_500_000]]
        self.assertEqual(sum(x["falta"] for x in con(justo).values()), 0)
        # si la cabaña aún no está completa, los 2.000 siguen apareciendo
        falta = [[46000, "Sandra", "Sandra", "Abono", 1_500_000], [46000, "Andrés", "Andrés", "Abono", 4_498_000],
                 [46000, "Paty", "Paty", "Abono", 1_500_000]]
        self.assertEqual(sum(x["falta"] for x in con(falta).values()), 2_000)
        # una deuda grande no se perdona aunque otra familia haya pagado de más
        grande = [[46000, "Sandra", "Sandra", "Abono", 2_500_000], [46000, "Andrés", "Andrés", "Abono", 3_500_000],
                  [46000, "Paty", "Paty", "Abono", 1_500_000]]
        self.assertGreater(sum(x["falta"] for x in con(grande).values()), 900_000)

    def test_las_personas_van_en_el_orden_de_la_hoja_y_los_totales_cuadran(self):
        e = resumen(ESC)["escenario"]
        self.assertEqual([x["nombre"] for x in e["personas"]], [r[0] for r in PERS[1:]])
        self.assertEqual(e["faltaTotal"], e["faltaOriginalTotal"] + e["faltaContingenteTotal"])
        self.assertAlmostEqual(e["faltaTotal"], 7_500_000 - 1_400_000, delta=5)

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


def personas(esc):
    return {x["nombre"]: x for x in resumen(esc)["escenario"]["personas"]}


ORIGINAL = round(7_500_000 / 42 * 6)


if __name__ == "__main__":
    unittest.main()
