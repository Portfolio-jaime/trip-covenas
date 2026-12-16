"""
Covenas trip dashboard - summary Lambda.

GET /api/summary handler for the family trip budget dashboard.

Reads the live "Gastos_Covenas" Google Sheet (read-only, via a Google
Service Account) directly through the Sheets API v4 REST endpoint, applies
the same cost-splitting business logic as the `Balance` tab of the
workbook, and returns a single JSON payload for the static frontend.

Design notes
------------
- Uses `google-auth` + `requests` only (no `google-api-python-client`) to
  keep the deployment package small enough to zip without a Lambda layer.
  `google-auth` gives us JWT/service-account signing and token refresh;
  `requests` is the HTTP transport for both the OAuth token exchange (via
  `google.auth.transport.requests.Request`) and the Sheets API calls
  themselves.
- The service account JSON key is never embedded here. It is fetched at
  runtime from AWS SSM Parameter Store (SecureString) and cached in memory
  for the lifetime of the warm Lambda execution environment.
- Values are requested with `valueRenderOption=UNFORMATTED_VALUE` and
  `dateTimeRenderOption=SERIAL_NUMBER` so dates/numbers come back as raw
  numbers (Sheets/Excel serial dates) instead of locale-formatted strings
  that would be fragile to parse.
- All "which column is what" lookups are header-driven (normalized,
  accent-stripped, case-insensitive), not hardcoded column letters, so a
  reordered column in the sheet doesn't silently break parsing.
"""

from __future__ import annotations

import json
import logging
import os
import re
import unicodedata
from datetime import date, datetime, timedelta, timezone
from typing import Any

import requests
from google.auth.transport.requests import Request as GoogleAuthRequest
from google.oauth2 import service_account

logger = logging.getLogger()
logger.setLevel(logging.INFO)

SHEETS_SCOPES = ["https://www.googleapis.com/auth/spreadsheets.readonly"]
SHEETS_API_BASE = "https://sheets.googleapis.com/v4/spreadsheets"

# Sheet tab + range names we read in a single batchGet call. Ranges are
# generously sized (well past the current data) so the sheet can grow
# without needing a code change.
RANGE_CABANA = "Cabaña!A1:C20"
RANGE_PERSONAS = "Personas!A1:F60"
RANGE_ABONOS = "Abonos!A1:F500"
RANGE_GASTOS = "Gastos!A1:F1000"
# Every other tab (Estimado, Tesla, Carros, and whatever gets added later)
# is free-form (sections of label/value pairs mixed with the odd table),
# not a clean header+rows table like the four above - they're discovered
# dynamically and read raw, rendered generically by the frontend rather
# than modeled here. See `_list_extra_sheet_titles` and `_trim_grid`.

# Header names as they appear in the workbook, normalized (lowercase,
# accents stripped). Used to locate columns by name instead of by letter.
# Each is a tuple of accepted synonyms, not just the exact current header -
# a family member renaming "Valor" to "Monto" (a plausible rename, unlike
# some random new name) keeps working instead of silently going blank.
# This is a mitigation, not a guarantee: a rename to something not listed
# here still isn't found - there's no way to auto-detect an arbitrary
# rename without risking guessing the wrong column.
COL_NOMBRE = ("nombre", "persona", "quien")
COL_GRUPO = ("grupo familiar", "grupo")
COL_NOCHES = ("noches en cabana", "noches")
COL_NOTA = ("nota", "notas")
COL_FECHA = ("fecha", "dia")  # "día" normalizes to "dia" already, no separate entry needed
COL_CONCEPTO = ("concepto", "detalle")
COL_VALOR = ("valor", "monto", "cantidad", "precio")
COL_QUIEN_PAGO = ("quien pago", "pagador")
COL_CATEGORIA = ("categoria", "tipo")
COL_DESCRIPCION = ("descripcion", "detalle")
COL_PARTICIPA = ("participa gastos variables (si/no)", "participa gastos variables", "participa")

# Generic keywords used to flag a group as "pending/unconfirmed". Matched,
# accent- and case-insensitively, against the group's raw label (from the
# `Grupo familiar` column) and every member's `Nota` cell. Deliberately NOT
# name-based (no "Julián" literal anywhere in this file) - whichever group
# ends up carrying one of these markers in the live sheet gets flagged.
PENDING_KEYWORDS = (
    "sin confirmar",
    "por confirmar",
    "no confirmado",
    "unconfirmed",
    "pendiente confirmar",
    "ajustar",
    "extra",
)

# Google Sheets/Excel serial-date epoch (day 0 = 1899-12-30).
_SERIAL_EPOCH = datetime(1899, 12, 30)

# Module-level caches so a warm Lambda execution environment doesn't repay
# the SSM + Google OAuth round trips on every request.
_cached_credentials: service_account.Credentials | None = None
_cached_service_account_info: dict | None = None


# --------------------------------------------------------------------------
# Small parsing helpers
# --------------------------------------------------------------------------


def _normalize(value: Any) -> str:
    """Lowercase, accent-stripped, whitespace-trimmed text for matching."""
    if value is None:
        return ""
    text = str(value).strip().lower()
    text = unicodedata.normalize("NFKD", text)
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    return text


def _to_number(value: Any) -> float:
    if value is None or value == "":
        return 0.0
    if isinstance(value, (int, float)):
        return float(value)
    try:
        return float(str(value).replace(",", "").strip())
    except ValueError:
        return 0.0


def _to_money_int(value: Any) -> int:
    return int(round(_to_number(value)))


def _serial_to_date(value: Any) -> date | None:
    """Convert a Sheets serial-number date (or a plain date string, as a
    defensive fallback) into a `date`."""
    if value is None or value == "":
        return None
    if isinstance(value, (int, float)):
        return (_SERIAL_EPOCH + timedelta(days=float(value))).date()
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%m/%d/%Y"):
        try:
            return datetime.strptime(str(value), fmt).date()
        except ValueError:
            continue
    return None


