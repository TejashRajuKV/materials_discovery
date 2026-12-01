"""Thermodynamic stability layer, from energy above the convex hull (`ehull`, eV/atom).

Recorded values come from JARVIS. For generated candidates with a stability estimate, checks
use the upper prediction bound. A candidate without a value reports `not_assessed`.
"""
PASS_EHULL = 0.025  # eV/atom: at or below this, treated as on or very near the hull

# The layer informs but does not exclude by default: most JARVIS entries are above the hull, and
# excluding them all would change every discovery result. Hard limits come from the `max_ehull`
# requirement, which is evaluated as a constraint.


def validate_stability(prediction):
    ehull = prediction.get("ehull")
    if ehull is None:
        return {
            "layer": "stability",
            "status": "not_assessed",
            "checks": [{"name": "energy_above_hull", "ok": None,
                        "detail": "no recorded hull energy or stability estimate is available"}],
        }
    estimate = prediction.get("stability_estimate")
    on_hull = ehull <= PASS_EHULL
    return {
        "layer": "stability",
        "status": "pass" if on_hull else "warn",
        "checks": [{"name": f"energy_above_hull <= {PASS_EHULL} eV/atom", "ok": on_hull,
                    "detail": f"{ehull:.3f} eV/atom" + (" (ML prediction interval upper bound)" if estimate else "")}],
    }
