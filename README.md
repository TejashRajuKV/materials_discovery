# AI Materials Discovery

Machine-learning platform for screening, predicting, and optimising materials.

## Stack

| Layer | Technology |
| --- | --- |
| Frontend | React (Vite), JavaScript, CSS |
| Backend | Node.js, Express.js |
| ML engine | Python |
| Database | SQLite |

The frontend, backend, and ML engine are separate processes that talk over
HTTP, so each layer can be developed and tested independently.

## Layout

```
frontend/   React UI: pages, components, services, hooks, styles
backend/    Express API: routes, controllers, services, SQLite access
ml/         Python ML: preprocessing, models, discovery, validation, evaluation
database/   Local SQLite database and backups
experiments/Research experiment folders and results
tests/      Frontend, backend, ML, and integration tests
scripts/    Setup, data, training, and maintenance scripts
docs/       Research, architecture, dataset, experiment, and dev docs
```

## Getting started

```bash
npm install
pip install -r requirements.txt
npm run setup          # JARVIS preprocess -> train -> export -> seed SQLite (needs ml/data/processed/)
npm run dev:backend    # API on :3000
npm run dev:frontend   # UI on :5173
npm test               # backend + frontend + ML tests
```

The ML engine is a CLI (`python ml/main.py ...`) that the backend runs as a subprocess; there is no
separate ML server. See `docs/development/setup.md` for environment variables and troubleshooting.

## What it does

Pick band-gap requirements (range, target, element rules, max uncertainty) → the engine screens known
materials plus substitution-generated compositions → predicts band gap with uncertainty → validates
→ ranks the trade-off between hitting the target and model certainty (Pareto front) → explains the
top candidates.

> **Data: JARVIS dft_3d.** The model is trained on JARVIS-DFT band gaps (OptB88vdW, ~94k materials).
> Prepare the data first: `python scripts/data/download_jarvis.py dft_3d`, then
> `python scripts/data/to_csv.py dft_3d.json`. The synthetic placeholder is still available with
> `python ml/main.py preprocess --dataset synthetic`.

## Discovery and validation

Use an application preset on the Discovery page or enter your own constraints. Open a candidate to
inspect its evidence, generate a crystal prototype when a template is available, or add it to the
validation queue. Known materials have a polymorph comparison on their detail page. The Experiments
page runs a fixed-split top-10 shortlist benchmark using a separately fitted reference forest.

Train the optional composition-only stability model on the prepared JARVIS table:

```powershell
node scripts/run-python.js ml/main.py train-stability
```

Generated candidates can then be screened using the upper bound of the estimated hull-energy interval.
The estimate targets the lowest recorded hull energy per formula. Prototype CIFs contain unrelaxed
geometry and need structure-specific validation.

## Documentation

- `docs/architecture/` — system, backend, ML, and database design
- `docs/research/` — background, literature review, problem definition, methodology
- `docs/datasets/` — dataset selection, analysis, data dictionary
- `docs/experiments/` — experiment protocol and results
- `docs/development/` — roadmap, sprint plan, setup guide

## License

MIT — see [LICENSE](LICENSE).
