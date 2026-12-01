import { Router } from 'express';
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
  return router;
}
