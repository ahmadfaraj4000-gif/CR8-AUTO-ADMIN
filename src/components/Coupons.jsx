import { couponValue } from '../lib/couponValue'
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
  const [offer, setOffer] = useState(null)
  const [automatic, setAutomatic] = useState(false)
  const [kind, setKind] = useState('dollar')
  const [amount, setAmount] = useState('250')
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
    supabase.rpc('estimate_offer').then(({ data, error }) => {
      if (error) setError(error.message)
      else setOffer(data)
    })
  }, [])

  function resetForm(next = offer, editDefault = false) {
    setEditing(null)
    setAutomatic(editDefault)
    setKind(next?.discount_type || 'dollar')
    setAmount(String(next?.discount ?? 250))
    setEmail('')
    setExpires(defaultDate())
    setError('')
    setNotice('')
  }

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

  async function save(row) {
    if (busy) return
    if (row && !window.confirm(`Redeem ${couponValue(row.discount_type, row.discount)} coupon ${row.code}? This cannot be undone.`)) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const value = { kind, amount: Number(amount) }
      const { data, error } = row
        ? await supabase.rpc('manage_coupon', { redeem_code: row.code }).single()
        : automatic
          ? await supabase.rpc('estimate_offer', value)
          : await supabase.rpc('save_coupon', { ...value, valid_through: expires, ...(editing ? { existing_code: editing } : { recipient: email.trim() }) }).single()
      if (error) throw error
      if (row) setNotice('Redeemed coupon ' + row.code)
      else if (automatic) {
        setOffer(data)
        resetForm(data)
        setNotice('New estimate emails will offer ' + couponValue(data.discount_type, data.discount) + ' off repairs.')
      } else {
        resetForm()
        setSearch('')
        setNotice((editing ? 'Updated ' : 'Generated ') + data.code + ' for ' + data.email + ' · ' + couponValue(data.discount_type, data.discount) + ' off · Valid through ' + expires + ' (Eastern).')
      }
      setRefresh(n => n + 1)
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }

  return <>
    <section className="placeholder-card">
      <h2>{automatic ? 'Automatic estimate coupons' : editing ? 'Edit coupon ' + editing : 'Create a repair coupon'}</h2>
      <p>{automatic ? 'Applies to future photo estimates only. Each emailed code is valid for 14 days.' :
        editing ? 'Changes apply to this unused code only. Share the updated offer with the customer directly.' :
        'Share the code directly. Customers can use it once with the recipient email through the selected date (Eastern time).'}</p>
      <form className="coupon-tools coupon-create" onSubmit={event => { event.preventDefault(); save() }}>
        {!automatic && <label>Recipient email
          <input className="search-input" type="email" required disabled={busy || !!editing} placeholder="customer@example.com" value={email} onChange={event => setEmail(event.target.value)} />
        </label>}
        <label>Discount type
          <select className="search-input" disabled={busy} value={kind} onChange={event => { setKind(event.target.value); setAmount('') }}>
            <option value="dollar">Dollars ($)</option>
            <option value="percent">Percentage (%)</option>
          </select>
        </label>
        <label>{kind === 'percent' ? 'Percent off (%)' : 'Amount off ($)'}
          <input className="search-input" type="number" required inputMode="decimal" disabled={busy} min="0.01" max={kind === 'percent' ? 100 : 99999999.99} step="0.01" value={amount} onChange={event => setAmount(event.target.value)} />
        </label>
        {!automatic && <label>Valid through
          <input className="search-input" type="date" required disabled={busy} min={today} value={expires} onChange={event => setExpires(event.target.value)} />
        </label>}
        <div className="coupon-actions">
          <button className="primary-btn" disabled={busy}>{automatic ? 'Save default' : editing ? 'Update coupon' : 'Generate code'}</button>
          {(editing || automatic) && <button className="ghost-btn" type="button" disabled={busy} onClick={() => resetForm()}>Cancel</button>}
        </div>
      </form>
      {!automatic && !editing && offer && <div className="coupon-default">
        <span>Automatic estimate coupons · <strong>{couponValue(offer.discount_type, offer.discount)} off</strong> · 14 days</span>
        <button className="ghost-btn small" disabled={busy} onClick={() => resetForm(offer, true)}>Change default</button>
      </div>}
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
              <td><strong>{row.code}</strong><div className="cell-sub">{couponValue(row.discount_type, row.discount)} off</div></td><td>{row.email}</td>
              <td>{format.format(new Date(row.created_at))}</td><td>{format.format(new Date(Date.parse(row.expires_at) - 1))}</td>
              <td>{status}</td><td><div className="coupon-actions">
                {!row.redeemed_at && <button className="ghost-btn small" disabled={busy} onClick={() => {
                  setAutomatic(false)
                  setKind(row.discount_type)
                  setAmount(String(row.discount))
                  setEditing(row.code)
                  setEmail(row.email)
                  setExpires(status === 'Expired' ? defaultDate() : easternDay.format(new Date(Date.parse(row.expires_at) - 1)))
                  setNotice('')
                  setError('')
                  document.querySelector('.coupon-create select').focus()
                }}>Edit coupon</button>}
                {status === 'Active' && <button className="secondary-btn" disabled={busy || !!editing || automatic} onClick={() => save(row)}>Redeem</button>}</div></td>
            </tr>
          })}
        </tbody>
      </table>
    </div>
  </>
}
