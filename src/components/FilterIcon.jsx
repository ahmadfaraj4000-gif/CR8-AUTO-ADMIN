const paths = {
  All: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  Scheduled: 'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z M7 3v4m10-4v4M3 10h18M9 15l2 2 4-4',
  'In shop': 'M3 21V8l9-5 9 5v13M7 21V11h10v10M7 15h10M7 19h10',
  'Picked up': 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0Z M7.5 12l3 3 6-6',
  Past: 'M3 10a9 9 0 1 1 2 8M3 5v5h5M12 7v5l3 2',
  Active: 'M3 13l3-9h12l3 9v7H3z M3 13h5l2 3h4l2-3h5',
  Archived: 'M3 4h18v4H3z M5 8v12h14V8M10 12h4'
}

export default function FilterIcon({ name }) {
  return <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
    <path d={paths[name]} />
  </svg>
}
