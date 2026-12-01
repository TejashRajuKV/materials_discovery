import { HttpError } from '../utils/helpers.js';
import { config } from '../config/config.js';

const FORMULA_RE = /^[A-Za-z0-9().\s]{1,60}$/;

const PREDICT_PROPERTIES = ['band_gap', 'formation_energy', 'bulk_modulus'];

export function validatePredictBody(req, res, next) {
  const { formulas, property = 'band_gap' } = req.body ?? {};
  if (!PREDICT_PROPERTIES.includes(property)) {
    return next(new HttpError(400, `property must be one of: ${PREDICT_PROPERTIES.join(', ')}`));
  }
  if (!Array.isArray(formulas) || formulas.length === 0) {
    return next(new HttpError(400, '`formulas` must be a non-empty array of strings'));
  }
  if (formulas.length > config.maxFormulasPerRequest) {
    return next(new HttpError(400, `at most ${config.maxFormulasPerRequest} formulas per request`));
  }
  if (!formulas.every((f) => typeof f === 'string' && FORMULA_RE.test(f.trim()))) {
    return next(new HttpError(400, 'each formula must be a string of letters, digits, parentheses and dots (max 60 chars)'));
  }
  req.body.formulas = formulas.map((f) => f.trim());
  next();
}

const DIMENSIONALITY = ['3D-bulk', '2D-bulk', '1D-bulk', '0D-bulk', 'intercalated ion', 'intercalated molecule'];
const CRYSTAL_SYSTEMS = ['triclinic', 'monoclinic', 'orthorhombic', 'tetragonal', 'trigonal', 'hexagonal', 'cubic'];

/** Error message for an invalid discovery spec, or null when it is valid. */
export function specError(spec) {
  let error = null;
  validateDiscoveryBody({ body: { spec } }, null, (err) => { error = err ?? null; });
  return error ? error.message : null;
}

export function validateDiscoveryBody(req, res, next) {
  const { spec } = req.body ?? {};
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return next(new HttpError(400, '`spec` must be an object describing the requirements'));
  }
  const bad = [...(spec.include_elements ?? []), ...(spec.exclude_elements ?? [])]
    .some((e) => typeof e !== 'string' || !/^[A-Z][a-z]?$/.test(e));
  if (bad) return next(new HttpError(400, 'element lists must contain element symbols such as "Fe"'));

  const band = spec.band_gap ?? {};
  const given = ['min', 'max', 'target'].filter((k) => band[k] !== undefined && band[k] !== '' && band[k] !== null);
  if (given.some((k) => !Number.isFinite(Number(band[k])))) {
    return next(new HttpError(400, 'band_gap min/max/target must be numbers'));
  }
  if (given.includes('min') && given.includes('max') && Number(band.min) > Number(band.max)) {
    return next(new HttpError(400, 'band_gap.min must not exceed band_gap.max'));
  }
  const hasElementRule = spec.include_elements?.length || spec.exclude_elements?.length || spec.max_elements;
  const listOf = (value) => (value === undefined || value === null || value === '' ? [] : [].concat(value));
  const badLabel = (values, allowed) => listOf(values).some((v) => !allowed.includes(v));
  if (badLabel(spec.dimensionality, DIMENSIONALITY)) {
    return next(new HttpError(400, `dimensionality must be one of: ${DIMENSIONALITY.join(', ')}`));
  }
  if (badLabel(spec.crystal_system, CRYSTAL_SYSTEMS)) {
    return next(new HttpError(400, `crystal_system must be one of: ${CRYSTAL_SYSTEMS.join(', ')}`));
  }
  const hasStructureRule = listOf(spec.dimensionality).length > 0 || listOf(spec.crystal_system).length > 0;
  const objective = spec.rank_property;
  if (objective && !['formation_energy', 'bulk_modulus'].includes(objective)) {
    return next(new HttpError(400, 'rank_property must be formation_energy or bulk_modulus'));
  }
  if (spec.weights !== undefined && spec.weights !== null) {
    const weights = spec.weights;
    if (typeof weights !== 'object' || Array.isArray(weights)
      || Object.keys(weights).some((key) => !['gap_distance', 'uncertainty', objective].includes(key))
      || Object.values(weights).some((v) => !Number.isFinite(Number(v)) || Number(v) < 0)
      || Object.values(weights).reduce((sum, v) => sum + Number(v), 0) <= 0) {
      return next(new HttpError(400, 'weights must be an object of non-negative numbers, not all zero'));
    }
  }
  let hasRangeRule = false;
  for (const prop of ['formation_energy', 'bulk_modulus']) {
    const bounds = spec[prop];
    if (bounds === undefined || bounds === null) continue;
    if (typeof bounds !== 'object' || Array.isArray(bounds)) {
      return next(new HttpError(400, `${prop} must be an object with optional min and max`));
    }
    const given = ['min', 'max'].filter((k) => bounds[k] !== undefined && bounds[k] !== '' && bounds[k] !== null);
    if (given.some((k) => !Number.isFinite(Number(bounds[k])))) {
      return next(new HttpError(400, `${prop} min and max must be numbers`));
    }
    if (given.length === 2 && Number(bounds.min) > Number(bounds.max)) {
      return next(new HttpError(400, `${prop}.min must not exceed ${prop}.max`));
    }
    if (given.length) hasRangeRule = true;
  }
  const hasStabilityRule = spec.max_ehull !== undefined && spec.max_ehull !== null && spec.max_ehull !== '';
  if (hasStabilityRule && (!Number.isFinite(Number(spec.max_ehull)) || Number(spec.max_ehull) < 0)) {
    return next(new HttpError(400, 'max_ehull must be a non-negative number (eV/atom)'));
  }
  if (!given.length && !hasElementRule && !hasStabilityRule && !hasStructureRule && !hasRangeRule) {
    return next(new HttpError(400, 'specify at least one requirement (band gap range/target, an element rule, max_ehull, or a structure rule)'));
  }
  next();
}
