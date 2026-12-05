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
  bookings,
  onSelect,
  onDroppedOff,
  onPickedUp
}) {
  if (bookings.length === 0) {
    return (
      <div className="empty-command-card">
        <h3>No appointments here.</h3>
        <p>This view is clean. Check another tab or add a new appointment.</p>
      </div>
    )
  }

  return (
    <div className="command-list">
      {bookings.map((booking) => {
        const stage = appointmentStage(booking)

        return (
          <article key={booking.id} className={`command-card status-border-${booking.status || 'new'}`}>
            <div className="command-main">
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