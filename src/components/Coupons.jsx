import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

const format = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short'
})

const easternDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/New_York' })
function defaultDate() {
  const day = new Date(easternDay.format(new Date()) + 'T00:00:00Z')
  day.setUTCDate(day.getUTCDate() + 14)
  return day.toISOString().slice(0, 10)
}

export default function Coupons() {
  const [rows, setRows] = useState([])
  const [expires, setExpires] = useState(defaultDate)
  const [editing, setEditing] = useState(null)
  const today = easternDay.format(new Date())
  const [email, setEmail] = useState('')
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let current = true
    setLoading(true)
    const timer = setTimeout(async () => {
      const term = search.trim()
      let query = supabase.from('coupons').select('*').order('created_at', { ascending: false }).limit(100)
      if (term) query = query.ilike(/^\d{1,6}$/.test(term) ? 'code' : 'email', '%' + term + '%')
      const result = await query
      if (!current) return
      setRows(result.data || [])
      if (result.error) setError(result.error.message)
      setLoading(false)
    }, 200)
    return () => { current = false; clearTimeout(timer) }
  }, [search, refresh])

  async function save(code) {
    if (busy || (code && !window.confirm('Redeem $250 coupon ' + code + '? This cannot be undone.'))) return
    setBusy(true)
    setError('')
    setNotice('')
    const { data, error } = code
      ? await supabase.rpc('manage_coupon', { redeem_code: code }).single()
      : await supabase.rpc('date_coupon', { valid_through: expires, ...(editing ? { existing_code: editing } : { recipient: email.trim() }) }).single()
    setBusy(false)
    if (error) setError(error.message)
    else if (code) setNotice('Redeemed coupon ' + code)
    else {
      setEditing(null)
      setExpires(defaultDate())
      setEmail('')
      setSearch('')
      setNotice((editing ? 'Updated ' : 'Generated ') + data.code + ' for ' + data.email + ' · Valid through ' + expires + ' (Eastern).')
    }
    setRefresh(n => n + 1)
  }

  return <>
    <section className="placeholder-card">
      <h2>$250 off repairs</h2>
      <p>Single use through the end of the selected day (Eastern time). Share manual codes directly. Customers must book with the recipient email. New photo estimates still receive a 14-day code by email.</p>
      <form className="coupon-tools coupon-create" onSubmit={event => { event.preventDefault(); save() }}>
        <label>Recipient email
          <input className="search-input" type="email" required disabled={busy || !!editing} placeholder="customer@example.com" value={email} onChange={event => setEmail(event.target.value)} />
        </label>
        <label>Valid through
          <input className="search-input" type="date" required disabled={busy} min={today} value={expires} onChange={event => setExpires(event.target.value)} />
        </label>
        <button className="primary-btn" disabled={busy}>{editing ? 'Update ' + editing : 'Generate code'}</button>
        {editing && <button className="ghost-btn" type="button" disabled={busy} onClick={() => { setEditing(null); setEmail(''); setExpires(defaultDate()); setError('') }}>Cancel</button>}
      </form>
      <div role="status">{notice}</div>
      {error && <div className="error-box" role="alert">{error}</div>}
    </section>
    <div className="coupon-tools">
      <input type="search" className="search-input" aria-label="Find coupon" placeholder="Find by code or email" value={search} onChange={event => setSearch(event.target.value)} />
      <span>Latest 100 matches · Eastern time</span>
    </div>
    <div className="table-wrap">
      <table>
        <thead><tr><th>Code</th><th>Recipient</th><th>Issued</th><th>Expires</th><th>Status</th><th>Action</th></tr></thead>
        <tbody>
          {loading || !rows.length ? <tr><td colSpan="6">{loading ? 'Loading…' : 'No coupons found.'}</td></tr> : rows.map(row => {
            const status = row.redeemed_at ? 'Redeemed' : Date.parse(row.expires_at) <= Date.now() ? 'Expired' : 'Active'
            return <tr key={row.code}>
              <td><strong>{row.code}</strong></td><td>{row.email}</td>
              <td>{format.format(new Date(row.created_at))}</td><td>{format.format(new Date(Date.parse(row.expires_at) - 1))}</td>
              <td>{status}</td><td><div className="coupon-actions">
                {!row.redeemed_at && <button className="ghost-btn small" disabled={busy} onClick={() => {
                  setEditing(row.code)
                  setEmail(row.email)
                  setExpires(status === 'Expired' ? defaultDate() : easternDay.format(new Date(Date.parse(row.expires_at) - 1)))
                  setNotice('')
                  setError('')
                  document.querySelector('.coupon-create input[type=date]').focus()
                }}>Change date</button>}
                {status === 'Active' && <button className="secondary-btn" disabled={busy || !!editing} onClick={() => save(row.code)}>Redeem</button>}</div></td>
            </tr>
          })}
        </tbody>
      </table>
    </div>
  </>
}
