"""Tests for the data-quality warnings (`avisos`) in handler.build_summary.

    python3 -m unittest discover -s lambda/tests -v
"""

import os
import sys
import unittest
from datetime import date

sys.path.insert(0, os.path.dirname(__file__))
import test_cuotas as base  # noqa: E402  (stubs network modules and imports handler)

handler = base.handler

HOY = date(2026, 11, 30)
SERIAL_HOY = (HOY - date(1899, 12, 30)).days


def summary(personas=None, abonos=None, gastos=None, extra=None):
    return handler.build_summary(
        base.CABANA,
        personas or base.PERSONAS,
        abonos or base.ABONOS,
        gastos or base.GASTOS,
        extra_sheets=extra,
        today=HOY,
    )


def tipos(data):
    return [a["tipo"] for a in data["avisos"]]


class AvisosTest(unittest.TestCase):
    def test_clean_data_has_no_warnings(self):
        self.assertEqual(summary()["avisos"], [])

    def test_abono_dated_in_the_future_is_flagged(self):
        abonos = base.ABONOS[:2] + [[SERIAL_HOY + 350, "Carla", "Carla", "Abono", 100_000]] + base.ABONOS[3:]
        data = summary(abonos=abonos)
        self.assertEqual(tipos(data), ["fecha-futura"])
        self.assertIn("Carla", data["avisos"][0]["texto"])
        self.assertIn("15/11/2027", data["avisos"][0]["texto"])

    def test_today_is_not_the_future(self):
        abonos = base.ABONOS[:2] + [[SERIAL_HOY, "Carla", "Carla", "Abono", 100_000]] + base.ABONOS[3:]
        self.assertEqual(summary(abonos=abonos)["avisos"], [])

    def test_gasto_dated_in_the_future_is_flagged(self):
        gastos = base.GASTOS + [[SERIAL_HOY + 400, "Ana", "Comida", "Mercado", 50_000]]
        self.assertEqual(tipos(summary(gastos=gastos)), ["fecha-futura"])

    def test_abono_whose_name_is_not_in_personas(self):
        abonos = base.ABONOS[:2] + [[46002, "Carlita", "Carla", "Abono", 100_000]] + base.ABONOS[3:]
        data = summary(abonos=abonos)
        self.assertEqual(tipos(data), ["nombre-desconocido"])
        self.assertIn("Carlita", data["avisos"][0]["texto"])

    def test_name_match_ignores_case_and_accents(self):
        abonos = base.ABONOS[:2] + [[46002, "CÁRLA", "Carla", "Abono", 100_000]] + base.ABONOS[3:]
        self.assertEqual(summary(abonos=abonos)["avisos"], [])

    def test_abono_without_date(self):
        abonos = base.ABONOS[:2] + [["", "Carla", "Carla", "Abono", 100_000]] + base.ABONOS[3:]
        self.assertEqual(tipos(summary(abonos=abonos)), ["sin-fecha"])

    def test_person_with_zero_nights(self):
        personas = base.PERSONAS[:3] + [["Carla", "Grupo Carla", 0, "Sí", ""]] + base.PERSONAS[4:]
        self.assertEqual(tipos(summary(personas=personas)), ["sin-noches"])

    def test_cuotas_control_not_zero(self):
        tab = base.CUOTAS_TAB[:3] + [["Control · abonos sin persona asignada (debe ser 0)", 250_000]] + base.CUOTAS_TAB[3:]
        data = summary(extra={"Cuotas": tab})
        self.assertEqual(tipos(data), ["control-cuotas"])
        self.assertIn("250.000", data["avisos"][0]["texto"])

    def test_cuotas_control_at_zero_is_fine(self):
        tab = base.CUOTAS_TAB[:3] + [["Control · cuotas menos costo de la cabaña (debe ser 0)", 0]] + base.CUOTAS_TAB[3:]
        self.assertEqual(summary(extra={"Cuotas": tab})["avisos"], [])


if __name__ == "__main__":
    unittest.main()
