import { useId, useState } from 'react'

export default function RecordActions({ label, onOpen, children }) {
  const [expanded, setExpanded] = useState(false)
  const panelId = useId()

  return (
    <div className="record-actions">
      <button className="primary-btn small" onClick={onOpen}>{label}</button>
      <button className="ghost-btn small" aria-expanded={expanded} aria-controls={panelId}
        onClick={() => setExpanded(!expanded)}>More actions</button>
      <div className="record-tools" id={panelId} hidden={!expanded}>
        {children}
      </div>
    </div>
  )
}
