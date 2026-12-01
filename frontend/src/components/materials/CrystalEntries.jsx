import { useState } from 'react';
import { ErrorMessage, Spinner } from '../common/Feedback.jsx';
import { api } from '../../services/api.js';
import { fmt } from '../../utils/format.js';
import { CrystalCell } from './StructureViewer.jsx';

export default function CrystalEntries({ materialId, candidateId, onQueue }) {
  const prototype = candidateId != null;
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [selected, setSelected] = useState(0);
  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await api(prototype ? `/candidates/${candidateId}/prototypes` : `/materials/${materialId}/polymorphs`));
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  };
  const entry = data?.entries[selected];

  return (
    <section>
      <h4>{prototype ? 'Crystal prototypes' : 'Polymorph comparison'}</h4>
      {!data && !loading && <button type="button" onClick={load}>{prototype ? 'Propose crystal structures' : 'Load polymorphs'}</button>}
      {loading && <Spinner />}
      {error && <ErrorMessage error={error} />}
      {data?.entries.length === 0 && <p className="muted">No compatible crystal structure files were found.</p>}
      {data?.entries.length > 0 && (
        <>
          <p className="muted">{prototype ? 'Unrelaxed templates. Validate geometry and properties before using them.' : `Recorded band gaps use ${data.method}.`}</p>
          <table>
            <thead><tr><th>Structure</th>{prototype ? <th>Parent formula</th> : <><th>Space group</th><th>Gap (eV)</th><th>Hull energy (eV/atom)</th></>}</tr></thead>
            <tbody>{data.entries.map((row, index) => (
              <tr key={row.jid ?? row.template}>
                <td><button type="button" aria-pressed={selected === index} onClick={() => setSelected(index)}>{row.jid ?? row.template}</button></td>
                {prototype ? <td>{row.template_formula}</td> : <><td>{row.space_group ?? '—'}</td><td>{fmt(row.band_gap)}</td><td>{fmt(row.ehull, 3)}</td></>}
              </tr>
            ))}</tbody>
          </table>
          {entry?.structure && <CrystalCell key={entry.jid ?? entry.template} structure={entry.structure} hypothetical={prototype} />}
          {entry?.cif && (
            <p>
              <a download={`${entry.structure.formula}-${entry.template}.cif`} href={`data:chemical/x-cif;charset=utf-8,${encodeURIComponent(entry.cif)}`}>Download CIF</a>
              {' · '}<button type="button" onClick={() => onQueue(entry.template)}>Queue this prototype</button>
            </p>
          )}
        </>
      )}
    </section>
  );
}
