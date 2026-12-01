#!/usr/bin/env python3
"""Genera frontend/viaje-data.js: la ruta Medellín → Coveñas y las paradas a lo largo de ella.

Fuentes (datos abiertos, se consultan una vez y quedan guardados en el repo para que
la página funcione sin señal):
  - Trazado: OSRM (router.project-osrm.org), por los pueblos de la ruta del viaje.
  - Paradas: OpenStreetMap vía Overpass (gasolineras, cargadores, peajes, restaurantes).

OpenStreetMap no está completo ni siempre al día en carreteras rurales: la página
lo dice y los cargadores confirmados por conductores salen de tesla-data.js.

Uso (desde la raíz del repo):  python3 scripts/construir-datos-viaje.py
Solo usa la librería estándar.
"""

from __future__ import annotations

import json
import math
import sys
import urllib.parse
import urllib.request
from datetime import date

UA = "trip-route-builder/1.0"
OUT = "frontend/viaje-data.js"

# Pueblos por donde pasa la ruta (la misma del simulador Tesla: Barbosa, Remedios,
# Segovia, Zaragoza, Caucasia, La Apartada, Planeta Rica, Montería).
PUNTOS = [
    ("Medellín", 6.2442, -75.5812),
    ("Popalito (Barbosa)", 6.4460, -75.3170),
    ("Remedios", 7.0280, -74.6930),
    ("Caucasia", 7.9860, -75.1930),
    ("La Apartada (Fátima)", 8.0500, -75.3360),
    ("Montería", 8.7480, -75.8810),
    ("Coveñas", 9.4030, -75.6800),
]

RADIO_M = {"gasolina": 400, "carga": 600, "peaje": 300, "comida": 250}

# Cargadores confirmados por conductores (ver tesla-data.js) que no están en OpenStreetMap.
# Coordenadas por Nominatim; `ref` enlaza con el id del cargador en tesla-data.js.
CARGADORES_EXTRA = [
    {"nombre": "MubOn / Voltia Plaza La Castellana (Montería)", "lat": 8.77296, "lon": -75.86609, "ref": "castellana"},
]
# Ids de tesla-data.js para los cargadores que sí vienen de OSM (por nombre).
REF_POR_NOMBRE = {"popalito": "popalito", "fátima": "fatima", "fatima": "fatima"}


def http_json(url: str, data: bytes | None = None) -> dict:
    req = urllib.request.Request(url, data=data, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=180) as r:
        return json.load(r)


def haversine_m(a: tuple[float, float], b: tuple[float, float]) -> float:
    r = 6371000.0
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


def ruta() -> tuple[list[tuple[float, float, float]], list[float]]:
    coords = ";".join(f"{lon},{lat}" for _, lat, lon in PUNTOS)
    d = http_json(f"https://router.project-osrm.org/route/v1/driving/{coords}?overview=full&geometries=geojson")
    r = d["routes"][0]
    pts = [(lat, lon) for lon, lat in r["geometry"]["coordinates"]]
    # Remuestreo: un punto cada ~500 m con su km acumulado.
    out, km, ultimo = [(pts[0][0], pts[0][1], 0.0)], 0.0, pts[0]
    acum = 0.0
    for p in pts[1:]:
        seg = haversine_m(ultimo, p)
        km += seg / 1000
        acum += seg
        ultimo = p
        if acum >= 500:
            out.append((p[0], p[1], round(km, 2)))
            acum = 0.0
    out.append((pts[-1][0], pts[-1][1], round(km, 2)))
    # km de cada pueblo = suma de los tramos de OSRM.
    kms, s = [0.0], 0.0
    for leg in r["legs"]:
        s += leg["distance"] / 1000
        kms.append(round(s, 1))
    return out, kms


def km_en_ruta(lat: float, lon: float, ruta_pts) -> tuple[float, float]:
    """km del punto de la ruta más cercano y la distancia (m) hasta él."""
    best = min(ruta_pts, key=lambda p: (p[0] - lat) ** 2 + ((p[1] - lon) * math.cos(math.radians(lat))) ** 2)
    return best[2], haversine_m((lat, lon), (best[0], best[1]))


