import { useState } from 'react';
import { ErrorMessage, Spinner } from '../common/Feedback.jsx';
import { api } from '../../services/api.js';

export default function ShortlistBenchmark() {
  const [report, setReport] = useState(null);
  const [error, setError] = useState(null);
  const [running, setRunning] = useState(false);
  const run = async () => {
    setError(null);
    setRunning(true);
    try {
      setReport(await api('/shortlist-benchmark'));
    } catch (err) {
      setError(err);
    } finally {
      setRunning(false);
    }
  };
  return (
    <section className="card">
      <h2>Top-10 shortlist benchmark</h2>
      <p>Find out how many candidates in each predicted shortlist meet the target using recorded band gaps.</p>
      <button onClick={run} disabled={running}>Run benchmark</button>
      {running && <Spinner label="Scoring held-out formulas…" />}
      <ErrorMessage error={error} />
      {report && <>
        <p className="muted">{report.dataset} Model {report.model_version}.</p>
        <table>
          <thead><tr><th>Chemistry</th><th>Target (eV)</th><th>Pool</th><th>Eligible</th><th>Hits / returned</th><th>Precision</th></tr></thead>
          <tbody>{report.results.map((row) => <tr key={`${row.group}-${row.range.join('-')}`}>
            <td>{row.group}</td><td>{row.range.join('–')}</td><td>{row.pool_size}</td><td>{row.eligible}</td>
            <td>{row.hits} / {row.returned}</td><td>{row.precision == null ? '—' : `${(100 * row.precision).toFixed(0)}%`}</td>
          </tr>)}</tbody>
        </table>
      </>}
    </section>
  );
}