def _date_iso(value: Any) -> str | None:
    d = _serial_to_date(value)
    return d.isoformat() if d else None


def _join_names_es(names: list[str]) -> str:
    """'Andrés' | 'Andrés y Diana' | 'Andrés, Diana y Thomas'."""
    names = [n for n in names if n]
    if not names:
        return ""
    if len(names) == 1:
        return names[0]
    if len(names) == 2:
        return f"{names[0]} y {names[1]}"
    return ", ".join(names[:-1]) + f" y {names[-1]}"


# --------------------------------------------------------------------------
# Generic (header-driven) table parsing
# --------------------------------------------------------------------------


_ColNames = str | tuple[str, ...]


def _find_header_row(
    values: list[list[Any]], required_col: _ColNames
) -> tuple[int, dict[str, int], list[Any]]:
    """Find the first row containing `required_col` (normalized - accepts
    either one name or a tuple of accepted synonyms) and build a
    {normalized_header: column_index} map from that row, plus the row's
    original (unnormalized) cell text for display purposes (see
    `_extra_fields`).

    Returns (-1, {}, []) if no such header row is found (e.g. empty/blank tab).
    """
    candidates = (required_col,) if isinstance(required_col, str) else required_col
    for i, row in enumerate(values or []):
        norm_cells = [_normalize(c) for c in row]
        if any(c in norm_cells for c in candidates):
            colmap = {c: idx for idx, c in enumerate(norm_cells) if c}
            return i, colmap, row
    return -1, {}, []


def _cell(row: list[Any], colmap: dict[str, int], name: _ColNames, default: Any = None) -> Any:
    candidates = (name,) if isinstance(name, str) else name
    idx = next((colmap[c] for c in candidates if c in colmap), None)
    if idx is None or idx >= len(row):
        return default
    val = row[idx]
    return val if val not in (None, "") else default


def _extra_fields(
    row: list[Any], colmap: dict[str, int], header_row: list[Any], known_cols: frozenset[str]
) -> dict[str, Any]:
    """Any column in this row that isn't one of `known_cols` (the aliases
    this sheet's row_factory already reads) - captured generically, keyed
    by the column's actual header text, so a brand-new column a family
    member adds shows up in the dashboard automatically instead of being
    silently dropped. Column order in the sheet is preserved."""
    extra: dict[str, Any] = {}
    for norm_header, idx in sorted(colmap.items(), key=lambda kv: kv[1]):
        if norm_header in known_cols:
            continue
        if idx < len(row) and row[idx] not in (None, ""):
            label = str(header_row[idx]) if idx < len(header_row) else norm_header
            extra[label] = row[idx]
    return extra


def _parse_rows(
    values: list[list[Any]],
    required_col: _ColNames,
    row_factory,
    known_cols: frozenset[str] = frozenset(),
) -> list[dict]:
    header_idx, colmap, header_row = _find_header_row(values, required_col)
    if header_idx == -1:
        return []
    results = []
    for row in values[header_idx + 1 :]:
        cell_value = _cell(row, colmap, required_col)
        if cell_value is None:
            continue  # skip blank/unused pre-allocated rows
        # Every one of these sheets ends with a "Total X:" / "TOTAL X:"
        # summary row (Personas' "Total noches-persona:", Abonos' "TOTAL
        # ABONADO:", Gastos' "TOTAL GASTOS:") whose label sits in this same
        # required column, so it isn't blank and slips past the check
        # above. Without filtering it out, its own already-summed value
        # gets folded into the sum *again* one level up (e.g.
        # total_noches_persona, total_gastos), silently doubling it.
        if str(cell_value).strip().lower().startswith("total"):
            continue
        item = row_factory(row, colmap)
        item["extra"] = _extra_fields(row, colmap, header_row, known_cols)
        results.append(item)
    return results


def _flatten(*groups: _ColNames) -> frozenset[str]:
    out: set[str] = set()
    for g in groups:
        out.update((g,) if isinstance(g, str) else g)
    return frozenset(out)


# --------------------------------------------------------------------------
# Sheet-specific parsing
# --------------------------------------------------------------------------


def _extract_condominio(estado_text: str) -> str:
    """'Reservada (cabaña #2, Condominio Victoria Real)' ->
    'Condominio Victoria Real, cabaña #2'. Falls back to the raw
    parenthetical (or the full estado text) if the pattern doesn't match,
    so this degrades gracefully rather than raising.
    """
    if not estado_text:
        return ""
    paren = re.search(r"\(([^)]*)\)", estado_text)
    inner = paren.group(1) if paren else estado_text

    cabana_match = re.search(r"caba[nñ]a\s*#?\s*(\S+)", inner, re.IGNORECASE)
    condo_match = re.search(r"condominio\s+(.+)", inner, re.IGNORECASE)

    if condo_match and cabana_match:
        condo_name = condo_match.group(1).split(",")[0].strip()
        cabana_num = cabana_match.group(1).rstrip(",").strip()
        return f"Condominio {condo_name}, cabaña #{cabana_num}"
    return inner.strip()


def parse_cabana(values: list[list[Any]]) -> dict:
    """Cabaña tab is laid out as label/value pairs in columns A/B, not a
    header+rows table, so it gets its own simple label->value map."""
    label_map: dict[str, Any] = {}
    for row in values or []:
        if not row:
            continue
        label = _normalize(row[0])
        if not label:
            continue
        label_map[label] = row[1] if len(row) > 1 else None

    d_inicio = _serial_to_date(label_map.get("fecha de entrada"))
    d_fin = _serial_to_date(label_map.get("fecha de salida"))
    noches = (d_fin - d_inicio).days if d_inicio and d_fin else 0

    return {
        "inicio": d_inicio.isoformat() if d_inicio else None,
        "fin": d_fin.isoformat() if d_fin else None,
        "noches": noches,
        "costoTotal": _to_money_int(label_map.get("costo total cabana")),
        "costoPorNoche": _to_money_int(label_map.get("costo por noche (base 12 pers.)")),
        "fechaLimitePago": str(label_map.get("fecha limite de pago") or "").strip(),
        "condominio": _extract_condominio(str(label_map.get("estado") or "")),
        "linkReserva": str(label_map.get("link reserva (airbnb)") or "").strip(),
    }


