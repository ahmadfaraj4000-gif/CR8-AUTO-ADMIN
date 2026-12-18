import { couponValue } from '../lib/couponValue'
import { removeAppointments, finishRecordPhotoCleanup } from '../lib/recordDeletion'
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'

import { appointmentStage } from '../lib/appointmentStage'

export default function AppointmentModal({ onViewEstimate, canDelete, booking, onClose, onSaved, onRemoved }) {
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState('')
  const [history, setHistory] = useState([])
  const [historyLoading, setHistoryLoading] = useState(false)

  useEffect(() => {
    if (booking) {
      setNotes(booking.notes || '')
    }
  }, [booking])

  useEffect(() => {
    async function loadCustomerHistory() {
      if (!booking?.name) {
        setHistory([])
        return
      }

      setHistoryLoading(true)

      const { data, error } = await supabase
        .from('bookings')
        .select('*')
        .eq('name', booking.name)
        .order('appointment_date', { ascending: false })
        .order('appointment_time', { ascending: false })

      if (error) {
        setError(error.message)
        setHistory([])
        setHistoryLoading(false)
        return
      }

      setHistory(data || [])
      setHistoryLoading(false)
    }

    if (booking) loadCustomerHistory()
  }, [booking])

  const lifetime = useMemo(() => {
    const rows = history || []
    return {
      totalVisits: rows.length,
      completedJobs: rows.filter((item) => item.status === 'completed').length,
      openJobs: rows.filter((item) =>
        ['new', 'contacted', 'follow_up_needed', 'confirmed', 'car_in_shop', 'waiting_on_parts'].includes(item.status)
      ).length,
      lastVisit: rows[0]?.appointment_date || '—',
      services: [...new Set(rows.map((item) => item.service).filter(Boolean))],
      recentNotes: rows.filter((item) => item.notes).slice(0, 5)
    }
  }, [history])

  if (!booking) return null

  async function handleSave() {
    setSaving(true)
    setError('')

    const { error } = await supabase
      .from('bookings')
      .update({
        notes,
        updated_at: new Date().toISOString()
      })
      .eq('id', booking.id)

    if (error) {
      setError(error.message)
      setSaving(false)
      return
    }

    setSaving(false)
    onSaved()
    onClose()
  }

  async function handleDelete() {
    const confirmed = window.confirm(
      `Permanently delete the appointment for ${booking.name || 'this customer'} on ${booking.appointment_date} and its uploaded photos? Customer contact and vehicle information will be kept.`
    )

    if (!confirmed) return

    setDeleting(true)
    setError('')

    try {
      await removeAppointments([booking.id], false)
    } catch (error) {
      setError(error.message)
      setDeleting(false)
      return
    }

    await onRemoved()
    try {
      await finishRecordPhotoCleanup()
    } catch {
      window.alert('Appointment deleted. Photo cleanup is queued for the next portal visit.')
    }
    setDeleting(false)
    onClose()
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-card-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <p className="eyebrow">Appointment</p>
            <h3>{booking.name || 'Appointment'}</h3>
            <p className="muted modal-subtitle">
              {booking.service || 'Service'} · {booking.appointment_date || '—'} · {booking.appointment_time || '—'}
            </p>
          </div>
          <button className="ghost-btn" onClick={onClose}>Close</button>
        </div>

        {booking.coupon_code && <div className="coupon-actions">
          <strong className="coupon-badge">Coupon {booking.coupon_code} redeemed · Apply {couponValue(booking.coupon_type, booking.coupon_amount)} off repairs</strong>
          {booking.coupon_estimate_id && <button className="ghost-btn small" onClick={() => onViewEstimate(booking.coupon_estimate_id)}>View estimate</button>}
        </div>}
        <div className="detail-grid">
          <div><strong>Phone:</strong> {booking.phone || '—'}</div>
          <div><strong>Email:</strong> {booking.email || '—'}</div>
          <div><strong>Vehicle:</strong> {booking.vehicle || '—'}</div>
          <div><strong>Service:</strong> {booking.service || '—'}</div>
          <div><strong>Date:</strong> {booking.appointment_date || '—'}</div>
          <div><strong>Time:</strong> {booking.appointment_time || '—'}</div>
        </div>

        <div className="customer-lifetime-panel">
          <div className="customer-lifetime-header">
            <div>
              <p className="eyebrow">Customer history</p>
              <h4>Customer lifetime panel</h4>
            </div>
            {historyLoading ? <span className="muted">Loading history…</span> : null}
          </div>

          <div className="lifetime-grid">
            <article className="mini-stat-card">
              <span>Total Visits</span>
              <strong>{lifetime.totalVisits}</strong>
            </article>
            <article className="mini-stat-card">
              <span>Completed Jobs</span>
              <strong>{lifetime.completedJobs}</strong>
            </article>
            <article className="mini-stat-card">
              <span>Open Jobs</span>
              <strong>{lifetime.openJobs}</strong>
            </article>
            <article className="mini-stat-card">
              <span>Last Visit</span>
              <strong>{lifetime.lastVisit}</strong>
            </article>
          </div>

          <div className="history-sections">
            <div className="history-card">
              <h5>Previous Services</h5>
              {lifetime.services.length ? (
                <div className="history-chip-row">
                  {lifetime.services.map((service) => (
                    <span key={service} className="history-chip">{service}</span>
                  ))}
                </div>
              ) : (
                <p className="muted">No previous services yet.</p>
              )}
            </div>

            <div className="history-card">
              <h5>Recent Notes</h5>
              {lifetime.recentNotes.length ? (
                <div className="history-note-list">
                  {lifetime.recentNotes.map((item) => (
                    <div key={item.id} className="history-note-item">
                      <div className="history-note-meta">
                        <strong>{item.appointment_date || '—'}</strong>
                        <span className={`status-pill status-${item.status || 'new'}`}>
                          {appointmentStage(item)}
                        </span>
                      </div>
                      <div className="cell-sub">{item.notes}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="muted">No saved notes yet.</p>
              )}
            </div>
          </div>

          <div className="history-card">
            <h5>Past Appointments</h5>
            {history.length ? (
              <div className="history-table-wrap">
                <table className="history-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Time</th>
                      <th>Service</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((item) => (
                      <tr key={item.id}>
                        <td>{item.appointment_date || '—'}</td>
                        <td>{item.appointment_time || '—'}</td>
                        <td>{item.service || '—'}</td>
                        <td>
                          <span className={`status-pill status-${item.status || 'new'}`}>
                            {appointmentStage(item)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted">No appointment history found.</p>
            )}
          </div>
        </div>

        <label>Internal notes</label>
        <textarea
          rows="7"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Call notes, insurance notes, parts notes, drop-off plan..."
        />

        {error ? <div className="error-box">{error}</div> : null}

        <div className="modal-actions">
          {canDelete && (<button className="delete-btn" onClick={handleDelete} disabled={deleting || saving}>
            {deleting ? 'Deleting...' : 'Delete appointment only'}
          </button>)}
          <button className="ghost-btn" onClick={onClose}>Cancel</button>
          <button className="primary-btn" onClick={handleSave} disabled={saving}>
            {saving ? 'Saving...' : 'Save changes'}
          </button>
        </div>
      </div>
    </div>
  )
}
