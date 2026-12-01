"""Model-level explanations for a single prediction.

These describe what the *model* keys on and which known materials look similar in
feature space. They are NOT causal / physical explanations.
"""
import numpy as np

from ml.representation.material_representation import featurize, featurize_many, parse_formula


def neighbor_distance_reference(bundle):
    """95th percentile of mean non-self neighbor distance on a fixed sample of training rows."""
    formulas = bundle["train_formulas"]
    if len(formulas) < 4:
        return None
    sample = np.linspace(0, len(formulas) - 1, min(256, len(formulas)), dtype=int)
    features = featurize_many([formulas[i] for i in sample], bundle["metadata"].get("extended_features", False))
    distances, _ = bundle["neighbors"].kneighbors(bundle["scaler"].transform(features.to_numpy()), n_neighbors=4)
    return float(np.quantile(distances[:, 1:].mean(axis=1), 0.95))


def explain(formula, bundle, top=5, neighbors=3, distance_reference=None):
    x = featurize(formula, bundle["metadata"].get("extended_features", False))
    z = (x - bundle["feature_means"]) / bundle["feature_stds"]
    impact = np.abs(z) * bundle["importances"]
    order = np.argsort(-impact)[:top]
    features = [
        {
            "feature": bundle["feature_names"][i],
            "value": round(float(x[i]), 4),
            "z_score": round(float(z[i]), 2),
            "importance": round(float(bundle["importances"][i]), 4),
        }
        for i in order
    ]

    dist, idx = bundle["neighbors"].kneighbors(bundle["scaler"].transform(x.reshape(1, -1)), n_neighbors=neighbors)
    similar = [
        {
            "formula": bundle["train_formulas"][j],
            "band_gap": round(float(bundle["train_targets"][j]), 3),
            "distance": round(float(d), 3),
        }
        for d, j in zip(dist[0], idx[0])
    ]
    elements = set(parse_formula(formula).elements)
    distance = float(dist[0].mean())
    distant = distance_reference is not None and distance > distance_reference
    unfamiliar = all(set(parse_formula(row["formula"]).elements) != elements for row in similar)
    return {
        "unfamiliar_chemistry": unfamiliar or distant,
        "distant_from_training": bool(distant),
        "distance_reference": None if distance_reference is None else round(distance_reference, 3),
        "formula": formula,
        "top_features": features,
        "similar_known_materials": similar,
        "mean_neighbor_distance": round(float(dist[0].mean()), 3),
        "disclaimer": "Model-level explanation (feature influence + nearest known materials); not a causal claim.",
    }
