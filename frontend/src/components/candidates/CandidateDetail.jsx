import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../services/api.js';
import CrystalEntries from '../materials/CrystalEntries.jsx';
import CandidateEvidence from './CandidateEvidence.jsx';
import { ErrorMessage, Badge } from '../common/Feedback.jsx';
import { fmt, prettyFormula } from '../../utils/format.js';

const TONE = { pass: 'good', warn: 'warn', fail: 'bad', not_assessed: 'neutral' };

export default function CandidateDetail({ candidate, modelVersion }) {
  const [queue, setQueue] = useState({ pending: false, saved: false, error: null });
  if (!candidate) return <p className="muted">Select a candidate to see validation and explanation.</p>;
  const { validation, explanation } = candidate;
  const enqueue = async (prototype = '') => {
    setQueue({ pending: true, saved: false, error: null });
    try {
      await api('/validation-queue', { method: 'POST', body: { candidate_id: candidate.id, prototype } });
      setQueue({ pending: false, saved: true, error: null });
    } catch (error) {
      setQueue({ pending: false, saved: false, error });
    }
  };
  return (
    <div className="card">
      <h3>{prettyFormula(candidate.formula)} <small className="muted">({candidate.origin})</small></h3>
      <p>{fmt(candidate.prediction)} eV ± {fmt(candidate.uncertainty)} · score {fmt(candidate.score, 3)}</p>

      <CandidateEvidence candidate={candidate} modelVersion={modelVersion} />
      <p><button type="button" disabled={queue.pending} onClick={() => enqueue()}>Add to validation queue</button>
        {queue.saved && <> · <Link to="/validation">View queued candidate</Link></>}
      </p>
      <ErrorMessage error={queue.error} />
      {candidate.origin === 'generated' && <CrystalEntries candidateId={candidate.id} onQueue={enqueue} />}
      <h4>Validation layers</h4>
      <ul className="plain">
        {validation?.layers?.map((l) => (
          <li key={l.layer}>
            <Badge tone={TONE[l.status]}>{l.status.replace('_', ' ')}</Badge> <strong>{l.layer.replace('_', ' ')}</strong>
            <ul>{l.checks.map((c) => <li key={c.name} className="muted">{c.ok === false ? '✗' : c.ok ? '✓' : '·'} {c.name}: {c.detail}</li>)}</ul>
          </li>
        ))}
      </ul>

      {explanation ? (
        <>
          <h4>Why this candidate</h4>
          <p className="muted">Features the model relies on most for this composition:</p>
          <ul>{explanation.top_features.map((f) => (
            <li key={f.feature}><code>{f.feature}</code> = {fmt(f.value, 3)} (z = {f.z_score}, importance {fmt(f.importance, 3)})</li>
          ))}</ul>
          {candidate.origin === 'known' && <><p className="muted">Most similar known materials:</p>
          <ul>{explanation.similar_known_materials.map((m) => (
            <li key={m.formula}>{prettyFormula(m.formula)} — {fmt(m.band_gap)} eV (distance {m.distance})</li>
          ))}</ul>
          </>}
          <p className="muted small">{explanation.disclaimer}</p>
        </>
      ) : <p className="muted small">Explanations are generated for the top-ranked candidates only.</p>}
    </div>
  );
}