def parse_personas(values: list[list[Any]]) -> list[dict]:
    def row_factory(row, colmap):
        participa_raw = _normalize(_cell(row, colmap, COL_PARTICIPA, ""))
        return {
            "nombre": str(_cell(row, colmap, COL_NOMBRE, "")).strip(),
            "grupo": str(_cell(row, colmap, COL_GRUPO, "")).strip(),
            "noches": _to_number(_cell(row, colmap, COL_NOCHES, 0)),
            "participaGastos": participa_raw == "si",
            "nota": str(_cell(row, colmap, COL_NOTA, "") or "").strip(),
        }

    # The sheet's "Total noches-persona:" summary row is filtered out
    # generically by _parse_rows (see its "total"-prefix check) since its
    # label sits in this same Nombre column.
    known = _flatten(COL_NOMBRE, COL_GRUPO, COL_NOCHES, COL_PARTICIPA, COL_NOTA)
    return _parse_rows(values, COL_NOMBRE, row_factory, known)


def parse_cuotas(values: list[list[Any]]) -> dict[str, dict]:
    """The `Cuotas` tab computes, in the sheet itself, how much of each family's
    abonos covers each person (whoever paid first, leftovers to the family).
    The sheet is the source of truth for that rule, so when the tab exists the
    dashboard shows its numbers instead of recomputing a different split.

    Returns {normalized name: {"cubierto", "falta", "principal"}}; an empty dict
    when the tab has no recognizable header (then the caller falls back).
    """
    header_idx, colmap, _ = _find_header_row(values, COL_NOMBRE)
    if header_idx == -1 or "cubierto" not in colmap or "falta" not in colmap:
        return {}
    out: dict[str, dict] = {}
    for row in values[header_idx + 1 :]:
        nombre = _cell(row, colmap, COL_NOMBRE)
        if nombre is None:
            continue
        out[_normalize(nombre)] = {
            "cubierto": _to_number(_cell(row, colmap, "cubierto", 0)),
            "falta": _to_number(_cell(row, colmap, "falta", 0)),
            "principal": _normalize(_cell(row, colmap, "rol", "")) == "principal",
        }
    return out


def _trim_grid(values: list[list[Any]]) -> list[list[Any]]:
    """Estimado and Tesla are free-form sheets (section headings, label/
    value pairs, and the odd table, not one clean table) - rather than
    hand-model their exact layout here, this just drops fully-blank rows
    and any trailing blank columns, and lets the frontend classify each
    row by its shape (1 cell -> heading, 2 -> label/value line, 3+ ->
    table). Cell values pass through as-is (numbers stay numbers - the
    frontend formats them)."""
    out = []
    for row in values or []:
        trimmed = list(row)
        while trimmed and trimmed[-1] in (None, ""):
            trimmed.pop()
        if not trimmed:
            continue
        out.append(trimmed)
    return out


def parse_abonos(values: list[list[Any]]) -> list[dict]:
    def row_factory(row, colmap):
        return {
            "fecha": _cell(row, colmap, COL_FECHA),
            "nombre": str(_cell(row, colmap, COL_NOMBRE, "")).strip(),
            "grupo": str(_cell(row, colmap, COL_GRUPO, "")).strip(),
            "concepto": str(_cell(row, colmap, COL_CONCEPTO, "") or "").strip(),
            "valor": _to_number(_cell(row, colmap, COL_VALOR, 0)),
        }

    known = _flatten(COL_FECHA, COL_NOMBRE, COL_GRUPO, COL_CONCEPTO, COL_VALOR)
    return _parse_rows(values, COL_FECHA, row_factory, known)


def parse_gastos(values: list[list[Any]]) -> list[dict]:
    def row_factory(row, colmap):
        return {
            "fecha": _cell(row, colmap, COL_FECHA),
            "quienPago": str(_cell(row, colmap, COL_QUIEN_PAGO, "") or "").strip(),
            "categoria": str(_cell(row, colmap, COL_CATEGORIA, "") or "").strip(),
            "descripcion": str(_cell(row, colmap, COL_DESCRIPCION, "") or "").strip(),
            "valor": _to_number(_cell(row, colmap, COL_VALOR, 0)),
        }

    known = _flatten(COL_FECHA, COL_QUIEN_PAGO, COL_CATEGORIA, COL_DESCRIPCION, COL_VALOR)
    return _parse_rows(values, COL_FECHA, row_factory, known)


# --------------------------------------------------------------------------
# Business logic (mirrors the `Balance` tab formulas)
# --------------------------------------------------------------------------


def _derive_group_display_name(raw_group: str, members: list[dict]) -> str:
    """'Grupo Andrés' -> 'Andrés'; 'Casa Mery' -> 'Casa Mery' (no prefix to
    strip); a descriptive/parenthetical label like 'Extra (con Alyson -
    Grupo Alex)' -> falls back to its sole/first member's first name.
    This is a heuristic over the *shape* of the label (has a "Grupo "
    prefix vs. reads as a free-text description), not a name lookup.
    """
    label = (raw_group or "").strip()
    if label.lower().startswith("grupo "):
        return label[len("grupo ") :].strip()
    if "(" in label and members:
        return members[0]["nombre"].split()[0]
    return label


def _detect_pending(raw_group: str, members: list[dict]) -> bool:
    haystack = _normalize(raw_group)
    for m in members:
        haystack += " " + _normalize(m.get("nota", ""))
    return any(kw in haystack for kw in PENDING_KEYWORDS)


