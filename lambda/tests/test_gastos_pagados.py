"""Un gasto pagado por alguien le cuenta a favor en su saldo (y en el de su grupo)."""

import unittest

import handler
from test_cuotas import ABONOS, CABANA, PERSONAS, por_nombre

ENCABEZADO = ["Fecha", "Quién pagó", "Categoría", "Descripción", "Valor"]


def resumen(*gastos):
    return handler.build_summary(CABANA, PERSONAS, ABONOS, [ENCABEZADO, *gastos])


class GastosPagadosTest(unittest.TestCase):
    def test_quien_pago_recibe_el_credito(self):
        p = por_nombre(resumen([46010, "Ana", "Comida/Mercado/Bebidas", "Mercado", 300_000]))
        self.assertEqual(p["Ana"]["pagoGastos"], 300_000)
        # abonó 1.500.000 + puso 300.000; debe 1.200.000 de cabaña + 100.000 de su parte del gasto
        self.assertEqual(p["Ana"]["saldo"], 500_000)
        self.assertEqual(p["Carla"]["pagoGastos"], 0)
        self.assertEqual(p["Carla"]["saldo"], 1_200_000 - 1_300_000)

    def test_el_nombre_se_compara_sin_mayusculas_ni_tildes(self):
        p = por_nombre(resumen([46010, " ana ", "Otros", "Hielo", 90_000]))
        self.assertEqual(p["Ana"]["pagoGastos"], 90_000)

    def test_varios_gastos_se_suman_y_la_cabana_no_cambia(self):
        antes = por_nombre(resumen())
        p = por_nombre(resumen([46010, "Beto", "Otros", "Hielo", 90_000], [46011, "Beto", "Transporte", "Gasolina", 60_000]))
        self.assertEqual(p["Beto"]["pagoGastos"], 150_000)
        self.assertEqual(p["Beto"]["faltaCabana"], antes["Beto"]["faltaCabana"])

    def test_el_grupo_y_los_totales_reconocen_lo_pagado(self):
        data = resumen([46010, "Ana", "Comida/Mercado/Bebidas", "Mercado", 300_000])
        grupos = {g["nombre"]: g for g in data["grupos"]}
        self.assertEqual(grupos["Ana"]["pagoGastos"], 300_000)
        self.assertEqual(grupos["Carla"]["pagoGastos"], 0)
        self.assertEqual(data["totales"]["pendienteRecaudar"], 3_600_000 + 300_000 - 2_700_000 - 300_000)

    def test_pagador_desconocido_no_da_credito_y_avisa(self):
        data = resumen([46010, "Pedro", "Otros", "Taxi", 50_000])
        self.assertTrue(all(p["pagoGastos"] == 0 for p in data["personas"]))
        self.assertEqual(data["totales"]["pendienteRecaudar"], 3_600_000 + 50_000 - 2_700_000)
        self.assertIn("pagador-desconocido", [a["tipo"] for a in data["avisos"]])

    def test_sin_gastos_todo_sigue_igual(self):
        data = resumen()
        self.assertTrue(all(p["pagoGastos"] == 0 for p in data["personas"]))
        self.assertNotIn("pagador-desconocido", [a["tipo"] for a in data["avisos"]])


if __name__ == "__main__":
    unittest.main()
