import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../../backend/server.js';
import { openDb } from '../../backend/database/connection.js';
import { failStaleJobs } from '../../backend/services/discoveryService.js';

const calls = { discover: 0 };
const fakeMl = {
  predict: async (formulas) => ({
    predictions: formulas.map((f) => (f === 'Xx9'
      ? { input: f, error: 'unsupported elements' }
      : { input: f, formula: f, property: 'band_gap', unit: 'eV', prediction: 2.5, uncertainty: 0.1, confidence: 'high', model_version: 'v1' })),
  }),
  discover: async ({ spec }) => {
    calls.discover += 1;
    if (spec.band_gap?.max === 99) throw new Error('boom');
    const cand = (formula, origin, rank) => ({
      formula, origin, rank, pareto_rank: 0, score: 0.9, prediction: 2, uncertainty: origin === 'known' ? 0 : 0.2,
      confidence: origin === 'known' ? 'recorded' : 'high',
      evidence: origin === 'generated' ? { templates: ['JVASP-42'] } : undefined,
      validation: { overall: 'pass', layers: [] }, explanation: rank === 1 ? { top_features: [] } : undefined,
    });
    return {
      spec, stats: { kept: 2 }, model_version: 'v1',
      known_matches: [cand('ZnS', 'known', 1)],
      novel_candidates: [cand('ZnSe', 'generated', 1), cand('CdS', 'generated', 2)],
    };
  },
  research: async ([command], payload) => ({ command, payload }),
  explain: async (formula) => ({ formula, top_features: [] }),
};

