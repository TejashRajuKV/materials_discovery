"""End-to-end discovery: known materials + generated candidates -> predict -> filter -> rank."""
import pandas as pd

from ml.config import DATA_PROCESSED, TARGET, TARGET_UNIT, TRAINING_FILE
from ml.discovery.candidate_filter import filter_candidates
from ml.discovery.candidate_generation import generate_by_substitution
from ml.discovery.charge_balance import save_cache
from ml.discovery.known_lookup import load_known_lookup, load_property_records
from ml.explainability.prediction_explanation import explain, neighbor_distance_reference
from ml.optimization.constraints import RANGE_PROPERTIES, evaluate_constraints, normalize_spec
from ml.optimization.multi_objective import rank_candidates
from ml.prediction.predict import load_bundle, predict_many
from ml.training.property_models import predict_property_many
from ml.validation.candidate_validation import validate_candidate


def _requested_properties(spec):
    return [p for p in RANGE_PROPERTIES if spec.get(p) or spec.get("rank_property") == p]


def _known_as_predictions(df, known, records):
    """Known materials carry a recorded value (uncertainty 0), not a model prediction."""
    out = []
    for r in df.itertuples():
        attrs = known.get(r.formula, {})
        candidate = {
            "input": r.formula, "formula": r.formula, "property": TARGET, "unit": TARGET_UNIT,
            "prediction": float(getattr(r, TARGET)), "uncertainty": 0.0, "confidence": "recorded",
            "evidence": {"source": getattr(r, "source", "Processed dataset"),
                         "source_id": getattr(r, "jid", None), "stability_id": attrs.get("jid")},
            "origin": "known", "ehull": attrs.get("ehull"),
            "dimensionality": attrs.get("dimensionality"), "crystal_system": attrs.get("crystal_system"),
        }
        properties = {}
        for prop, table in records.items():
            if r.formula in table:
                properties[prop] = table[r.formula]
        if properties:
            candidate["properties"] = properties
        out.append(candidate)
    return out


def run_discovery(spec, generate=True, include_known=True, max_generated=1500, top_k=25, explain_top=5):
    spec = normalize_spec(spec)
    props = _requested_properties(spec)
    bundle = load_bundle()
    known_df = pd.read_csv(DATA_PROCESSED / TRAINING_FILE)

    pool = []
    known = load_known_lookup()
    if include_known:
        records = {p: load_property_records(p, with_source=True) for p in RANGE_PROPERTIES}
        pool += _known_as_predictions(known_df, known, records)
    n_generated = 0
    stability_estimated = 0
    if generate:
        parents = generate_by_substitution(known_df["formula"].tolist(), limit=max_generated, with_parents=True)
        novel = list(parents)
        preds = predict_many(novel, bundle)
        for p in preds:
            p["origin"] = "generated"
        if spec["max_ehull"] is not None or spec.get("estimate_stability") is True:
            from ml.discovery.stability_model import estimate_stability
            valid = [p for p in preds if "error" not in p]
            for p, estimate in zip(valid, estimate_stability([p["formula"] for p in valid])):
                if estimate:
                    stability_estimated += 1
                    p["stability_estimate"] = estimate
                    p["ehull"] = estimate["upper"]
        for prop in props:
            # Same order as `novel`, so position i of each result belongs to preds[i].
            for p, q in zip(preds, predict_property_many(prop, novel)):
                if "error" in p or "error" in q:
                    continue
                p.setdefault("properties", {})[prop] = {
                    "value": q["prediction"], "uncertainty": q["uncertainty"], "source": "predicted",
                    "interval_low": q["interval_low"], "interval_high": q["interval_high"],
                    "model_version": q.get("model_version"),
                }
        pool += preds
        n_generated = len(novel)

    kept, stats = filter_candidates(pool, spec, defer_validation=True)

    # Known entries have a recorded value (uncertainty 0); ranking them against model
    # predictions would be unfair, so each origin is ranked on its own.
    result = {}
    for origin, key in (("known", "known_matches"), ("generated", "novel_candidates")):
        candidates = [c for c in kept if c["origin"] == origin]
        baseline_ranks = {}
        if spec.get("rank_property"):
            specs = {**spec, "rank_property": None}
            baseline_ranks = {c["formula"]: c["rank"] for c in rank_candidates([dict(c) for c in candidates], specs)}
        ranked = rank_candidates(candidates, spec, weights=spec.get("weights"))
        top = ranked[:top_k]
        distance_reference = neighbor_distance_reference(bundle) if origin == "generated" and top else None
        for index, c in enumerate(top):
            c["validation"] = validate_candidate(c, evaluate_constraints(c, spec))
            evidence = c.setdefault("evidence", {})
            if baseline_ranks:
                evidence["two_objective_rank"] = baseline_ranks[c["formula"]]
            evidence.update({k: c[k] for k in ("model", "model_version", "interval_low", "interval_high",
                                              "interval_level", "ehull", "stability_estimate", "objectives") if k in c})
            if index < explain_top or origin == "generated":
                explanation = explain(c["formula"], bundle, distance_reference=distance_reference)
                if index < explain_top:
                    c["explanation"] = explanation
                if origin == "generated":
                    sources = [parents[c["input"]], *(m["formula"] for m in explanation["similar_known_materials"])]
                    evidence["templates"] = list(dict.fromkeys(
                        known[f]["jid"] for f in sources if f in known and known[f].get("jid")))
                    evidence["chemistry"] = {k: explanation[k] for k in
                        ("similar_known_materials", "mean_neighbor_distance", "unfamiliar_chemistry",
                         "distant_from_training", "distance_reference")}
        result[key] = top
        stats[f"{origin}_kept"] = len(ranked)
        stats[f"{origin}_pareto_front_size"] = sum(1 for c in ranked if c["pareto_rank"] == 0)

    stats.update({"known_considered": int(len(known_df)) if include_known else 0, "generated_considered": n_generated,
                  "stability_estimated": stability_estimated})
    save_cache()
    return {"spec": spec, "stats": stats, "model_version": bundle["metadata"]["version"], **result}
