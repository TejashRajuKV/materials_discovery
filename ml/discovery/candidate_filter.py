"""Apply requirements + layered validation to predicted candidates."""
from ml.optimization.constraints import evaluate_constraints
from ml.validation.candidate_validation import validate_candidate
from ml.validation.chemical_validation import passes_chemical_gate


def filter_candidates(predictions, spec, keep_warnings=True, *, defer_validation=False):
    """Return (kept, stats). A candidate is kept iff every property constraint holds and
    validation has no failing layer (warnings optional). When warnings cannot exclude candidates,
    the caller can defer building full validation details until after ranking."""
    kept, stats = [], {"evaluated": len(predictions), "failed_constraints": 0, "failed_validation": 0}
    failures, recoverable = {}, {}
    for p in predictions:
        if "error" in p:
            continue
        constraint_result = evaluate_constraints(p, spec)
        if not constraint_result["satisfied"]:
            stats["failed_constraints"] += 1
            failed = [c["name"] for c in constraint_result["checks"] if not c["ok"]]
            for name in failed:
                failures[name] = failures.get(name, 0) + 1
            if len(failed) == 1:
                eligible = (passes_chemical_gate(p["formula"]) if keep_warnings else
                            validate_candidate(p, {"satisfied": True, "checks": []})["overall"] == "pass")
                if eligible:
                    name = failed[0]
                    recoverable[name] = recoverable.get(name, 0) + 1
            continue
        if defer_validation and keep_warnings:
            if passes_chemical_gate(p["formula"]):
                kept.append(p)
            else:
                stats["failed_validation"] += 1
            continue
        validation = validate_candidate(p, constraint_result)
        if validation["overall"] == "fail" or (validation["overall"] == "warn" and not keep_warnings):
            stats["failed_validation"] += 1
            continue
        p["validation"] = validation
        kept.append(p)
    stats["kept"] = len(kept)
    stats["constraint_diagnostics"] = [
        {"constraint": name, "failed": count, "recoverable": recoverable.get(name, 0)}
        for name, count in sorted(failures.items(), key=lambda row: (-recoverable.get(row[0], 0), row[0]))
    ]
    return kept, stats