let server; let base; let db;
const json = (path, init) => fetch(base + path, init).then(async (r) => ({ status: r.status, body: await r.json() }));
const post = (path, body) => json(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const waitForJob = async (id) => {
  for (let i = 0; i < 50; i += 1) {
    const { body } = await json(`/api/discovery/${id}`);
    if (body.status !== 'running') return body;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('job did not finish');
};

before(async () => {
  db = openDb(':memory:');
  const ins = db.prepare('INSERT INTO materials (formula, band_gap, source, predicted_band_gap, uncertainty) VALUES (?, ?, ?, ?, ?)');
  [['NaCl', 5.0], ['MgO', 4.5], ['GaAs', 0], ['ZnS', 2.1], ['Mg_x', 1.0]].forEach(([f, g]) => ins.run(f, g, 'test', g, 0.1));
  server = createApp({ db, ml: fakeMl }).listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); db.close(); });

describe('materials', () => {
  it('filters, sorts and paginates', async () => {
    const { body } = await json('/api/materials?min_gap=2&sort=-band_gap&limit=2');
    assert.equal(body.total, 3);
    assert.deepEqual(body.items.map((m) => m.formula), ['NaCl', 'MgO']);
  });
  it('treats LIKE wildcards in search as literals', async () => {
    const { body } = await json('/api/materials?q=_');
    assert.deepEqual(body.items.map((m) => m.formula), ['Mg_x']);
  });
  it('validates query params and ids', async () => {
    assert.equal((await json('/api/materials?min_gap=abc')).status, 400);
    assert.equal((await json('/api/materials/abc')).status, 400);
    assert.equal((await json('/api/materials/9999')).status, 404);
  });
  it('reports stats', async () => {
    const { body } = await json('/api/materials/stats');
    assert.equal(body.count, 5);
    assert.ok(body.histogram.length > 0);
  });
});

describe('predict', () => {
  it('returns predictions, passes per-item errors through, and logs history', async () => {
    const { status, body } = await post('/api/predict', { formulas: ['ZnS', 'Xx9'] });
    assert.equal(status, 200);
    assert.equal(body.predictions[0].known_band_gap, 2.1);
    assert.ok(body.predictions[1].error);
    const hist = await json('/api/predict/history');
    assert.equal(hist.body.length, 1);
  });
  it('rejects malformed input', async () => {
    for (const bad of [{}, { formulas: [] }, { formulas: 'MgO' }, { formulas: ['Mg;DROP'] }, { formulas: [1] },
      { formulas: ['MgO'], property: 'hardness' }]) {
      assert.equal((await post('/api/predict', bad)).status, 400, JSON.stringify(bad));
    }
  });
});

describe('discovery', () => {
  it('runs a job to completion and stores ranked candidates', async () => {
    const { status, body } = await post('/api/discovery', { spec: { band_gap: { min: 1, max: 3 } } });
    assert.equal(status, 202);
    const job = await waitForJob(body.id);
    assert.equal(job.status, 'completed');
    assert.deepEqual(job.novel_candidates.map((c) => c.formula), ['ZnSe', 'CdS']);
    assert.equal(job.known_matches[0].origin, 'known');
    assert.ok(job.novel_candidates[0].explanation);
  });
  it('records failures', async () => {
    const { body } = await post('/api/discovery', { spec: { band_gap: { max: 99 } } });
    const job = await waitForJob(body.id);
    assert.equal(job.status, 'failed');
    assert.match(job.error, /boom/);
  });
  it('rejects invalid specs before starting a job', async () => {
    const before = calls.discover;
    for (const spec of [
      {}, { band_gap: { min: 3, max: 1 } }, { band_gap: { min: 'x' } }, { exclude_elements: ['fe'] },
      { max_ehull: -0.1 }, { dimensionality: ['4D-bulk'] }, { crystal_system: ['square'] },
      { formation_energy: { min: 1, max: 0 } }, { bulk_modulus: { min: 'stiff' } },
      { band_gap: { min: 1, max: 2 }, weights: { gap_distance: -1 } },
    ]) {
      assert.equal((await post('/api/discovery', { spec })).status, 400, JSON.stringify(spec));
    }
    assert.equal(calls.discover, before);
  });
  it('404s for unknown jobs and compares candidates', async () => {
    assert.equal((await json('/api/discovery/9999')).status, 404);
    const { body: list } = await json('/api/discovery');
    const full = await json(`/api/discovery/${list.find((j) => j.status === 'completed').id}`);
    const ids = [...full.body.known_matches, ...full.body.novel_candidates].slice(0, 2).map((c) => c.id);
    const cmp = await json(`/api/candidates/compare?ids=${ids.join(',')}`);
    assert.equal(cmp.body.length, 2);
    assert.equal((await json('/api/candidates/compare?ids=1')).status, 400);
  });
});

describe('misc', () => {
  it('serves models/experiments lists and a JSON 404', async () => {
    assert.deepEqual((await json('/api/models')).body, []);
    assert.deepEqual((await json('/api/experiments')).body, []);
    assert.equal((await json('/api/nope')).status, 404);
  });
  it('returns 400 for invalid JSON bodies', async () => {
    const r = await fetch(`${base}/api/predict`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad' });
    assert.equal(r.status, 400);
  });
});

describe('job recovery', () => {
  it('marks jobs left running by a stopped server as failed, and leaves finished ones alone', () => {
    const db = openDb(':memory:');
    db.prepare("INSERT INTO discovery_jobs (spec, status) VALUES ('{}', 'running')").run();
    db.prepare("INSERT INTO discovery_jobs (spec, status) VALUES ('{}', 'completed')").run();
    assert.equal(failStaleJobs(db), 1);
    const rows = db.prepare('SELECT status, error FROM discovery_jobs ORDER BY id').all();
    assert.equal(rows[0].status, 'failed');
    assert.match(rows[0].error, /server stopped/);
    assert.equal(rows[1].status, 'completed');
  });
});

describe('saved searches', () => {
  it('saves a valid spec, rejects an invalid one, runs it as a job, and deletes it', async () => {
    const bad = await post('/api/searches', { name: 'bad', spec: { band_gap: { min: 3, max: 1 } } });
    assert.equal(bad.status, 400);
    const noName = await post('/api/searches', { name: '  ', spec: { band_gap: { min: 1, max: 2 } } });
    assert.equal(noName.status, 400);

    const created = await post('/api/searches', { name: 'wide gap', spec: { band_gap: { min: 2, max: 3 } } });
    assert.equal(created.status, 201);
    assert.deepEqual(created.body.spec, { band_gap: { min: 2, max: 3 } });

    const listed = await json('/api/searches');
    assert.ok(listed.body.some((x) => x.id === created.body.id && x.name === 'wide gap'));

    const before = calls.discover;
    const run = await post(`/api/searches/${created.body.id}/run`, {});
    assert.equal(run.status, 202);
    assert.equal(calls.discover, before + 1);
    const job = await waitForJob(run.body.id);
    assert.equal(job.status, 'completed');

    assert.equal((await fetch(`${base}/api/searches/${created.body.id}`, { method: 'DELETE' })).status, 204);
    assert.equal((await post(`/api/searches/${created.body.id}/run`, {})).status, 404);
  });
});


describe('discovery research', () => {
  it('keeps candidate evidence and records a prototype validation result once', async () => {
    const started = await post('/api/discovery', { spec: { band_gap: { target: 2 }, rank_property: 'bulk_modulus' } });
    const job = await waitForJob(started.body.id);
    const candidate = job.novel_candidates[0];
    assert.deepEqual(candidate.evidence.templates, ['JVASP-42']);
    const prototype = await json(`/api/candidates/${candidate.id}/prototypes`);
    assert.deepEqual(prototype.body.payload.templates, ['JVASP-42']);
    const item = { candidate_id: candidate.id, prototype: 'JVASP-42' };
    assert.equal((await post('/api/validation-queue', item)).status, 201);
    assert.equal((await post('/api/validation-queue', item)).status, 201);
    const queued = (await json('/api/validation-queue')).body.filter((row) => row.candidate_id === candidate.id);
    assert.equal(queued.length, 1);
    const result = { method: 'DFT', band_gap: 2.4, ehull: null, reference: 'calculation run 1' };
    assert.equal((await json(`/api/validation-queue/${queued[0].id}`, {
      method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(result),
    })).status, 200);
    const updated = (await json('/api/validation-queue')).body.find((row) => row.id === queued[0].id);
    assert.equal(updated.band_gap, 2.4);
    assert.equal(updated.prediction, 2);
  });
});