def parse_escenario(values: list[list[Any]]) -> dict[str, float]:
    """La pestaña `Escenario` lista solo a quienes cambian: Persona | Noches.
    Devuelve {nombre normalizado: noches}. Sin encabezado reconocible, vacío."""
    header_idx, colmap, _ = _find_header_row(values, COL_NOMBRE)
    if header_idx == -1 or not any(c in colmap for c in COL_NOCHES):
        return {}
    out: dict[str, float] = {}
    for row in values[header_idx + 1 :]:
        nombre = _cell(row, colmap, COL_NOMBRE)
        raw = _cell(row, colmap, COL_NOCHES)
        if nombre is None or str(nombre).strip() == "" or raw in (None, ""):
            continue
        out[_normalize(nombre)] = max(0.0, _to_number(raw))
    return out


REDONDEO_MAXIMO = 5_000  # pesos: lo más que se perdona cuando la cabaña ya está pagada


def build_escenario(
    cabana: dict, personas: list[dict], abonos: list[dict], cambios: dict[str, float],
    cuotas_hoja: dict[str, dict] | None = None,
) -> dict | None:
    """Reparto de la cabaña si cambian las noches de algunas personas (p. ej. quien
    no viaja queda en 0). Lo abonado se mantiene; cada familia cubre sus noches al
    nuevo valor por persona y noche, y lo que falta se reparte por noches."""
    if not cambios:
        return None
    # Cada nombre de la pestaña se busca igual a uno de Personas o, si no, como nombre de pila
    # único ("Sandra" -> "Sandra Arbelaez"). Lo que no coincide se avisa, no se ignora en silencio.
    nombres_norm = [_normalize(p["nombre"]) for p in personas]
    por_indice: dict[int, float] = {}
    sin_coincidencia: list[str] = []
    for clave, noches_nuevas in cambios.items():
        exactos = [i for i, n in enumerate(nombres_norm) if n == clave]
        if not exactos:
            exactos = [i for i, n in enumerate(nombres_norm) if n.split(" ")[0] == clave]
        if len(exactos) == 1:
            por_indice[exactos[0]] = noches_nuevas
        else:
            sin_coincidencia.append(clave)
    nuevas = []
    for i, p in enumerate(personas):
        noches = por_indice.get(i, p["noches"])
        nuevas.append({**p, "nochesAntes": p["noches"], "noches": noches})
    total_noches = sum(p["noches"] for p in nuevas)
    if total_noches <= 0:
        return None
    tarifa = cabana["costoTotal"] / total_noches
    noches_antes = sum(p["nochesAntes"] for p in nuevas)
    tarifa_antes = cabana["costoTotal"] / noches_antes if noches_antes else 0.0
    salen = [p["nombre"] for p in nuevas if p["noches"] < p["nochesAntes"]]

    por_grupo: dict[str, list[dict]] = {}
    for p in nuevas:
        por_grupo.setdefault(p["grupo"], []).append(p)

    detalle: dict[int, dict] = {}
    grupos_out = []
    for raw_group, miembros in por_grupo.items():
        nombre_g = _derive_group_display_name(raw_group, miembros)
        pagado_g = sum(
            a["valor"] for a in abonos if any(_names_match(a["nombre"], m["nombre"]) for m in miembros)
        )
        # Quien sigue viajando, con su cuota normal y, aparte, la contingente (lo que sube o baja).
        viajan = [m for m in miembros if m["noches"] > 0]
        principal = next(
            (m for m in viajan if (cuotas_hoja or {}).get(_normalize(m["nombre"]), {}).get("principal")),
            viajan[0] if viajan else None,
        )
        orden = sorted(viajan, key=lambda m: m is not principal)  # principal primero; el resto, en orden
        filas = {}
        for m in viajan:
            original = _to_money_int(m["nochesAntes"] * tarifa_antes)
            total = _to_money_int(m["noches"] * tarifa)
            directo = sum(a["valor"] for a in abonos if _names_match(a["nombre"], m["nombre"]))
            filas[id(m)] = {
                "cuotaOriginal": original,
                "cuotaContingente": total - original,
                # lo que pagó cubre primero sus dos cuotas: la original y luego la contingente
                "abonoOriginal": min(_to_money_int(directo), original),
                "abonoContingente": max(0, min(_to_money_int(directo) - original, total - original)),
            }
        # Lo que sobra de la familia (incluido lo que abonó quien ya no viaja): primero a las
        # cuotas originales pendientes y después a las contingentes.
        sobra = _to_money_int(pagado_g) - sum(f["abonoOriginal"] + f["abonoContingente"] for f in filas.values())
        for cuota, abono in (("cuotaOriginal", "abonoOriginal"), ("cuotaContingente", "abonoContingente")):
            for m in orden:
                f = filas[id(m)]
                parte = max(0, min(sobra, f[cuota] - f[abono]))
                f[abono] += parte
                sobra -= parte

        for m in miembros:
            f = filas.get(id(m), {"cuotaOriginal": 0, "cuotaContingente": 0, "abonoOriginal": 0, "abonoContingente": 0})
            falta_o = max(0, f["cuotaOriginal"] - f["abonoOriginal"])
            falta_c = max(0, f["cuotaContingente"] - f["abonoContingente"])
            detalle[id(m)] = {
                "nombre": m["nombre"],
                "grupo": nombre_g,
                "nochesAntes": m["nochesAntes"],
                "noches": m["noches"],
                "va": m["noches"] > 0,
                "principal": m is principal,
                **f,
                "faltaOriginal": falta_o,
                "faltaContingente": falta_c,
                "falta": falta_o + falta_c,
            }
        mias = [detalle[id(m)] for m in miembros]
        grupos_out.append({
            "nombre": nombre_g,
            "viajan": [m["nombre"] for m in viajan],
            "pagado": _to_money_int(pagado_g),
            "falta": sum(x["falta"] for x in mias),
            "sobra": max(0, sobra),
        })

    personas_out = [detalle[id(p)] for p in nuevas]  # en el orden de Personas, no por familia

    # Con la cabaña ya pagada en total, los restos de redondeo entre familias no son deuda.
    if sum(a["valor"] for a in abonos) >= cabana["costoTotal"]:
        for p in personas_out:
            if 0 < p["falta"] <= REDONDEO_MAXIMO:
                p["faltaOriginal"] = p["faltaContingente"] = p["falta"] = 0
        for g in grupos_out:
            g["falta"] = sum(p["falta"] for p in personas_out if p["grupo"] == g["nombre"])
    return {
        "tarifaNoche": _to_money_int(tarifa),
        "tarifaOriginal": _to_money_int(tarifa_antes),
        "nochesTotales": int(total_noches),
        "costoTotal": cabana["costoTotal"],
        "personasQueVan": sum(1 for p in personas_out if p["va"]),
        "salen": salen,
        "sinCoincidencia": sin_coincidencia,
        "faltaOriginalTotal": sum(p["faltaOriginal"] for p in personas_out),
        "faltaContingenteTotal": sum(p["faltaContingente"] for p in personas_out),
        "faltaTotal": sum(p["falta"] for p in personas_out),
        "grupos": grupos_out,
        "personas": personas_out,
    }


