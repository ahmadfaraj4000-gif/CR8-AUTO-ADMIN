import { useState } from 'react'
import { supabase } from '../lib/supabase'

function normalizeBookingTime(value) {
  const raw = String(value || '').trim().toUpperCase()
  if (!raw) return ''

  const match = raw.match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$/)
  if (!match) return raw

  let hour = Number(match[1])
  const minute = match[2] || '00'
  const meridiem = match[3]

  if (meridiem === 'PM' && hour !== 12) hour += 12
  if (meridiem === 'AM' && hour === 12) hour = 0

  return `${String(hour).padStart(2, '0')}:${minute}`
}

async function isSlotAlreadyBooked({ date, time }) {
  const normalizedTime = normalizeBookingTime(time)

  const { data, error } = await supabase
    .from('bookings')
    .select('id, appointment_time, status')
    .eq('appointment_date', date)

  if (error) throw error

  return (data || []).some((booking) => (
    booking.status !== 'cancelled' &&
    booking.status !== 'archived' &&
    normalizeBookingTime(booking.appointment_time) === normalizedTime
  ))
}

export default function NewAppointmentModal({
  open,
  onClose,
  onSaved
}) {
  const [form, setForm] = useState({
    name: '',
    phone: '',
    email: '',
    vehicle: '',
    service: '',
    appointment_date: '',
    appointment_time: '',
    dropoff_date: '',
    notes: ''
  })

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  if (!open) return null

  function update(key, val) {
    setForm((prev) => ({ ...prev, [key]: val }))
  }

  async function handleSave() {
    setSaving(true)
    setError('')

    if (!form.appointment_date || !form.appointment_time) {
      setError('Appointment date and time are required.')
      setSaving(false)
      return
    }

    try {
      const alreadyBooked = await isSlotAlreadyBooked({
        date: form.appointment_date,
        time: form.appointment_time
      })
      if (alreadyBooked) {
        setError('That appointment time is already booked. Choose another time.')
        setSaving(false)
        return
      }
    } catch (err) {
      setError(err.message)
      setSaving(false)
      return
    }

    const hasDropoff = !!form.dropoff_date

    const payload = {
      ...form,
      appointment_time: normalizeBookingTime(form.appointment_time),
      status: hasDropoff ? 'car_in_shop' : 'new',
      created_source: 'admin',
      pickup_date: null
    }

    const { error } = await supabase
      .from('bookings')
      .insert([payload])

    if (error) {
      setError(error.message)
      setSaving(false)
      return
    }

    setSaving(false)
    onSaved()
    onClose()
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card new-appointment-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <p className="eyebrow">Admin Action</p>
            <h3>New Appointment</h3>
          </div>

          <button className="ghost-btn" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="appointment-form-grid">
          <label><span>Customer Name</span><input placeholder="Customer name" value={form.name} onChange={(e) => update('name', e.target.value)} /></label>
          <label><span>Phone</span><input placeholder="Phone number" value={form.phone} onChange={(e) => update('phone', e.target.value)} /></label>
          <label><span>Email</span><input type="email" placeholder="Email address" value={form.email} onChange={(e) => update('email', e.target.value)} /></label>
          <label><span>Vehicle</span><input placeholder="Year, make and model" value={form.vehicle} onChange={(e) => update('vehicle', e.target.value)} /></label>
          <label className="appointment-form-wide"><span>Service</span><input placeholder="Requested service" value={form.service} onChange={(e) => update('service', e.target.value)} /></label>
          <label><span>Appointment Date</span><input type="date" value={form.appointment_date} onChange={(e) => update('appointment_date', e.target.value)} /></label>
          <label><span>Appointment Time</span><input type="time" value={form.appointment_time} onChange={(e) => update('appointment_time', e.target.value)} /></label>
          <label className="appointment-form-wide"><span>Drop Off Date</span><input type="date" value={form.dropoff_date} onChange={(e) => update('dropoff_date', e.target.value)} /></label>
        </div>

        <textarea
          rows="5"
          placeholder="Notes"
          value={form.notes}
          onChange={(e) => update('notes', e.target.value)}
        />

        {form.dropoff_date ? (
          <div className="info-box">
            Vehicle will be created as <strong>Car In Shop</strong>.
          </div>
        ) : null}

        {error ? <div className="error-box">{error}</div> : null}

        <div className="modal-actions">
          <button className="ghost-btn" onClick={onClose}>
            Cancel
          </button>

          <button className="primary-btn" onClick={handleSave} disabled={saving}>
            {saving ? 'Saving...' : 'Create Appointment'}
          </button>
        </div>
      </div>
    </div>
  )
}
