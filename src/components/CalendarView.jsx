import { useState } from 'react'

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const dayLabel = new Intl.DateTimeFormat('en-US', { dateStyle: 'full', timeZone: 'UTC' })
const shopDate = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'America/New_York' })
const visiblePerDay = 5

function appointmentTime(value) {
  const raw = String(value || '').trim()
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i.exec(raw)
  if (!match) return { label: raw || 'Time pending', order: Infinity }
  let hour = Number(match[1])
  if (match[3]) hour = hour % 12 + (match[3].toUpperCase() === 'PM' ? 12 : 0)
  return { label: `${hour % 12 || 12}:${match[2]} ${hour >= 12 ? 'PM' : 'AM'}`, order: hour * 60 + Number(match[2]) }
}

function AppointmentButton({ booking, time, onSelect }) {
  const name = booking.name || booking.vehicle || 'Appointment'
  const status = (booking.status || 'new').replaceAll('_', ' ')
  return (
    <button type="button" className="schedule-entry" data-status={booking.status || 'new'}
      aria-label={`Open ${name}, ${time.label}, ${status}`}
      title={[name, time.label, booking.vehicle, booking.service, status].filter(Boolean).join(' · ')}
      onClick={() => onSelect(booking)}>
      <strong>{name}</strong>
      <span>{time.label}</span>
    </button>
  )
}

export default function CalendarView({ bookings, onSelect }) {
  const today = shopDate.format(new Date())
  const [month, setMonth] = useState(() => today.slice(0, 7))
  const [expanded, setExpanded] = useState(null)
  const first = new Date(month + '-01T12:00:00Z')
  const year = first.getUTCFullYear()
  const m = first.getUTCMonth()
  const monthLength = new Date(Date.UTC(year, m + 1, 0)).getUTCDate()
  const dayCount = Math.ceil((monthLength + first.getUTCDay()) / 7) * 7
  const groups = new Map()
  for (const booking of bookings) {
    const day = booking.appointment_date
    if (!groups.has(day)) groups.set(day, [])
    groups.get(day).push({ booking, time: appointmentTime(booking.appointment_time) })
  }
  for (const entries of groups.values()) {
    entries.sort((a, b) => a.time.order - b.time.order || (a.booking.name || '').localeCompare(b.booking.name || ''))
  }
  function showMonth(key) {
    setMonth(key)
    setExpanded(null)
  }
  function move(offset) {
    showMonth(new Date(Date.UTC(year, m + offset, 1)).toISOString().slice(0, 7))
  }

  return (
    <section className="shop-schedule" aria-label="Appointment calendar">
      <div className="schedule-toolbar">
        <h2 aria-live="polite">{monthLabel.format(first)}</h2>
        <div className="schedule-controls">
          <button onClick={() => move(-1)} aria-label="Previous month">Prev</button>
          <button onClick={() => showMonth(today.slice(0, 7))}>Today</button>
          <button onClick={() => move(1)} aria-label="Next month">Next</button>
        </div>
      </div>
      <div className="schedule-scroll" role="region" aria-label="Monthly schedule" tabIndex={0}>
        <div className="schedule-grid">
          {weekdays.map(label => <div key={label} className="schedule-weekday">{label}</div>)}
          {Array.from({ length: dayCount }, (_, index) => {
            const date = new Date(Date.UTC(year, m, 1 - first.getUTCDay() + index))
            const day = date.toISOString().slice(0, 10)
            const entries = groups.get(day) || []
            const isOpen = expanded === day
            return (
              <section key={day} className="schedule-day" aria-label={dayLabel.format(date)} data-outside={date.getUTCMonth() !== m}>
                <time dateTime={day} aria-current={day === today ? 'date' : undefined}>{date.getUTCDate()}</time>
                {entries.slice(0, isOpen ? entries.length : visiblePerDay).map(entry =>
                  <AppointmentButton key={entry.booking.id} {...entry} onSelect={onSelect} />)}
                {entries.length > visiblePerDay && <button className="schedule-more" aria-expanded={isOpen}
                  onClick={() => setExpanded(isOpen ? null : day)}>
                  {isOpen ? 'Show fewer' : `+${entries.length - visiblePerDay} more`}
                </button>}
              </section>
            )
          })}
        </div>
      </div>
    </section>
  )
}