def _names_match(a: str, b: str) -> bool:
    return _normalize(a) == _normalize(b) and _normalize(a) != ""


_BOGOTA = timezone(timedelta(hours=-5))


def _money_es(value: Any) -> str:
    return "$" + f"{_to_money_int(value):,}".replace(",", ".")


def _data_warnings(
    personas: list[dict],
    abonos: list[dict],
    abonos_values: list[list[Any]],
    gastos: list[dict],
    extra_sheets: dict[str, list[list[Any]]] | None,
    today: date,
) -> list[dict]:
    """Things in the sheet that are probably typos and quietly skew the numbers.

    Shown on the page so whoever edits the sheet can fix them; nothing here
    changes a calculation.
    """
    avisos: list[dict] = []

    def add(tipo: str, texto: str) -> None:
        avisos.append({"tipo": tipo, "texto": texto})

    nombres = {_normalize(p["nombre"]) for p in personas}

    # Rows are keyed on the date column, so an abono typed without a date is
    # never parsed at all - the page leaves it out while the sheet's own
    # formulas (Cuotas, Resumen) still count it. Look for those in the raw rows.
    header_idx, colmap, _ = _find_header_row(abonos_values, COL_FECHA)
    if header_idx != -1:
        for row in abonos_values[header_idx + 1 :]:
            nombre = _cell(row, colmap, COL_NOMBRE)
            valor = _to_number(_cell(row, colmap, COL_VALOR, 0))
            if _cell(row, colmap, COL_FECHA) is None and nombre and valor:
                add("sin-fecha", f"El abono de {str(nombre).strip()} por {_money_es(valor)} no tiene fecha: "
                                 "la página no lo cuenta (la hoja sí). Ponle la fecha en Abonos.")

    for a in abonos:
        quien = a["nombre"] or "(sin nombre)"
        d = _serial_to_date(a["fecha"])
        if d is not None and d > today:
            add("fecha-futura", f"El abono de {quien} por {_money_es(a['valor'])} tiene fecha "
                                f"{d.strftime('%d/%m/%Y')}, en el futuro. ¿Año equivocado?")
        if a["nombre"] and _normalize(a["nombre"]) not in nombres:
            add("nombre-desconocido", f"El abono de \"{a['nombre']}\" por {_money_es(a['valor'])} no coincide "
                                      "con ningún nombre de la pestaña Personas: no se le aplica a nadie.")

    for g in gastos:
        d = _serial_to_date(g["fecha"])
        if d is not None and d > today:
            que = g["descripcion"] or g["categoria"] or "un gasto"
            add("fecha-futura", f"El gasto \"{que}\" por {_money_es(g['valor'])} tiene fecha "
                                f"{d.strftime('%d/%m/%Y')}, en el futuro. ¿Año equivocado?")

    for g in gastos:
        if g["quienPago"] and _normalize(g["quienPago"]) not in nombres:
            que = g["descripcion"] or g["categoria"] or "un gasto"
            add("pagador-desconocido", f"El gasto \"{que}\" por {_money_es(g['valor'])} lo pagó \"{g['quienPago']}\", "
                                       "que no coincide con ningún nombre de Personas: no se le reconoce a nadie.")

    for p in personas:
        if not p["noches"]:
            add("sin-noches", f"{p['nombre']} tiene 0 noches en Personas: no paga cabaña.")

    for title, values in (extra_sheets or {}).items():
        if _normalize(title) != "cuotas":
            continue
        for row in values:
            if len(row) < 2 or not _normalize(row[0]).startswith("control"):
                continue
            valor = _to_number(row[1])
            if round(valor) != 0:
                etiqueta = str(row[0]).split("(")[0].strip()
                add("control-cuotas", f"En la pestaña Cuotas, \"{etiqueta}\" da {_money_es(valor)} y debería dar 0.")
    return avisos


