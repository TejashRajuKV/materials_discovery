import { Router } from 'express';
import { getCandidate } from '../services/discoveryService.js';
import { getMaterial } from '../services/materialService.js';
import { runMl } from '../services/pythonService.js';
import { HttpError, parseJson } from '../utils/helpers.js';

function identifier(value) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(400, 'Expected a positive integer ID');
  return id;
}

export default function researchRoutes(db, ml) {
  const router = Router();
  const research = ml.research ?? runMl;
  let benchmark;
  router.get('/shortlist-benchmark', async (req, res) => {
    benchmark ??= research(['shortlist-benchmark']).catch((error) => { benchmark = null; throw error; });
    res.json(await benchmark);
  });
  router.get('/materials/:id/polymorphs', async (req, res) => {
    const { formula } = getMaterial(db, identifier(req.params.id));
    res.json(await research(['polymorphs'], { formula }));
  });
  router.get('/candidates/:id/prototypes', async (req, res) => {
    const candidate = getCandidate(db, identifier(req.params.id));
    if (candidate.origin !== 'generated') throw new HttpError(400, 'Select a generated candidate');
    const templates = candidate.evidence?.templates ?? [];
    res.json(await research(['prototypes'], { formula: candidate.formula, templates }));
  });
  router.get('/validation-queue', (req, res) => {
    res.json(db.prepare(`SELECT q.*, c.job_id, c.formula, c.prediction, c.uncertainty, c.rank, c.origin, c.evidence, j.model_version
      FROM validation_queue q JOIN candidates c ON c.id = q.candidate_id
      JOIN discovery_jobs j ON j.id = c.job_id ORDER BY q.candidate_id DESC`).all().map(({ evidence, ...row }) => ({
      ...row, stability: parseJson(evidence)?.stability_estimate ?? null,
    })));
  });
  router.post('/validation-queue', (req, res) => {
    const { candidate_id, prototype = '' } = req.body ?? {};
    const candidate = getCandidate(db, identifier(candidate_id));
    if (typeof prototype !== 'string' || (prototype && !candidate.evidence?.templates?.includes(prototype))) {
      throw new HttpError(400, 'Select a prototype associated with this candidate');
    }
    db.prepare('INSERT INTO validation_queue (candidate_id, prototype) VALUES (?, ?) ON CONFLICT DO NOTHING')
      .run(candidate.id, prototype);
    res.status(201).json({ candidate_id: candidate.id, prototype });
  });
  router.put('/validation-queue/:id', (req, res) => {
    const { method, band_gap, ehull, reference } = req.body ?? {};
    const numeric = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
    if (!['DFT', 'Experiment'].includes(method) || typeof reference !== 'string' || !reference.trim()
      || reference.length > 1000 || (band_gap !== null && !numeric(band_gap))
      || (ehull !== null && !numeric(ehull)) || (band_gap === null && ehull === null)) {
      throw new HttpError(400, 'Provide a method, source reference, and at least one non-negative result');
    }
    const updated = db.prepare(`UPDATE validation_queue SET method = ?, band_gap = ?, ehull = ?, reference = ?
      WHERE id = ?`).run(method, band_gap, ehull, reference.trim(), identifier(req.params.id));
    if (!updated.changes) throw new HttpError(404, 'Validation item not found');
    res.json({ saved: true });
  });
  return router;
}
