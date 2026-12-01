"""Composition-only screening against the minimum recorded JARVIS hull energy."""
from functools import lru_cache
from pathlib import Path
from tempfile import NamedTemporaryFile

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestRegressor
from sklearn.model_selection import GroupShuffleSplit

from ml.config import DATA_PROCESSED, MODELS_SAVED, RANDOM_SEED, STABILITY_FILE
from ml.representation.material_representation import chemical_system, featurize_many

MODEL_PATH = MODELS_SAVED / "stability.joblib"


def train_stability():
    rows = pd.read_csv(DATA_PROCESSED / STABILITY_FILE)
    rows = rows[np.isfinite(rows.ehull)].reset_index(drop=True)
    features = featurize_many(rows.formula).to_numpy()
    groups = rows.formula.map(chemical_system).to_numpy()
    targets = rows.ehull.clip(lower=0).to_numpy()
    train, remaining = next(GroupShuffleSplit(test_size=0.3, random_state=RANDOM_SEED).split(features, groups=groups))
    cal_idx, test_idx = next(GroupShuffleSplit(test_size=0.5, random_state=RANDOM_SEED)
                             .split(features[remaining], groups=groups[remaining]))
    cal, test = remaining[cal_idx], remaining[test_idx]
    model = RandomForestRegressor(n_estimators=64, min_samples_leaf=5, n_jobs=1, random_state=RANDOM_SEED)
    model.fit(features[train], targets[train])
    residuals = np.sort(np.abs(targets[cal] - model.predict(features[cal])))
    level = 0.90
    quantile_index = int(np.ceil((len(cal) + 1) * level)) - 1
    if quantile_index >= len(residuals):
        raise ValueError("Too few calibration examples for a 90% stability interval")
    half_width = float(residuals[quantile_index])
    errors = np.abs(targets[test] - model.predict(features[test]))
    metrics = {"level": level, "coverage": float((errors <= half_width).mean()),
               "test_mae": float(errors.mean()), "test_count": len(test),
               "held_out_systems": len(set(groups[test])), "half_width": half_width}
    MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=MODEL_PATH.parent, delete=False) as temporary:
        tmp = Path(temporary.name)
    try:
        joblib.dump({"model": model, **metrics}, tmp)
        tmp.replace(MODEL_PATH)
    finally:
        tmp.unlink(missing_ok=True)
    return metrics


@lru_cache(maxsize=1)
def _bundle(mtime):
    return joblib.load(MODEL_PATH)


def estimate_stability(formulas):
    if not formulas or not MODEL_PATH.exists():
        return [None] * len(formulas)
    bundle = _bundle(MODEL_PATH.stat().st_mtime_ns)
    values = bundle["model"].predict(featurize_many(formulas).to_numpy())
    half_width = bundle["half_width"]
    return [
        {"value": float(v), "lower": max(0., float(v - half_width)), "upper": float(v + half_width),
         "level": bundle["level"], "held_out_coverage": bundle["coverage"],
         "held_out_mae": bundle["test_mae"]}
        for v in values
    ]
