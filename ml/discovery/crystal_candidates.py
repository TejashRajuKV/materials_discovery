"""Use deposited crystal structures as templates for unrelaxed candidate cells."""
import json
from itertools import permutations

import pandas as pd
from pymatgen.core import Structure
from pymatgen.io.cif import CifWriter

from ml.config import DATA_PROCESSED, JARVIS_BANDGAP_METHOD, JARVIS_MATERIALS_FILE, JARVIS_TARGETS_FILE
from ml.representation.material_representation import parse_formula


def _cell(jid):
    path = DATA_PROCESSED / "structures" / f"{jid}.json"
    return json.loads(path.read_text()) if path.exists() else None


def polymorphs(formula):
    from ml.preprocessing.cleaning import canonical_formula

    target = canonical_formula(formula)
    rows = pd.read_csv(JARVIS_MATERIALS_FILE, usecols=["jid", "formula", "ehull", "spg_symbol"])
    candidates = rows[rows.formula.map(canonical_formula) == target]
    labels = pd.read_csv(JARVIS_TARGETS_FILE)
    gaps = labels[labels.method == JARVIS_BANDGAP_METHOD].dropna(subset=["value"]).set_index("jid").value.to_dict()
    return {"method": JARVIS_BANDGAP_METHOD, "entries": [
        {"jid": row.jid, "space_group": row.spg_symbol if pd.notna(row.spg_symbol) else None,
         "ehull": float(row.ehull) if pd.notna(row.ehull) else None, "band_gap": gaps.get(row.jid),
         "structure": {**cell, "formula": formula} if (cell := _cell(row.jid)) else None}
        for row in candidates.sort_values("ehull").itertuples()
    ]}


def prototypes(formula, templates):
    target = parse_formula(formula).reduced_composition
    if len(target.elements) > 6:
        return {"entries": []}
    amount = target.get_el_amt_dict()
    rows = pd.read_csv(JARVIS_MATERIALS_FILE, usecols=["jid", "formula", "spg_symbol"])
    rows = rows.set_index("jid")
    entries = []
    for jid in dict.fromkeys(templates):
        if jid not in rows.index:
            continue
        row = rows.loc[jid]
        parent = parse_formula(row.formula).reduced_composition
        source = parent.get_el_amt_dict()
        if len(source) != len(amount) or parent == target:
            continue
        mappings = (dict(zip(source, order)) for order in permutations(amount)
                    if all(source[old] == amount[new] for old, new in zip(source, order)))
        replacements = max(mappings, key=lambda mapping: sum(old == new for old, new in mapping.items()), default=None)
        cell = _cell(jid)
        if replacements is None or cell is None or set(cell["elements"]) != set(source):
            continue
        elements = [replacements[element] for element in cell["elements"]]
        structure = Structure(cell["lattice_mat"], elements, cell["coords"],
                              coords_are_cartesian=cell["cartesian"])
        entries.append({"template": jid, "template_formula": row.formula,
                        "structure": {**cell, "formula": formula, "elements": elements},
                        "cif": str(CifWriter(structure))})
        if len(entries) == 3:
            break
    return {"entries": entries}
