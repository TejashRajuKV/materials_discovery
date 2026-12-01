"""Use deposited crystal structures as templates for unrelaxed candidate cells."""
import json

import pandas as pd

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
