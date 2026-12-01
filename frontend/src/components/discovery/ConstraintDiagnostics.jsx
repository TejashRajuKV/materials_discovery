export default function ConstraintDiagnostics({ stats }) {
  const rows = stats.constraint_diagnostics ?? [];
  const empty = !stats.known_kept && !stats.generated_kept;
  if (!rows.length) return empty
    ? <p className="muted">No candidates passed. {stats.failed_validation > 0
      ? `${stats.failed_validation} failed validation after passing the constraints.`
      : 'The search reported no constraint failures for this pool.'}</p>
    : null;
  const best = rows.find((row) => row.recoverable > 0);
  return (
    <details className="card" open={empty || undefined}>
      <summary>{empty ? 'Why did this search return nothing?' : 'Constraint diagnostics'}</summary>
      {empty && (best
        ? <p>Removing <strong>{best.constraint}</strong> would recover {best.recoverable} candidates in this search pool.</p>
        : <p>Removing one constraint would recover no candidates in this search pool.</p>)}
      <table>
        <thead><tr><th>Constraint</th><th>Failed this check</th><th>Recovered if removed alone</th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.constraint}><td>{row.constraint}</td><td>{row.failed}</td><td>{row.recoverable}</td></tr>)}</tbody>
      </table>
      <p className="muted">A candidate can fail several checks. Recovery counts use the current search pool and validation rules.</p>
    </details>
  );
}