def build_summary(
    cabana_values: list[list[Any]],
    personas_values: list[list[Any]],
    abonos_values: list[list[Any]],
    gastos_values: list[list[Any]],
    extra_sheets: dict[str, list[list[Any]]] | None = None,
    gastos_recent_limit: int = 10,
    today: date | None = None,
) -> dict:
    cabana = parse_cabana(cabana_values)
    personas = parse_personas(personas_values)
    abonos = parse_abonos(abonos_values)
    gastos = parse_gastos(gastos_values)

    total_noches_persona = sum(p["noches"] for p in personas)
    rate_per_person_night = (
        cabana["costoTotal"] / total_noches_persona if total_noches_persona else 0.0
    )

    total_gastos = sum(g["valor"] for g in gastos)
    total_abonado = sum(a["valor"] for a in abonos)
    gran_total = cabana["costoTotal"] + total_gastos

    # Un gasto pagado por alguien de la lista le cuenta a favor: puso la plata que
    # los demás le deben. Un pagador que no está en Personas no recibe crédito
    # (queda avisado en `_data_warnings`) y su gasto sigue contando como pendiente.
    nombres_personas = [p["nombre"] for p in personas]

    def _pago_gastos_por(nombre: str) -> float:
        return sum(g["valor"] for g in gastos if _names_match(g["quienPago"], nombre))

    gastos_pagados = sum(g["valor"] for g in gastos if any(_names_match(g["quienPago"], n) for n in nombres_personas))
    pendiente_recaudar = gran_total - total_abonado - gastos_pagados

    # Variable-expense (Gastos) share: split evenly across whoever is
    # marked as participating, mirroring the workbook's Balance sheet
    # (`=IF(participa,totalGastos/COUNTIF(participa="Sí"),0)`).
    participantes = [p for p in personas if p["participaGastos"]]
    gasto_share = total_gastos / len(participantes) if participantes else 0.0

    def _abonado_por(nombre: str) -> float:
        return sum(a["valor"] for a in abonos if _names_match(a["nombre"], nombre))

    # Cabin-only shortfall. Abonos are usually paid by one member for the
    # whole family, so it is computed per group (cabin owed - group paid)
    # and then spread over the members by nights stayed.
    _by_group: dict[str, list[dict]] = {}
    for p in personas:
        _by_group.setdefault(p["grupo"], []).append(p)
    falta_cabana_grupo: dict[str, float] = {}
    for raw_group, members in _by_group.items():
        cabana_owed = sum(m["noches"] for m in members) * rate_per_person_night
        paid_g = sum(
            a["valor"]
            for a in abonos
            if any(_names_match(a["nombre"], m["nombre"]) for m in members)
        )
        falta_cabana_grupo[raw_group] = max(0.0, cabana_owed - paid_g)

    def _falta_persona(p: dict) -> float:
        noches_g = sum(m["noches"] for m in _by_group[p["grupo"]])
        if not noches_g:
            return 0.0
        return falta_cabana_grupo[p["grupo"]] * p["noches"] / noches_g

    # When the sheet has a `Cuotas` tab, its per-person split wins (see parse_cuotas).
    cuotas_hoja: dict[str, dict] = {}
    for title, tab_values in (extra_sheets or {}).items():
        if _normalize(title) == "cuotas":
            cuotas_hoja = parse_cuotas(tab_values)
            break

    # Escenario de contingencia: pestaña `Escenario` (Persona | Noches) con quienes cambian.
    cambios: dict[str, float] = {}
    for title, tab_values in (extra_sheets or {}).items():
        if _normalize(title) == "escenario":
            cambios = parse_escenario(tab_values)
            break
    escenario = build_escenario(cabana, personas, abonos, cambios, cuotas_hoja)

    # Per-person detail - the full "Personas" tab, individually granular
    # (unlike `grupos` below, which rolls this up per family group).
    personas_out = []
    for p in personas:
        costo_cabana = p["noches"] * rate_per_person_night
        costo_gastos = gasto_share if p["participaGastos"] else 0.0
        total_a_cargo = costo_cabana + costo_gastos
        abonado = _abonado_por(p["nombre"])
        pago_gastos = _pago_gastos_por(p["nombre"])
        hoja = cuotas_hoja.get(_normalize(p["nombre"]))
        aplicado = hoja["cubierto"] if hoja else None
        falta_cabana = hoja["falta"] if hoja else _falta_persona(p)
        personas_out.append(
            {
                "nombre": p["nombre"],
                "grupo": _derive_group_display_name(p["grupo"], [p]),
                "noches": p["noches"],
                "participaGastos": p["participaGastos"],
                "nota": p["nota"],
                "costoCabana": _to_money_int(costo_cabana),
                "costoGastos": _to_money_int(costo_gastos),
                "totalACargo": _to_money_int(total_a_cargo),
                "totalAbonado": _to_money_int(abonado),
                "pagoGastos": _to_money_int(pago_gastos),
                "saldo": _to_money_int((aplicado if hoja else abonado) + pago_gastos - total_a_cargo),
                "aplicado": _to_money_int(aplicado) if hoja else None,
                "esPrincipal": hoja["principal"] if hoja else None,
                "faltaCabana": _to_money_int(falta_cabana),
                "extra": p.get("extra", {}),
            }
        )

    # Group people by their raw `Grupo familiar` label, preserving the
    # order groups first appear in the Personas sheet.
    groups: dict[str, list[dict]] = {}
    for p in personas:
        groups.setdefault(p["grupo"], []).append(p)

    grupos_out = []
    for raw_group, members in groups.items():
        noches_grupo = sum(m["noches"] for m in members)
        owed = sum(
            m["noches"] * rate_per_person_night
            + (gasto_share if m["participaGastos"] else 0.0)
            for m in members
        )
        member_names = {m["nombre"] for m in members}
        paid = sum(
            a["valor"]
            for a in abonos
            if any(_names_match(a["nombre"], n) for n in member_names)
        )
        grupos_out.append(
            {
                "nombre": _derive_group_display_name(raw_group, members),
                "sub": f"{_join_names_es([m['nombre'] for m in members])} · {int(noches_grupo)} noches",
                "owed": _to_money_int(owed),
                "paid": _to_money_int(paid),
                "pagoGastos": _to_money_int(sum(_pago_gastos_por(n) for n in member_names)),
                "faltaCabana": _to_money_int(falta_cabana_grupo[raw_group]),
                "faltaPorPersona": _to_money_int(
                    falta_cabana_grupo[raw_group] / len(members)
                ),
                "personas": len(members),
                "pending": _detect_pending(raw_group, members),
            }
        )

    abonos_sorted = sorted(
        (a for a in abonos if a["fecha"] is not None),
        key=lambda a: _serial_to_date(a["fecha"]) or date.min,
        reverse=True,
    )
    abonos_out = [
        {
            "fecha": _date_iso(a["fecha"]),
            "nombre": a["nombre"],
            "grupo": _derive_group_display_name(a["grupo"], []) or a["grupo"],
            "concepto": a["concepto"],
            "valor": _to_money_int(a["valor"]),
            "extra": a.get("extra", {}),
        }
        for a in abonos_sorted
    ]

    gastos_sorted = sorted(
        (g for g in gastos if g["fecha"] is not None),
        key=lambda g: _serial_to_date(g["fecha"]) or date.min,
        reverse=True,
    )
    gastos_out = [
        {
            "fecha": _date_iso(g["fecha"]),
            "quienPago": g["quienPago"],
            "categoria": g["categoria"],
            "descripcion": g["descripcion"],
            "valor": _to_money_int(g["valor"]),
            "extra": g.get("extra", {}),
        }
        for g in gastos_sorted
    ]

    return {
        "cabaña": cabana,
        "totales": {
            "gastos": _to_money_int(total_gastos),
            "abonado": _to_money_int(total_abonado),
            "gastosPagados": _to_money_int(gastos_pagados),
            "granTotal": _to_money_int(gran_total),
            "pendienteRecaudar": _to_money_int(pendiente_recaudar),
            "faltaCabana": _to_money_int(sum(falta_cabana_grupo.values())),
            "faltaCabanaPorPersona": _to_money_int(
                sum(falta_cabana_grupo.values()) / len(personas) if personas else 0
            ),
            "personas": len(personas),
            "cuotasDesdeHoja": bool(cuotas_hoja),
        },
        "grupos": grupos_out,
        "personas": personas_out,
        "escenario": escenario,
        "abonos": abonos_out,
        "gastos": gastos_out,
        "ultimosGastos": gastos_out[:gastos_recent_limit],
        "avisos": _data_warnings(
            personas, abonos, abonos_values, gastos, extra_sheets, today or datetime.now(_BOGOTA).date()
        ),
        # Keyed by the tab's actual title in the live Sheet, in tab order -
        # the frontend builds one pestaña per key, so a new tab shows up
        # here with no Lambda change and no frontend change either.
        "extra": {
            title: {"grid": _trim_grid(values)}
            for title, values in (extra_sheets or {}).items()
            if _normalize(title) != "escenario"  # se muestra como `escenario`, no como tabla cruda
        },
        "actualizado": datetime.now(timezone.utc).isoformat(),
    }


