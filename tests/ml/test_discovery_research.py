from ml.discovery.candidate_filter import filter_candidates
from ml.optimization.constraints import normalize_spec
from ml.optimization.multi_objective import rank_candidates


def candidate(formula, gap, modulus):
    return {"formula": formula, "prediction": gap, "uncertainty": 0.1, "confidence": "high",
            "properties": {"bulk_modulus": {"value": modulus}}}


def test_third_objective_changes_pareto_front():
    spec = normalize_spec({"band_gap": {"target": 2}, "rank_property": "bulk_modulus"})
    finalists = rank_candidates([candidate("NaCl", 2, 30), candidate("MgO", 2.1, 160)], spec)
    assert [row["pareto_rank"] for row in finalists] == [0, 0]


def test_diagnostics_count_single_constraint_recovery():
    spec = normalize_spec({"band_gap": {"min": 2, "max": 3}, "include_elements": ["O"]})
    kept, stats = filter_candidates([candidate("MgO", 1, 160), candidate("NaCl", 1, 30)], spec)
    assert not kept
    assert stats["constraint_diagnostics"][0] == {
        "constraint": "band_gap >= 2.0", "failed": 2, "recoverable": 1,
    }
