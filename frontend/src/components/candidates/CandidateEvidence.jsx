import { fmt } from '../../utils/format.js';

const properties = { formation_energy: ['Formation energy', 'eV/atom'], bulk_modulus: ['Bulk modulus', 'GPa'] };

export default function CandidateEvidence({ candidate, modelVersion }) {
  const evidence = candidate.evidence ?? {};
  const generated = candidate.origin === 'generated';
  const stability = evidence.stability_estimate;
  const chemistry = evidence.chemistry;
  return (
    <section>
      <h4>Candidate evidence</h4>
      <dl>
        <dt>Band gap</dt>
        <dd>{fmt(candidate.prediction)} eV · {generated ? 'ML prediction' : evidence.source ?? 'Recorded dataset'}
          {generated && (evidence.model_version || modelVersion) && ` · model ${evidence.model_version || modelVersion}`}
          {evidence.source_id && ` · representative entry ${evidence.source_id}`}
          {!generated && evidence.source?.startsWith('JARVIS') && ' · median DFT value by formula'}
          {evidence.interval_low != null && ` · ${Math.round(evidence.interval_level * 100)}% prediction interval ${fmt(evidence.interval_low)}–${fmt(evidence.interval_high)} eV`}
        </dd>
        <dt>Energy above hull</dt>
        <dd>{stability
          ? `${fmt(stability.value, 3)} eV/atom · ML estimate · ${Math.round(stability.level * 100)}% interval ${fmt(stability.lower, 3)}–${fmt(stability.upper, 3)} eV/atom · ${Math.round(stability.held_out_coverage * 100)}% coverage on held-out chemical systems`
          : evidence.ehull != null ? `${fmt(evidence.ehull, 3)} eV/atom · database DFT · ${evidence.stability_id ?? 'JARVIS'}` : 'Pending assessment'}
        </dd>
        {Object.entries(candidate.properties ?? {}).map(([name, entry]) => {
          const [label, unit] = properties[name] ?? [name, ''];
          return <div key={name}>
            <dt>{label}</dt>
            <dd>{fmt(entry.value, 3)} {unit} · {entry.source === 'predicted' ? 'ML prediction' : 'Database DFT'}
              {entry.source_id && ` · ${entry.source_id}`}
              {entry.model_version && ` · model ${entry.model_version}`}
              {entry.interval_low != null && ` · interval ${fmt(entry.interval_low, 3)}–${fmt(entry.interval_high, 3)} ${unit}`}
            </dd>
          </div>;
        })}
        <dt>Why it ranked here</dt>
        <dd>Rank {candidate.rank} · Pareto front {candidate.pareto_rank}
          {evidence.objectives && ` · ${fmt(evidence.objectives.gap_distance)} eV from the target · ${fmt(candidate.uncertainty)} eV model spread`}
          {evidence.two_objective_rank != null && ` · rank ${evidence.two_objective_rank} with gap and uncertainty alone (default weights)`}
        </dd>
      </dl>
      {chemistry && <>
        <h4>Training chemistry</h4>
        {chemistry.unfamiliar_chemistry && <p><strong>Unfamiliar chemistry.</strong> {chemistry.distant_from_training
          ? 'This composition is farther from its closest neighbors than most sampled training entries.'
          : 'The closest training entries use different sets of elements.'}</p>}
        <p className="muted">Mean standardized feature distance {fmt(chemistry.mean_neighbor_distance, 3)}{chemistry.distance_reference != null && ` · training 95th percentile ${fmt(chemistry.distance_reference, 3)}`}.</p>
        <ul>{chemistry.similar_known_materials.map((row) => <li key={row.formula}>{row.formula} · distance {fmt(row.distance, 3)}</li>)}</ul>
      </>}
    </section>
  );
}
