const shapes = {
  brand: 'M4 5h16M4 12h10M4 19h6',
  projects: 'M3 7h6l2 2h10v10H3z',
  board: 'M3 5h18v14H3zM9 5v14m6-14v14',
  arrow: 'M5 12h14m-6-6 6 6-6 6',
  plus: 'M12 5v14M5 12h14',
  grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  list: 'M4 6h16M4 12h16M4 18h16',
  edit: 'm4 16 12-12 4 4L8 20H4zM14 6l4 4',
  close: 'm6 6 12 12M18 6 6 18',
} as const;

export function WorkspaceIcon({ name }: { name: keyof typeof shapes }) {
  return <svg className="workspace-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth={name === 'brand' ? 2.8 : 1.7} strokeLinecap="round" strokeLinejoin="round">
    <path d={shapes[name]} />
  </svg>;
}