# --------------------------------------------------------------------------
# Google auth + Sheets API access
# --------------------------------------------------------------------------


def _get_service_account_info(ssm_parameter_name: str) -> dict:
    """Fetch and cache the service-account JSON key from SSM Parameter
    Store (SecureString). Never logged, never written to disk/state.
    """
    global _cached_service_account_info
    if _cached_service_account_info is not None:
        return _cached_service_account_info

    import boto3  # lazy import: provided by the Lambda runtime, not a dep

    ssm = boto3.client("ssm")
    resp = ssm.get_parameter(Name=ssm_parameter_name, WithDecryption=True)
    _cached_service_account_info = json.loads(resp["Parameter"]["Value"])
    return _cached_service_account_info


def _get_access_token(sa_info: dict) -> str:
    global _cached_credentials
    if _cached_credentials is None:
        _cached_credentials = service_account.Credentials.from_service_account_info(
            sa_info, scopes=SHEETS_SCOPES
        )
    if not _cached_credentials.valid:
        _cached_credentials.refresh(GoogleAuthRequest())
    return _cached_credentials.token


# Tabs the workbook is guaranteed to have - if any of these is missing,
# something is genuinely wrong and the request should fail loudly.
_REQUIRED_RANGES = [RANGE_CABANA, RANGE_PERSONAS, RANGE_ABONOS, RANGE_GASTOS]

# Tabs that are either specially modeled above (Cabaña/Personas/Abonos/
# Gastos) or redundant to show as a raw grid (Resumen and Balance are
# formula-heavy views of the same data the dashboard's own Resumen/
# Personas tabs already compute) - excluded from the dynamic "extra tabs"
# discovery below. Normalized (accent/case-insensitive) so "Cabaña" and
# "CABAÑA" both match.
_CORE_SHEET_TITLES = {"cabana", "personas", "abonos", "gastos", "resumen", "balance"}

# How wide/tall a freeform "extra" tab is read - generous on purpose since
# these are open-ended reference sheets (Tesla, Carros, Estimado, and
# whatever gets added next), not a tight data table.
_EXTRA_TAB_RANGE_SUFFIX = "!A1:L200"


def _sheets_get(url: str, access_token: str, params: dict) -> requests.Response:
    return requests.get(
        url, headers={"Authorization": f"Bearer {access_token}"}, params=params, timeout=10
    )


def _quote_sheet_title(title: str) -> str:
    """Sheets range syntax needs single-quoting for tab names containing
    spaces/special characters (e.g. `'Viajes y Rutas'!A1:H200`); plain
    single-word names work either way, so quoting unconditionally is safe."""
    return "'" + title.replace("'", "''") + "'"


def _list_extra_sheet_titles(spreadsheet_id: str, access_token: str) -> list[str]:
    """Every tab in the live spreadsheet that isn't one of the core,
    specially-modeled ones - discovered fresh on every request, so a
    brand-new tab (or one renamed/removed) shows up on the next page load
    with no code change here. Returns titles in the sheet's own left-to-
    right tab order (the API preserves that order)."""
    resp = _sheets_get(
        f"{SHEETS_API_BASE}/{spreadsheet_id}",
        access_token,
        {"fields": "sheets.properties.title"},
    )
    resp.raise_for_status()
    all_titles = [
        s["properties"]["title"] for s in resp.json().get("sheets", []) if "properties" in s
    ]
    return [t for t in all_titles if _normalize(t) not in _CORE_SHEET_TITLES]


