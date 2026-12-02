export function QuickAddForm({ label, submitLabel, value, onChange, submit, cancel, options, busy, problem }: {
  label: string; submitLabel: string; value: string; onChange: (value: string) => void; submit: () => void;
  cancel: () => void; options: () => void; busy: boolean; problem: string;
}) {
  return <form className="project-form board-quick-add" onSubmit={(event) => {
    event.preventDefault();
    if (!busy && value.trim()) submit();
  }} onKeyDown={(event) => {
    if (event.key === 'Escape' && !busy) { event.stopPropagation(); cancel(); }
  }}>
    <label>{label}<input autoFocus value={value} onChange={(event) => onChange(event.target.value)} maxLength={128} required readOnly={busy} /></label>
    {problem && <p className="workspace-problem" role="alert">{problem}</p>}
    <div className="project-actions">
      <button className="workspace-button workspace-button-primary" type="submit" disabled={busy || !value.trim()}>{submitLabel}</button>
      <button className="workspace-button" type="button" disabled={busy} onClick={cancel}>Cancel</button>
      <button className="workspace-button board-quick-options" type="button" disabled={busy} onClick={options}>More options</button>
    </div>
  </form>;
}
