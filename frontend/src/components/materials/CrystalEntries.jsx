import { useState } from 'react';
import { ErrorMessage, Spinner } from '../common/Feedback.jsx';
import { api } from '../../services/api.js';
import { fmt } from '../../utils/format.js';
import { CrystalCell } from './StructureViewer.jsx';

export default function CrystalEntries({ materialId }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [selected, setSelected] = useState(0);
  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await api(`/materials/${materialId}/polymorphs`));
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  };
  const entry = data?.entries[selected];

  return (
    <section>
      <h4>Polymorph comparison</h4>
      {!data && !loading && <button type="button" onClick={load}>Load polymorphs</button>}
      {loading && <Spinner />}
      {error && <ErrorMessage error={error} />}
      {data?.entries.length === 0 && <p className="muted">No compatible crystal structure files were found.</p>}
      {data?.entries.length > 0 && (
        <>
          <p className="muted">Recorded band gaps use {data.method}.</p>
          <table>
            <thead><tr><th>Structure</th><th>Space group</th><th>Gap (eV)</th><th>Hull energy (eV/atom)</th></tr></thead>
            <tbody>{data.entries.map((row, index) => (
              <tr key={row.jid}>
                <td><button type="button" aria-pressed={selected === index} onClick={() => setSelected(index)}>{row.jid}</button></td>
                <td>{row.space_group ?? '—'}</td><td>{fmt(row.band_gap)}</td><td>{fmt(row.ehull, 3)}</td>
              </tr>
            ))}</tbody>
          </table>
          {entry?.structure && <CrystalCell key={entry.jid} structure={entry.structure} />}
        </>
      )}
    </section>
  );
}
