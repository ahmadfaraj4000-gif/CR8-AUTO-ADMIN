import EstimatePhotoViewer from './EstimatePhotoViewer'
import FilterIcon from './FilterIcon'
import { restoredStatus } from '../lib/recordViews'
import { deleteRecord } from '../lib/recordDeletion'
import RecordActions from './RecordActions'
import { useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'

const statusOptions = [
  'new',
  'contacted',
  'follow_up_needed',
  'lost',
  'archived'
]

function formatStatus(status) {
  return (status || 'new').replaceAll('_', ' ')
}

function formatDate(value) {
  if (!value) return '—'
  return new Date(value).toLocaleString()
}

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

async function isSlotAlreadyBooked(date, time) {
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

function getAiField(lead, key, fallback = '—') {
  const ai = lead.ai_result || {}
  return ai[key] || fallback
}

function normalizeArray(value) {
  if (Array.isArray(value)) return value
  if (!value) return []
  return [value]
}

function phoneLink(phone) {
  if (!phone) return null
  return `tel:${phone.replace(/[^\d+]/g, '')}`
}

function smsLink(phone) {
  if (!phone) return null
  return `sms:${phone.replace(/[^\d+]/g, '')}`
}

function notesWithSubmissionDetails(lead) {
  const savedNotes = String(lead.admin_notes || '').trim()
  const vin = String(lead.vin || '').trim()
  if (!vin || savedNotes.toLowerCase().includes(vin.toLowerCase())) return savedNotes
  return [`VIN: ${vin}`, savedNotes].filter(Boolean).join('\n\n')
}

export default function EstimateLeads({ initialLead, bookings = [], canDelete, leads: allLeads = [], onSaved, onConverted }) {
  const [archive, setArchive] = useState(initialLead?.status === 'archived')
  const linked = new Map(bookings.filter(b => b.coupon_estimate_id && !['cancelled', 'archived'].includes(b.status)).map(b => [b.coupon_estimate_id, b]))
  const [updating, setUpdating] = useState(null)
  const leads = useMemo(() => allLeads.filter(lead => (lead.status === 'archived') === archive), [allLeads, archive])
  const archivedCount = allLeads.filter(lead => lead.status === 'archived').length
  const [viewer, setViewer] = useState(null)
  const [selectedLead, setSelectedLead] = useState(initialLead || null)
  const selectedPhotos = normalizeArray(selectedLead?.photo_urls)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState(initialLead?.status || 'new')
  const [adminNotes, setAdminNotes] = useState(() => initialLead ? notesWithSubmissionDetails(initialLead) : '')
  const [converting, setConverting] = useState(false)
  const [schedulingLead, setSchedulingLead] = useState(null)
  const [appointmentDate, setAppointmentDate] = useState('')
  const [appointmentTime, setAppointmentTime] = useState('')
  const [deleting, setDeleting] = useState(false)

  const stats = useMemo(() => {
    return {
      total: leads.length,
      newLeads: leads.filter((lead) => (lead.status || 'new') === 'new').length,
      followUp: leads.filter((lead) => lead.status === 'follow_up_needed').length
    }
  }, [leads])

  function openLead(lead) {
    setSelectedLead(lead)
    setStatus(lead.status || 'new')
    setAdminNotes(notesWithSubmissionDetails(lead))
    setError('')
  }

  async function saveLead() {
    if (!selectedLead) return

    setSaving(true)
    setError('')

    const { error } = await supabase
      .from('estimate_leads')
      .update({
        status,
        admin_notes: adminNotes,
        updated_at: new Date().toISOString()
      })
      .eq('id', selectedLead.id)

    if (error) {
      setError(error.message)
      setSaving(false)
      return
    }

    setSaving(false)
    await onSaved?.()
    setSelectedLead(null)
  }

  async function deleteLead() {
    if (!selectedLead) return

    const confirmed = window.confirm(
      `Permanently delete the estimate for ${selectedLead.name || 'this customer'} and its uploaded photos from Supabase?`
    )

    if (!confirmed) return

    setDeleting(true)
    setError('')

    try {
      await deleteRecord('estimate', selectedLead.id)
    } catch (error) {
      setError(error.message)
      setDeleting(false)
      return
    }

    setDeleting(false)
    await onSaved?.()
    setSelectedLead(null)
  }

  async function quickStatus(lead, nextStatus) {
    setUpdating(lead.id)
    setError('')
    const { error } = await supabase
      .from('estimate_leads')
      .update({
        status: nextStatus,
        updated_at: new Date().toISOString()
      })
      .eq('id', lead.id)
      .select('id').single()
    setUpdating(null)

    if (error) {
      setError(error.message)
      return
    }

    await onSaved?.()
  }

  function chooseSlot(lead) {
    setError('')
    setAppointmentDate('')
    setAppointmentTime('')
    setSchedulingLead(lead)
  }

  async function convertToAppointment(event) {
    event.preventDefault()
    const lead = schedulingLead
    if (!lead) return

    setConverting(true)
    setError('')

    const reviewSummary = getAiField(lead, 'repair_summary', '')
    const pricingFactors = normalizeArray(getAiField(lead, 'pricing_factors', []))
    const inspectionFlags = normalizeArray(getAiField(lead, 'inspection_flags', []))
    const recommendedNextStep = getAiField(lead, 'recommended_next_step', '')
    const appointmentNotes = [
      'Converted from online photo estimate submission.',
      lead.description ? `Customer description: ${lead.description}` : '',
      lead.admin_notes ? `Staff notes: ${lead.admin_notes}` : '',
      reviewSummary ? `Photo review notes: ${reviewSummary}` : '',
      lead.estimate_range ? `Rough range: ${lead.estimate_range}` : '',
      lead.vin ? `VIN: ${lead.vin}` : '',
      lead.damage_area || lead.damage_type || lead.severity
        ? `Damage details: ${[lead.damage_area, lead.damage_type, lead.severity].filter(Boolean).join(' | ')}`
        : '',
      pricingFactors.length ? `Pricing factors: ${pricingFactors.join(' | ')}` : '',
      inspectionFlags.length ? `Inspection flags: ${inspectionFlags.join(' | ')}` : '',
      recommendedNextStep ? `Recommended next step: ${recommendedNextStep}` : '',
      lead.photo_urls?.length ? `Photo URLs: ${normalizeArray(lead.photo_urls).join(' | ')}` : ''
    ].filter(Boolean).join('\n\n')


    try {
      const alreadyBooked = await isSlotAlreadyBooked(appointmentDate, appointmentTime)
      if (alreadyBooked) {
        setError('That time is already booked. Choose another time.')
        setConverting(false)
        return
      }
    } catch (err) {
      setError(err.message)
      setConverting(false)
      return
    }

    const { error: conversionError } = await supabase.rpc('cr8_convert_estimate', {
      p_id: lead.id, p_day: appointmentDate, p_time: appointmentTime, p_notes: appointmentNotes
    })
    if (conversionError) {
      setError(conversionError.message)
      setConverting(false)
      return
    }

    setConverting(false)
    setSchedulingLead(null)
    await onConverted?.()
    if (!onConverted) await onSaved?.()
    setSelectedLead(null)
  }

  return (
    <section className="estimate-leads-module">
      <section className="view-tabs" aria-label="Filter estimate leads">
        {[false, true].map(value => (
          <button key={String(value)} data-priority={value ? 'secondary' : 'primary'} aria-pressed={archive === value}
            onClick={() => { setArchive(value); setError('') }}>
            <FilterIcon name={value ? 'Archived' : 'Active'} />
            {value ? `Archived (${archivedCount})` : `Active (${allLeads.length - archivedCount})`}
          </button>
        ))}
      </section>
      {!archive && <section className="stats-grid stats-grid-owner">
        <article className="stat-card urgent">
          <span>New Estimate Leads</span>
          <strong>{stats.newLeads}</strong>
        </article>

        <article className="stat-card blue">
          <span>Total Leads</span>
          <strong>{stats.total}</strong>
        </article>

        <article className="stat-card warning">
          <span>Follow Up</span>
          <strong>{stats.followUp}</strong>
        </article>
      </section>}

      {error ? <div className="error-box">{error}</div> : null}

      {leads.length === 0 ? (
        <div className="empty-command-card">
          <h3>{archive ? 'No archived estimates found.' : 'No active estimates found.'}</h3>
        </div>
      ) : (
        <div className="command-list">
          {leads.map((lead) => {
            const photos = normalizeArray(lead.photo_urls)
            const parts = normalizeArray(getAiField(lead, 'detected_parts', []))
            const damageTypes = normalizeArray(getAiField(lead, 'damage_types', []))

            return (
              <article key={lead.id} className={`command-card status-border-${lead.status || 'new'}`}>
                <div className="command-main">
                  <div className="command-date">
                    <strong>{formatDate(lead.created_at).split(',')[0]}</strong>
                    <span>{formatDate(lead.created_at).split(',')[1] || 'New lead'}</span>
                  </div>

                  <div className="command-info">
                    <div className="command-topline">
                      <h3>{lead.name || 'Unnamed Lead'}</h3>
                      <span className={`status-pill status-${lead.status || 'new'}`}>
                        {formatStatus(lead.status)}
                      </span>
                      <span className="urgency-pill">
                        {lead.estimate_range || getAiField(lead, 'estimate_range', 'Inspection required')}
                      </span>
                    </div>

                    <div className="command-subline">
                      <span>{lead.vehicle || 'Vehicle not listed'}</span>
                      <span>•</span>
                      <span>{lead.damage_area || 'Damage area not listed'}</span>
                      <span>•</span>
                      <span>{lead.damage_type || 'Damage type not listed'}</span>
                    </div>

                    <div className="command-subline muted">
                      <span>{lead.phone || 'No phone'}</span>
                      <span>•</span>
                      <span>{lead.email || 'No email'}</span>
                      <span>•</span>
                      <span>{photos.length} photo{photos.length === 1 ? '' : 's'}</span>
                    </div>

                    <div className="shop-tracking-row">
                      <span className="days-badge warning">
                        Severity: {lead.severity || getAiField(lead, 'severity', '—')}
                      </span>
                      {parts.length ? <span className="tracking-detail">Parts: {parts.join(', ')}</span> : null}
                      {damageTypes.length ? <span className="tracking-detail">Type: {damageTypes.join(', ')}</span> : null}
                    </div>

                    {photos.length ? (
                      <div className="estimate-card-photos" aria-label={`${photos.length} uploaded damage photos`}>
                        {photos.slice(0, 4).map((url, index) => (
                          <button
                            type="button"
                            className="estimate-card-photo"
                            onClick={() => setViewer({ photos, initialIndex: index, name: lead.name })}
                            key={index}
                            aria-haspopup="dialog"
                            aria-label={`Open damage photo ${index + 1} of ${photos.length} for ${lead.name || "estimate"}`}
                          >
                            <img src={url} alt={`Damage thumbnail ${index + 1}`} />
                          </button>
                        ))}
                        {photos.length > 4 ? (
                          <button type="button" className="estimate-card-photo more"
                            aria-label={`View ${photos.length - 4} more damage photos`} aria-haspopup="dialog"
                            onClick={() => setViewer({ photos, initialIndex: 4, name: lead.name })}>
                            +{photos.length - 4}
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className="lead-tools">
                  <button className="ghost-btn small" disabled={updating !== null}
                    onClick={() => quickStatus(lead, archive ? restoredStatus(lead) : 'archived')}>
                    {updating === lead.id ? 'Saving…' : archive ? 'Restore' : 'Archive'}
                  </button>
                <RecordActions label="Review estimate" onOpen={() => openLead(lead)}>
                  {lead.phone ? <a className="ghost-btn small" href={phoneLink(lead.phone)}>Call</a> : null}
                  {lead.phone ? <a className="ghost-btn small" href={smsLink(lead.phone)}>Text</a> : null}

                  {!archive && lead.status !== 'contacted' ? (
                    <button className="ghost-btn small" onClick={() => quickStatus(lead, 'contacted')}>
                      Mark Contacted
                    </button>
                  ) : null}

                  {linked.has(lead.id) ? <span className="coupon-badge">Booked · {linked.get(lead.id).appointment_date}</span> :
                  <button className="ghost-btn small" onClick={() => chooseSlot(lead)} disabled={converting}>
                    Convert to Appointment
                  </button>}
                </RecordActions>
                </div>
              </article>
            )
          })}
        </div>
      )}

      {schedulingLead && <div className="modal-backdrop">
        <form className="modal-card" role="dialog" aria-modal="true" aria-labelledby="schedule-title" onSubmit={convertToAppointment}>
          <h3 id="schedule-title">Schedule {schedulingLead.name || 'appointment'}</h3>
          <label htmlFor="convert-date">Appointment date</label>
          <input autoFocus required type="date" id="convert-date" value={appointmentDate} onChange={e => setAppointmentDate(e.target.value)} />
          <label htmlFor="convert-time">Appointment time</label>
          <input required type="time" id="convert-time" value={appointmentTime} onChange={e => setAppointmentTime(e.target.value)} />
          {error && <p role="alert" className="error-box">{error}</p>}
          <div className="modal-actions">
            <button type="button" className="ghost-btn" disabled={converting} onClick={() => { setSchedulingLead(null); setError('') }}>Cancel</button>
            <button className="primary-btn" disabled={converting}>{converting ? 'Scheduling…' : 'Schedule appointment'}</button>
          </div>
        </form>
      </div>}

      {selectedLead && !schedulingLead ? (
        <div className="modal-backdrop" onClick={() => setSelectedLead(null)}>
          <div className="modal-card modal-card-wide" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">Estimate Lead</p>
                <h3>{selectedLead.name || 'Estimate Lead'}</h3>
                <p className="muted modal-subtitle">
                  {selectedLead.vehicle || 'Vehicle not listed'} · {selectedLead.estimate_range || getAiField(selectedLead, 'estimate_range', 'Inspection required')}
                </p>
              </div>

              <button className="ghost-btn" onClick={() => setSelectedLead(null)}>
                Close
              </button>
            </div>

            <div className="detail-grid">
              <div><strong>Phone:</strong> {selectedLead.phone || '—'}</div>
              <div><strong>Email:</strong> {selectedLead.email || '—'}</div>
              <div><strong>ZIP:</strong> {selectedLead.zip || '—'}</div>
              <div><strong>Vehicle:</strong> {selectedLead.vehicle || '—'}</div>
              <div><strong>VIN:</strong> {selectedLead.vin || '—'}</div>
              <div><strong>Insurance:</strong> {selectedLead.insurance_type || '—'}</div>
              <div><strong>Status:</strong> {formatStatus(selectedLead.status)}</div>
              <div><strong>Damage Area:</strong> {selectedLead.damage_area || '—'}</div>
              <div><strong>Damage Type:</strong> {selectedLead.damage_type || '—'}</div>
              <div><strong>Severity:</strong> {selectedLead.severity || getAiField(selectedLead, 'severity', '—')}</div>
              <div><strong>Estimate Range:</strong> {selectedLead.estimate_range || getAiField(selectedLead, 'estimate_range', '—')}</div>
              <div><strong>Submitted:</strong> {formatDate(selectedLead.created_at)}</div>
              <div><strong>Updated:</strong> {formatDate(selectedLead.updated_at)}</div>
            </div>

            <div className="estimate-ai-panel">
              <div>
                <p className="eyebrow">Photo Submission</p>
                <h4>Customer Description</h4>
              </div>

              <p className="muted">
                {getAiField(selectedLead, 'repair_summary', selectedLead.description || 'No description provided.')}
              </p>

              <div className="history-chip-row">
                {normalizeArray(getAiField(selectedLead, 'detected_parts', [])).map((part) => (
                  <span className="history-chip" key={part}>{part}</span>
                ))}
                {normalizeArray(getAiField(selectedLead, 'damage_types', [])).map((type) => (
                  <span className="history-chip" key={type}>{type}</span>
                ))}
              </div>
            </div>

            <div className="estimate-ai-panel">
              <div>
                <p className="eyebrow">Submission Review</p>
                <h4>Review Details</h4>
              </div>

              <div className="estimate-breakdown-grid">
                <div><strong>Photo Count:</strong> {getAiField(selectedLead, 'photo_count', selectedPhotos.length)}</div>
                <div><strong>Review Status:</strong> {formatStatus(selectedLead.status)}</div>
              </div>

              <div className="estimate-factor-list">
                <strong>Repair considerations</strong>
                {normalizeArray(getAiField(selectedLead, 'pricing_factors', [])).length ? (
                  normalizeArray(getAiField(selectedLead, 'pricing_factors', [])).map((factor) => (
                    <span key={factor}>{factor}</span>
                  ))
                ) : (
                  <span>The CR8 Autos team will add repair notes after reviewing the photos.</span>
                )}
              </div>

              <div className="estimate-factor-list warning">
                <strong>Inspection notes</strong>
                {normalizeArray(getAiField(selectedLead, 'inspection_flags', [])).length ? (
                  normalizeArray(getAiField(selectedLead, 'inspection_flags', [])).map((flag) => (
                    <span key={flag}>{flag}</span>
                  ))
                ) : (
                  <span>Final estimate requires in-person inspection.</span>
                )}
              </div>

              <p className="muted">
                {getAiField(selectedLead, 'recommended_next_step', 'Book an in-person inspection with CR8 Autos.')}
              </p>
            </div>

            {selectedPhotos.length ? (
              <div className="estimate-ai-panel">
                <div>
                  <p className="eyebrow">Damage Photos</p>
                  <h4>Uploaded Images</h4>
                </div>

                <div className="estimate-photo-grid">
                  {selectedPhotos.map((url, index) => (
                    <button type="button" key={index} aria-haspopup="dialog"
                      aria-label={`Open damage photo ${index + 1} of ${selectedPhotos.length}`}
                      onClick={() => setViewer({ photos: selectedPhotos, initialIndex: index, name: selectedLead.name })}>
                      <img src={url} alt={`Vehicle damage upload ${index + 1}`} />
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="placeholder-card">
                <p className="muted">No photos were saved with this lead.</p>
              </div>
            )}

            <div className="estimate-ai-panel">
              <label htmlFor="estimate-status">Status</label>
              <select id="estimate-status" value={status} onChange={(e) => setStatus(e.target.value)}>
                {status === 'booked' && <option value="booked">Booked (legacy)</option>}
                {statusOptions.map((option) => (
                  <option key={option} value={option}>{formatStatus(option)}</option>
                ))}
              </select>

              <label>Admin Notes</label>
              <textarea
                rows="5"
                value={adminNotes}
                onChange={(e) => setAdminNotes(e.target.value)}
                placeholder="Add internal notes, follow-up details, booked appointment info, etc."
              />
            </div>

            {error ? <div className="error-box">{error}</div> : null}

            <div className="modal-actions estimate-modal-actions">
              <div className="estimate-modal-action-row secondary-actions">
                {canDelete && (<button className="delete-btn" onClick={deleteLead} disabled={deleting || saving || converting}>
                  {deleting ? 'Deleting...' : 'Delete permanently'}
                </button>)}
                <button className="ghost-btn" onClick={() => setSelectedLead(null)}>Cancel</button>
              </div>

              <div className="estimate-modal-action-row primary-actions">
                {linked.has(selectedLead.id) ? <span className="coupon-badge">Booked · {linked.get(selectedLead.id).appointment_date} · Coupon {linked.get(selectedLead.id).coupon_code}</span> :
                <button className="ghost-btn" onClick={() => chooseSlot({ ...selectedLead, admin_notes: adminNotes })} disabled={converting}>
                  {converting ? 'Converting...' : 'Convert to Appointment'}
                </button>}
                <button className="primary-btn" onClick={saveLead} disabled={saving}>
                  {saving ? 'Saving...' : 'Save Lead'}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
      {viewer && <EstimatePhotoViewer {...viewer} onClose={() => setViewer(null)} />}
    </section>
  )
}