def paradas(ruta_pts) -> list[dict]:
    # Polilínea para el filtro `around` de Overpass (un punto cada ~2 km basta con radios de cientos de metros).
    poly = ",".join(f"{p[0]:.5f},{p[1]:.5f}" for p in ruta_pts[::4])
    q = f"""
[out:json][timeout:170];
(
  nwr(around:{RADIO_M['gasolina']},{poly})["amenity"="fuel"];
  nwr(around:{RADIO_M['carga']},{poly})["amenity"="charging_station"];
  node(around:{RADIO_M['peaje']},{poly})["barrier"="toll_booth"];
  nwr(around:{RADIO_M['comida']},{poly})["amenity"~"^(restaurant|fast_food)$"];
);
out center tags;
"""
    d = http_json("https://overpass-api.de/api/interpreter", urllib.parse.urlencode({"data": q}).encode())
    out = []
    for e in d["elements"]:
        lat = e.get("lat") or e.get("center", {}).get("lat")
        lon = e.get("lon") or e.get("center", {}).get("lon")
        if lat is None:
            continue
        t = e.get("tags", {})
        tipo = ("carga" if t.get("amenity") == "charging_station" else
                "gasolina" if t.get("amenity") == "fuel" else
                "peaje" if t.get("barrier") == "toll_booth" else "comida")
        km, desvio = km_en_ruta(lat, lon, ruta_pts)
        nombre = t.get("name") or t.get("brand") or t.get("operator") or ""
        if tipo == "comida" and not nombre:
            continue  # restaurantes sin nombre no sirven para decidir dónde parar
        out.append({
            "tipo": tipo,
            "nombre": nombre or {"gasolina": "Estación de servicio", "carga": "Cargador", "peaje": "Peaje"}[tipo],
            "marca": t.get("brand", ""),
            "km": round(km, 1),
            "desvioM": int(desvio),
            "lat": round(lat, 5),
            "lon": round(lon, 5),
            "horario": t.get("opening_hours", ""),
            "osm": f"{e['type']}/{e['id']}",
        })
    for c in CARGADORES_EXTRA:
        km, desvio = km_en_ruta(c["lat"], c["lon"], ruta_pts)
        out.append({"tipo": "carga", "nombre": c["nombre"], "marca": "MubOn", "km": round(km, 1),
                    "desvioM": int(desvio), "lat": c["lat"], "lon": c["lon"], "horario": "", "osm": ""})
    for p in out:
        if p["tipo"] == "carga":
            ref = next((v for k, v in REF_POR_NOMBRE.items() if k in p["nombre"].lower()), "")
            ref = ref or next((c["ref"] for c in CARGADORES_EXTRA if c["nombre"] == p["nombre"]), "")
            if ref:
                p["ref"] = ref
    # Un mismo peaje o estación suele estar mapeado dos veces (una por sentido): se deja uno.
    vistos, unicos = set(), []
    for p in sorted(out, key=lambda p: (p["km"], p["tipo"])):
        clave = (p["tipo"], p["nombre"].lower(), round(p["km"]))
        if clave in vistos:
            continue
        vistos.add(clave)
        unicos.append(p)
    return unicos


def main() -> int:
    print("Ruta (OSRM)…", file=sys.stderr)
    ruta_pts, kms = ruta()
    print(f"  {ruta_pts[-1][2]:.0f} km, {len(ruta_pts)} puntos", file=sys.stderr)
    print("Paradas (Overpass)…", file=sys.stderr)
    pois = paradas(ruta_pts)
    conteo = {}
    for p in pois:
        conteo[p["tipo"]] = conteo.get(p["tipo"], 0) + 1
    print(f"  {conteo}", file=sys.stderr)

    data = {
        "generado": date.today().isoformat(),
        "fuente": "Trazado: OSRM. Paradas: © colaboradores de OpenStreetMap (ODbL). Pueden faltar o estar desactualizadas.",
        "kmTotal": round(ruta_pts[-1][2], 1),
        "pueblos": [{"nombre": n, "km": k, "lat": la, "lon": lo} for (n, la, lo), k in zip(PUNTOS, kms)],
        "ruta": [[round(a, 5), round(b, 5), k] for a, b, k in ruta_pts],
        "paradas": pois,
    }
    with open(OUT, "w", encoding="utf-8") as f:
        f.write("// Generado por scripts/construir-datos-viaje.py — no editar a mano.\n")
        f.write("window.VIAJE_DATA = ")
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
        f.write(";\n")
    print(f"Escrito {OUT}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
