import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

const format = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short'
})

export default function Coupons() {
  const [rows, setRows] = useState([])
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
    const { data, error } = await supabase.rpc('manage_coupon', code ? { redeem_code: code } : { recipient: email.trim() }).single()
    setBusy(false)
    if (error) setError(error.message)
    else if (code) setNotice('Redeemed coupon ' + code)
    else {
      setEmail('')
      setSearch('')
      setNotice('Generated ' + data.code + ' for ' + data.email + '. Share this code directly.')
    }
    setRefresh(n => n + 1)
  }

  return <>
    <section className="placeholder-card">
      <h2>$250 off repairs</h2>
      <p>Each code is good for one use within 14 days. New estimates with an email get a code automatically. Manual codes are not emailed.</p>
      <form className="coupon-tools" onSubmit={event => { event.preventDefault(); save() }}>
        <input className="search-input" aria-label="Recipient email" type="email" required placeholder="Recipient email" value={email} onChange={event => setEmail(event.target.value)} />
        <button className="primary-btn" disabled={busy}>Generate code</button>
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
              <td>{format.format(new Date(row.created_at))}</td><td>{format.format(new Date(row.expires_at))}</td>
              <td>{status}</td><td>{status === 'Active' && <button className="secondary-btn" disabled={busy} onClick={() => save(row.code)}>Redeem</button>}</td>
            </tr>
          })}
        </tbody>
      </table>
    </div>
  </>
}
