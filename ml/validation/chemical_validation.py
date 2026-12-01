"""Chemical plausibility checks on a composition."""
from ml.discovery.charge_balance import charge_state
from ml.representation.material_representation import InvalidMaterialError, parse_formula

NOBLE_GASES = {"He", "Ne", "Ar", "Kr", "Xe", "Rn"}


def passes_chemical_gate(formula):
    """Fast check for hard failures. Charge-balance warnings are evaluated separately."""
    try:
        elements = parse_formula(formula).elements
    except InvalidMaterialError:
        return False
    return all(e.symbol not in NOBLE_GASES and e.Z <= 83 for e in elements)


def validate_composition(formula):
    """Return a layer result: {status: pass|warn|fail, checks: [...]}."""
    checks = []
    try:
        comp = parse_formula(formula)
    except InvalidMaterialError as exc:
        return {"layer": "chemical", "status": "fail", "checks": [{"name": "parsable", "ok": False, "detail": str(exc)}]}
    checks.append({"name": "parsable", "ok": True, "detail": comp.reduced_formula})

    symbols = {e.symbol for e in comp.elements}
    noble = symbols & NOBLE_GASES
    checks.append({"name": "no_noble_gases", "ok": not noble, "detail": ", ".join(sorted(noble)) or "none"})

    heavy = [e.symbol for e in comp.elements if e.Z > 83]
    checks.append({"name": "no_radioactive_heavy_elements", "ok": not heavy, "detail": ", ".join(heavy) or "none"})

    try:
        balanced, example = charge_state(comp)
    except Exception:
        balanced, example = False, ""
    checks.append({
        "name": "charge_balanced",
        "ok": balanced,
        "detail": example if balanced else "no charge-neutral oxidation-state assignment",
    })

    hard_fail = (not checks[1]["ok"]) or (not checks[2]["ok"])
    status = "fail" if hard_fail else ("pass" if balanced else "warn")
    return {"layer": "chemical", "status": status, "checks": checks}
