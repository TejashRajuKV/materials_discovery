import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ErrorMessage, Spinner } from '../components/common/Feedback.jsx';
import { useAsync } from '../hooks/useAsync.js';
import { api } from '../services/api.js';
import { fmt } from '../utils/format.js';

function recommend(rows) {
  const pending = rows.filter((row) => !row.method && row.origin === 'generated')
    .sort((a, b) => (1 / b.rank + Math.log1p(b.uncertainty)) - (1 / a.rank + Math.log1p(a.uncertainty)));
  const seen = new Set();
  return pending.filter(({ formula }) => {
    const system = [...new Set(formula.match(/[A-Z][a-z]?/g))].sort().join('-');
    if (seen.has(system)) return false;
    seen.add(system);
    return true;
  }).slice(0, 5);
}

function ResultForm({ item, reload }) {
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const submit = async (event) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const number = (key) => values.get(key) === '' ? null : Number(values.get(key));
    setBusy(true);
    setError(null);
    try {
      await api(`/validation-queue/${item.id}`, { method: 'PUT', body: {
        method: values.get('method'), reference: values.get('reference'),
        band_gap: number('band_gap'), ehull: number('ehull'),
      } });
      reload();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="form" onSubmit={submit}>
      <div className="row">
        <label>Method <select name="method" defaultValue={item.method ?? 'DFT'}><option>DFT</option><option>Experiment</option></select></label>
        <label>Band gap (eV) <input name="band_gap" type="number" min="0" step="any" defaultValue={item.band_gap ?? ''} /></label>
        <label>Hull energy (eV/atom) <input name="ehull" type="number" min="0" step="any" defaultValue={item.ehull ?? ''} /></label>
      </div>
      <label>Result reference <input name="reference" required maxLength={1000} defaultValue={item.reference ?? ''} /></label>
      <ErrorMessage error={error} />
      <button disabled={busy}>Save result</button>
    </form>
  );
}

export default function ValidationQueue() {
  const { data, error, loading, reload } = useAsync((signal) => api('/validation-queue', { signal }));
  const recommended = recommend(data ?? []);
  return (
    <>
      <h1>Validation queue</h1>
      {loading && <Spinner />}
      <ErrorMessage error={error} />
      {data?.length === 0 && <p>Open a discovery candidate and add it to the queue.</p>}
      {recommended.length > 0 && <section className="card">
        <h2>Suggested next batch</h2>
        <p className="muted">Prioritizes discovery rank and model uncertainty, with one candidate per chemical system.</p>
        <ol>{recommended.map((item) => <li key={item.id}><a href={`#validation-${item.id}`}>{item.formula}{item.prototype && ` · ${item.prototype}`}</a></li>)}</ol>
      </section>}
      {data?.map((item) => <section className="card" id={`validation-${item.id}`} key={item.id}>
        <h2>{item.formula}{item.prototype && ` · ${item.prototype}`}</h2>
        <p className="muted"><Link to={`/discovery/${item.job_id}`}>Discovery run #{item.job_id}</Link>
          {item.model_version && ` · Model ${item.model_version}`}
        </p>
        <p>{fmt(item.prediction)} eV at screening{item.band_gap != null && ` · ${fmt(item.band_gap)} eV from ${item.method} · absolute difference ${fmt(Math.abs(item.band_gap - item.prediction))} eV`}</p>
        {item.stability && <p>Estimated hull energy {fmt(item.stability.value, 3)} eV/atom
          {item.ehull != null && ` · ${fmt(item.ehull, 3)} eV/atom from ${item.method} · absolute difference ${fmt(Math.abs(item.ehull - item.stability.value), 3)} eV/atom`}</p>}
        <ResultForm key={JSON.stringify(item)} item={item} reload={reload} />
      </section>)}
    </>
  );
}