def fetch_sheet_values(spreadsheet_id: str, access_token: str) -> dict[str, Any]:
    """Batch-fetches the required tabs (must all exist), then discovers and
    fetches every other tab individually, so new/renamed/removed "extra"
    tabs (Tesla, Carros, Estimado, or whatever gets added later) just work
    without a code change. A tab that fails to fetch (e.g. a transient API
    hiccup) degrades to an empty grid for just that tab, not a broken
    dashboard.
    """
    render_params = {
        "valueRenderOption": "UNFORMATTED_VALUE",
        "dateTimeRenderOption": "SERIAL_NUMBER",
    }

    resp = _sheets_get(
        f"{SHEETS_API_BASE}/{spreadsheet_id}/values:batchGet",
        access_token,
        {"ranges": _REQUIRED_RANGES, **render_params},
    )
    resp.raise_for_status()
    payload = resp.json()

    out: dict[str, list[list[Any]]] = {}
    for value_range in payload.get("valueRanges", []):
        out[value_range.get("range", "")] = value_range.get("values", [])

    # Match back by prefix since Google echoes ranges with sheet quoting
    # normalized (e.g. `'Cabaña'!A1:C20`), not byte-identical to what we sent.
    def _lookup(range_name: str) -> list[list[Any]]:
        tab = range_name.split("!")[0]
        for k, v in out.items():
            if k.split("!")[0].strip("'") == tab.strip("'"):
                return v
        return []

    result: dict[str, Any] = {
        "cabana": _lookup(RANGE_CABANA),
        "personas": _lookup(RANGE_PERSONAS),
        "abonos": _lookup(RANGE_ABONOS),
        "gastos": _lookup(RANGE_GASTOS),
    }

    extra: dict[str, list[list[Any]]] = {}
    try:
        extra_titles = _list_extra_sheet_titles(spreadsheet_id, access_token)
    except requests.exceptions.RequestException:
        logger.info("Could not list sheet tabs; showing no extra tabs this request")
        extra_titles = []

    for title in extra_titles:
        try:
            r = _sheets_get(
                f"{SHEETS_API_BASE}/{spreadsheet_id}/values/"
                f"{_quote_sheet_title(title)}{_EXTRA_TAB_RANGE_SUFFIX}",
                access_token,
                render_params,
            )
            r.raise_for_status()
            extra[title] = r.json().get("values", [])
        except requests.exceptions.RequestException:
            logger.info("Extra tab %r failed to fetch, showing empty", title)
            extra[title] = []

    result["extra"] = extra
    return result


# --------------------------------------------------------------------------
# Lambda entry point
# --------------------------------------------------------------------------

_CORS_HEADERS = {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
}


def lambda_handler(event: dict, context: Any) -> dict:
    try:
        spreadsheet_id = os.environ["SPREADSHEET_ID"]
        ssm_param_name = os.environ["GOOGLE_SA_SSM_PARAM"]
        recent_limit = int(os.environ.get("GASTOS_RECENT_LIMIT", "10"))

        sa_info = _get_service_account_info(ssm_param_name)
        token = _get_access_token(sa_info)
        sheets = fetch_sheet_values(spreadsheet_id, token)

        summary = build_summary(
            sheets["cabana"],
            sheets["personas"],
            sheets["abonos"],
            sheets["gastos"],
            extra_sheets=sheets["extra"],
            gastos_recent_limit=recent_limit,
        )

        return {
            "statusCode": 200,
            "headers": _CORS_HEADERS,
            "body": json.dumps(summary, ensure_ascii=False),
        }
    except Exception:  # noqa: BLE001 - top-level handler, must not crash
        logger.exception("Failed to build /api/summary response")
        return {
            "statusCode": 500,
            "headers": _CORS_HEADERS,
            "body": json.dumps({"error": "internal_error"}),
        }


# --------------------------------------------------------------------------
# Local smoke test
# --------------------------------------------------------------------------
#
# NOT runnable as-is: it needs a real Google Sheet ID and a real service
# account key with Viewer access to that sheet. Nothing here is fabricated
# or hardcoded - set the two environment variables below and this will
# exercise the exact same code path as the deployed Lambda, but reading
# the service account key from a local JSON file instead of SSM.
#
#   SPREADSHEET_ID=<the sheet id from its URL> \
#   GOOGLE_SA_LOCAL_KEY_FILE=/path/to/service-account-key.json \
#   python3 handler.py
#
if __name__ == "__main__":
    spreadsheet_id = os.environ.get("SPREADSHEET_ID")
    local_key_file = os.environ.get("GOOGLE_SA_LOCAL_KEY_FILE")

    if not spreadsheet_id or not local_key_file:
        raise SystemExit(
            "Local smoke test needs real credentials:\n"
            "  SPREADSHEET_ID=<sheet id> GOOGLE_SA_LOCAL_KEY_FILE=<path to key.json> "
            "python3 handler.py\n"
            "See docs/google-service-account-setup.md to create the key file, "
            "and remember to share the sheet with the service account's "
            "...@...iam.gserviceaccount.com email as Viewer first."
        )

    with open(local_key_file, encoding="utf-8") as f:
        _cached_service_account_info = json.load(f)

    _token = _get_access_token(_cached_service_account_info)
    _sheets = fetch_sheet_values(spreadsheet_id, _token)
    _summary = build_summary(
        _sheets["cabana"],
        _sheets["personas"],
        _sheets["abonos"],
        _sheets["gastos"],
        extra_sheets=_sheets["extra"],
    )
    print(json.dumps(_summary, indent=2, ensure_ascii=False))
