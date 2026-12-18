import { useLayoutEffect, useRef, useState } from 'react'
import './estimate-photo-viewer.css'

const icons = {
  close: 'M6 6l12 12M6 18L18 6',
  previous: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  minus: 'M5 12h14',
  plus: 'M5 12h14M12 5v14'
}

function Control({ icon, label, ...props }) {
  return (
    <button type="button" aria-label={label} title={label} {...props}>
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={icons[icon]} />
      </svg>
    </button>
  )
}

export default function EstimatePhotoViewer({ photos, initialIndex, name, onClose }) {
  const dialog = useRef(null)
  const stage = useRef(null)
  const gesture = useRef(null)
  const [index, setIndex] = useState(initialIndex)
  const [zoom, setZoom] = useState(1)
  const [ratio, setRatio] = useState(null)
  const multiple = photos.length > 1

  useLayoutEffect(() => {
    const viewer = dialog.current
    const trigger = document.activeElement
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    viewer.showModal()
    return () => {
      viewer.close()
      document.body.style.overflow = overflow
      trigger?.focus({ preventScroll: true })
    }
  }, [])

  useLayoutEffect(() => {
    const el = stage.current
    el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2
    el.scrollTop = (el.scrollHeight - el.clientHeight) / 2
  }, [zoom, ratio])

  function move(step) {
    if (!multiple) return
    setZoom(1)
    setRatio(null)
    setIndex(current => (current + step + photos.length) % photos.length)
  }

  function handleKey(event) {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (event.key === 'ArrowLeft') move(-1)
    else if (event.key === 'ArrowRight') move(1)
    else if (event.key === '0') setZoom(1)
    else if (event.key === '-' && ratio) setZoom(z => Math.max(1, z - 0.5))
    else if (['+', '='].includes(event.key) && ratio) setZoom(z => Math.min(4, z + 0.5))
    else return
    event.preventDefault()
  }

  function startGesture(event) {
    if (!event.isPrimary || event.button !== 0) {
      gesture.current = null
      return
    }
    const el = stage.current
    gesture.current = { x: event.clientX, y: event.clientY, left: el.scrollLeft, top: el.scrollTop }
    if (zoom > 1) el.setPointerCapture(event.pointerId)
  }

  function drag(event) {
    const start = gesture.current
    if (!start || zoom === 1) return
    stage.current.scrollLeft = start.left + start.x - event.clientX
    stage.current.scrollTop = start.top + start.y - event.clientY
  }

  function endGesture(event) {
    const start = gesture.current
    gesture.current = null
    if (!start || zoom > 1) return
    const dx = event.clientX - start.x
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(event.clientY - start.y) * 1.5) {
      move(dx < 0 ? 1 : -1)
    }
  }

  return (
    <dialog ref={dialog} className="damage-viewer" aria-label={`Damage photos for ${name || 'estimate'}`}
      onCancel={event => { event.preventDefault(); onClose() }} onKeyDown={handleKey}
      onClick={event => { if (event.target === event.currentTarget || (event.target === stage.current && zoom === 1)) onClose() }}>
      <div className="damage-toolbar">
        <span aria-live="polite">Photo {index + 1} of {photos.length}</span>
        <Control icon="close" label="Close damage photo viewer" onClick={onClose} />
      </div>
      <div className="damage-stage" ref={stage} data-zoomed={zoom > 1}
        onPointerDown={startGesture} onPointerMove={drag} onPointerUp={endGesture}
        onPointerCancel={() => { gesture.current = null }}
        onDoubleClick={() => { if (ratio) setZoom(zoom === 1 ? 2 : 1) }}>
        {ratio === null && <span role="status">Loading photo…</span>}
        {ratio === 0 ? <span role="status">This photo couldn’t be loaded.</span> : (
          <img key={index} src={photos[index]} alt={`Damage photo ${index + 1}`} draggable="false"
            style={{ '--ratio': ratio || 1, '--zoom': zoom, visibility: ratio ? 'visible' : 'hidden' }}
            onLoad={({ currentTarget: img }) => setRatio(img.naturalWidth / img.naturalHeight)}
            onError={() => setRatio(0)} />
        )}
      </div>
      <div className="damage-controls">
        {multiple && <Control className="damage-prev" icon="previous" label="Previous damage photo" onClick={() => move(-1)} />}
        <div className="damage-zoom">
          <Control icon="minus" label="Zoom out" disabled={zoom === 1} onClick={() => setZoom(zoom - 0.5)} />
          <button type="button" aria-label="Fit photo to window" title="Fit photo to window"
            onClick={() => setZoom(1)}>{zoom === 1 ? 'Fit' : `${zoom * 100}%`}</button>
          <Control icon="plus" label="Zoom in" disabled={!ratio || zoom === 4} onClick={() => setZoom(zoom + 0.5)} />
        </div>
        {multiple && <Control className="damage-next" icon="next" label="Next damage photo" onClick={() => move(1)} />}
      </div>
    </dialog>
  )
}
