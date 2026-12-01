import { Router } from 'express';
import { getCandidate } from '../services/discoveryService.js';
import { getMaterial } from '../services/materialService.js';
import { runMl } from '../services/pythonService.js';
import { HttpError } from '../utils/helpers.js';

function identifier(value) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(400, 'Expected a positive integer ID');
  return id;
}

export default function researchRoutes(db, ml) {
  const router = Router();
  const research = ml.research ?? runMl;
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
  return router;
}
