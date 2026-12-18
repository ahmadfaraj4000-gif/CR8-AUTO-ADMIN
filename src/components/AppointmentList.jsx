import { couponValue } from '../lib/couponValue'
import { useState } from 'react'
import { removeAppointments, finishRecordPhotoCleanup } from '../lib/recordDeletion'
import { appointmentStage } from '../lib/appointmentStage'
function phoneLink(phone) {
  if (!phone) return null
  const cleaned = phone.replace(/[^\d+]/g, '')
  return `tel:${cleaned}`
}

function smsLink(phone) {
  if (!phone) return null
  const cleaned = phone.replace(/[^\d+]/g, '')
  return `sms:${cleaned}`
}

export default function AppointmentList({
  bookings, cleanup, onRemoved,
  onSelect,
  onDroppedOff,
  onPickedUp
}) {
  const [checked, setChecked] = useState([])
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const selected = bookings.filter(b => checked.includes(b.id))

  async function removeSelected() {
    if (!selected.length || busy) return
    if (!window.confirm(`Permanently delete ${selected.length} selected past appointment(s) and their uploaded photos? Customer contact and vehicle information will be kept. This cannot be undone.`)) return
    setBusy(true)
    setNotice('')
    try {
      const count = await removeAppointments(selected.map(b => b.id))
      setChecked([])
      await onRemoved()
      setNotice(`Removed ${count} appointment(s). Customer information was kept.`)
      try {
        await finishRecordPhotoCleanup()
      } catch {
        setNotice('Appointments removed. Photo cleanup is queued for the next portal visit.')
      }
    } catch (error) {
      setNotice(error.message)
    } finally {
      setBusy(false)
    }
  }

  if (bookings.length === 0) {
    return (
      <div className="empty-command-card">
        <h3>{notice || "No appointments here."}</h3>
        <p>This view is clean. Check another tab or add a new appointment.</p>
      </div>
    )
  }

  return (
    <div className="command-list">
      {cleanup && <div className="past-tools">
        <label><input type="checkbox" disabled={busy} checked={selected.length === bookings.length}
          onChange={event => setChecked(event.target.checked ? bookings.map(b => b.id) : [])} /> Select all shown ({bookings.length})</label>
        <button className="delete-btn" disabled={!selected.length || busy} onClick={removeSelected}>
          {busy ? 'Deleting…' : `Delete selected (${selected.length})`}
        </button>
        <span>Customer contact and vehicle information will be kept.</span>
      </div>}
      {notice && <p role="status">{notice}</p>}
      {bookings.map((booking) => {
        const stage = appointmentStage(booking)

        return (
          <article key={booking.id} className={`command-card status-border-${booking.status || 'new'}`}>
            <div className="command-main">
              {cleanup && <input type="checkbox" className="past-select" disabled={busy}
                aria-label={`Select ${booking.name} on ${booking.appointment_date} at ${booking.appointment_time}`}
                checked={checked.includes(booking.id)}
                onChange={event => setChecked(event.target.checked ? [...checked, booking.id] : checked.filter(id => id !== booking.id))} />}
              <div className="command-date">
                <strong>{booking.appointment_date || 'No appt date'}</strong>
                <span>{booking.appointment_time || 'No time'}</span>
              </div>

              <div className="command-info">
                <div className="command-topline">
                  <h3>{booking.name || 'Unnamed Customer'}</h3>

                  <span className={`urgency-pill urgency-${booking.status || 'new'}`}>
                    {stage}
                  </span>
                </div>

                {booking.coupon_code && <span className="coupon-badge">{couponValue(booking.coupon_type, booking.coupon_amount)} off · Coupon {booking.coupon_code}{booking.coupon_estimate_id && ' · Estimate linked'}</span>}
                <div className="command-subline">
                  <span>{booking.vehicle || 'Vehicle not listed'}</span>
                  <span>•</span>
                  <span>{booking.service || 'Service not listed'}</span>
                </div>

                <div className="command-subline muted">
                  {booking.phone && <><a href={phoneLink(booking.phone)}>{booking.phone}</a><a href={smsLink(booking.phone)}>Text</a></>}
                </div>
                {(booking.dropoff_date || booking.pickup_date) && <div className="shop-tracking-row">
                  {booking.dropoff_date && <span>Drop-off · {booking.dropoff_date}</span>}
                  {booking.pickup_date && <span>Pickup · {booking.pickup_date}</span>}
                </div>}
              </div>
            </div>

            <div className="record-actions">
              {stage === 'Scheduled' && <button className="primary-btn small" onClick={() => onDroppedOff(booking.id)}>In shop</button>}
              {stage === 'In shop' && <button className="primary-btn small" onClick={() => onPickedUp(booking.id)}>Picked up</button>}
              <button className="ghost-btn small" onClick={() => onSelect(booking)}>Review appointment</button>
            </div>
          </article>
        )
      })}
    </div>
  )
}