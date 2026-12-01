"""Compare predicted and recorded top-ten hits using a fixed, leakage-free reference split."""
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestRegressor
from sklearn.model_selection import GroupShuffleSplit, train_test_split

from ml.config import DATA_PROCESSED, RANDOM_SEED, TRAINING_FILE
from ml.optimization.constraints import evaluate_constraints, normalize_spec
from ml.optimization.multi_objective import rank_candidates
from ml.prediction.uncertainty import forest_prediction_std
from ml.representation.material_representation import chemical_system, featurize_many
from ml.validation.chemical_validation import passes_chemical_gate


def shortlist_benchmark():
    table = pd.read_csv(DATA_PROCESSED / TRAINING_FILE)
    rows = table[table.source.str.startswith("JARVIS", na=False)].reset_index(drop=True)
    groups = rows.formula.map(chemical_system).to_numpy()
    features = featurize_many(rows.formula).to_numpy()
    familiar_pool, unseen = next(GroupShuffleSplit(test_size=0.2, random_state=RANDOM_SEED)
                                 .split(features, groups=groups))
    train, held_out = train_test_split(familiar_pool, test_size=0.2, random_state=RANDOM_SEED)
    seen_systems = set(groups[train])
    familiar = held_out[np.isin(groups[held_out], list(seen_systems))]
    unseen = np.concatenate([unseen, held_out[~np.isin(groups[held_out], list(seen_systems))]])
    model = RandomForestRegressor(n_estimators=32, max_depth=16, min_samples_leaf=5, max_features=0.5,
                                  n_jobs=1, random_state=RANDOM_SEED)
    model.fit(features[train], rows.band_gap.to_numpy()[train])

    results = []
    for group, indices in (("familiar systems", familiar), ("unseen systems", unseen)):
        if len(indices):
            pool = [
                {"formula": row.formula, "prediction": float(pred), "uncertainty": float(std),
                 "label": row.band_gap, "confidence": "medium"}
                for row, pred, std in zip(rows.iloc[indices].itertuples(), model.predict(features[indices]),
                                          forest_prediction_std(model, features[indices]))
            ]
        else:
            pool = []
        pool = [row for row in pool if passes_chemical_gate(row["formula"])]
        for low, high in ((1, 2), (2, 3), (3, 5), (5, 8)):
            spec = normalize_spec({"band_gap": {"min": low, "max": high}})
            kept = [row for row in pool if evaluate_constraints(row, spec)['satisfied']]
            top = rank_candidates(kept, spec)[:10]
            hits = sum(low <= row["label"] <= high for row in top)
            actual = sum(low <= row["label"] <= high for row in pool)
            results.append({"group": group, "range": [low, high], "pool_size": len(pool),
                            "eligible": actual, "returned": len(top), "hits": hits,
                            "precision": hits / len(top) if top else None})
    return {"model_version": "shortlist-rf-v1", "results": results,
            "dataset": "JARVIS OptB88vdW. A reference forest is fitted for this benchmark using a fixed split. Held-out labels are used only to score the shortlist."}
