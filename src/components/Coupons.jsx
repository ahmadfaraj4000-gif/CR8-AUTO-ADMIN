import { batchCsv, recipientsFrom } from '../lib/couponBatch'
import { couponValue } from '../lib/couponValue'
import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'

const format = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short'
})

const easternDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/New_York' })
export default function Coupons() {
  const [web,setWeb] = useState(false)
  return <>
    <div className="coupon-actions channel-switch" role="group" aria-label="Coupon channel">
      <button className={web?'ghost-btn':'primary-btn'} aria-pressed={!web} onClick={()=>setWeb(false)}>Email campaigns</button>
      <button className={web?'primary-btn':'ghost-btn'} aria-pressed={web} onClick={()=>setWeb(true)}>Website coupons</button>
    </div>
    <div hidden={web}><EmailCoupons /></div>
    {web && <WebsiteCoupons />}
  </>
}

function EmailCoupons() {
  const [offer, setOffer] = useState(null)
  const [automatic, setAutomatic] = useState(false)
  const [kind, setKind] = useState('dollar')
  const [amount, setAmount] = useState('250')
  const [rows, setRows] = useState([])
  const [expires, setExpires] = useState('')
  const [editing, setEditing] = useState(null)
  const today = easternDay.format(new Date())
  const [quantity, setQuantity] = useState('1')
  const [batch, setBatch] = useState([])
  const [page, setPage] = useState(0)
  const request = useRef({})
  const [email, setEmail] = useState('')
  const recipients = recipientsFrom(email)
  const total = recipients.length * Number(quantity)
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

  function resetForm(next = null, editDefault = false) {
    setQuantity('1')
    setEditing(null)
    setAutomatic(editDefault)
    setKind(next?.discount_type || 'dollar')
    setAmount(String(next?.discount ?? 250))
    setEmail('')
    setExpires('')
    setError('')
    setNotice('')
  }

  useEffect(() => {
    let current = true
    setLoading(true)
    const timer = setTimeout(async () => {
      const term = search.trim()
      let query = supabase.from('coupons').select('*').order('created_at', { ascending: false }).order('code').range(page*50,page*50+50)
      if (term) query = query.ilike(/^\d{1,6}$/.test(term) ? 'code' : 'email', '%' + term + '%')
      const result = await query
      if (!current) return
      setRows(result.data || [])
      if (result.error) setError(result.error.message)
      setLoading(false)
    }, 200)
    return () => { current = false; clearTimeout(timer) }
  }, [search, refresh, page])

  async function save(row) {
    if (busy) return
    if (row && !window.confirm(`Redeem ${couponValue(row.discount_type, row.discount)} coupon ${row.code}? This cannot be undone.`)) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const value = { kind, amount: Number(amount) }
      if (!row && !editing && !automatic) {
        if (!total || total > 500) throw new Error('Enter recipients and generate 1 to 500 codes at a time.')
        const invalid = recipients.find(r => !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(r))
        if (invalid) throw new Error('Check the email address ' + invalid)
        const args = { ...value, recipients, quantity: Number(quantity), valid_through: expires }
        const signature = JSON.stringify(args)
        if (request.current.signature !== signature) request.current = { signature, id: crypto.randomUUID() }
        const result = await supabase.rpc('issue_coupon_batch', { ...args, request_id: request.current.id })
        if (result.error) throw result.error
        if (result.data?.length !== total) throw new Error('Could not confirm the full batch. Retry with the same settings.')
        request.current = {}
        setBatch(result.data)
        setPage(0)
        resetForm()
        setSearch('')
        setRefresh(n => n + 1)
        return
      }
      const { data, error } = row
        ? await supabase.rpc('manage_coupon', { redeem_code: row.code }).single()
        : automatic
          ? await supabase.rpc('estimate_offer', value)
          : await supabase.rpc('save_coupon', { ...value, valid_through: expires, existing_code: editing }).single()
      if (error) throw error
      if (row) setNotice('Redeemed coupon ' + row.code)
      else if (automatic) {
        setOffer(data)
        resetForm()
        setNotice('New estimate emails will offer ' + couponValue(data.discount_type, data.discount) + ' off repairs.')
      } else {
        resetForm()
        setSearch('')
        setNotice('Updated ' + data.code + ' for ' + data.email + ' · ' + couponValue(data.discount_type, data.discount) + ' off · Valid through ' + expires + ' (Eastern).')
      }
      if (!automatic || row) setBatch(items => items.map(item => item.code === data.code ? data : item))
      setRefresh(n => n + 1)
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }

  return <>
    <section className="placeholder-card">
      <h2>{automatic ? 'Email coupon default' : editing ? 'Edit coupon ' + editing : 'Create repair coupons'}</h2>
      <p>{automatic ? 'Sets the starting discount when emailing an invoice or estimate. You can change it before sending. Choose the expiration date each time you send a new code.' :
        editing ? 'Changes apply to this unused code only. Share the updated offer with the customer directly.' :
        'Share these single-use codes directly. No email is sent. Each code works with its recipient’s email through the selected date (Eastern time).'}</p>
      <form className="coupon-tools coupon-create" onSubmit={event => { event.preventDefault(); save() }}>
        {!automatic && (editing ? <label>Recipient email<input className="search-input" disabled value={email} /></label> :
          <div className="batch-inputs">
            <label>Recipient emails
              <textarea className="search-input" required rows={2} disabled={busy} placeholder="Paste emails separated by commas or new lines" value={email} onChange={event => setEmail(event.target.value)} />
            </label>
            <label>Codes per recipient
              <input className="search-input" type="number" min="1" max="500" step="1" required inputMode="numeric" disabled={busy} value={quantity} onChange={event => setQuantity(event.target.value)} />
            </label>
          </div>)}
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
          <button className="primary-btn" disabled={busy}>{automatic ? 'Save default' : editing ? 'Update coupon' : total > 1 ? `Generate ${total} codes` : 'Generate code'}</button>
          {!editing && !automatic && <small>{recipients.length} unique {recipients.length === 1 ? 'recipient' : 'recipients'} · Up to 500 codes per batch</small>}
          {(editing || automatic) && <button className="ghost-btn" type="button" disabled={busy} onClick={() => resetForm()}>Cancel</button>}
        </div>
      </form>
      {!automatic && !editing && offer && <div className="coupon-default">
        <span>Email coupon default · <strong>{couponValue(offer.discount_type, offer.discount)} off</strong></span>
        <button className="ghost-btn small" disabled={busy} onClick={() => resetForm(offer, true)}>Change default</button>
      </div>}
      <div role="status">{notice}</div>
      {!!batch.length && <BatchResults key={batch[0].batch_id} rows={batch} onClose={() => setBatch([])} />}
      {error && <div className="error-box" role="alert">{error}</div>}
    </section>
    <div className="coupon-tools">
      <input type="search" className="search-input" aria-label="Find coupon" placeholder="Find by code or email" value={search} onChange={event => { setSearch(event.target.value); setPage(0) }} />
      <span>Page {page+1} · Eastern time</span>
    </div>
    <div className="table-wrap">
      <table>
        <thead><tr><th>Code</th><th>Recipient</th><th>Issued</th><th>Expires</th><th>Status</th><th>Action</th></tr></thead>
        <tbody>
          {loading || !rows.length ? <tr><td colSpan="6">{loading ? 'Loading…' : 'No coupons found.'}</td></tr> : rows.slice(0,50).map(row => {
            const status = row.redeemed_at ? 'Redeemed' : Date.parse(row.expires_at) <= Date.now() ? 'Expired' : 'Active'
            return <tr key={row.code}>
              <td><strong>{row.code}</strong><div className="cell-sub">{couponValue(row.discount_type, row.discount)} off</div></td><td>{row.email}
                {row.batch_id && <button className="batch-link" onClick={async () => {
                  const { data, error } = await supabase.from('coupons').select('*').eq('batch_id',row.batch_id).order('email').order('code')
                  if (error) return setError(error.message)
                  setBatch(data)
                  document.querySelector('.coupon-create')?.scrollIntoView()
                }}>View batch</button>}
                {row.issuance_id && <div className="cell-sub">Document email</div>}
              </td>
              <td>{format.format(new Date(row.created_at))}</td><td>{format.format(new Date(Date.parse(row.expires_at) - 1))}</td>
              <td>{status}</td><td><div className="coupon-actions">
                {!row.redeemed_at && <button className="ghost-btn small" disabled={busy} onClick={() => {
                  setAutomatic(false)
                  setKind(row.discount_type)
                  setAmount(String(row.discount))
                  setEditing(row.code)
                  setEmail(row.email)
                  setExpires(status === 'Expired' ? '' : easternDay.format(new Date(Date.parse(row.expires_at) - 1)))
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
    {(page > 0 || rows.length>50) && <div className="coupon-tools">
      <button className="ghost-btn" disabled={!page || loading} onClick={() => setPage(page-1)}>Previous</button>
      <button className="ghost-btn" disabled={rows.length<=50 || loading} onClick={() => setPage(page+1)}>Next</button>
    </div>}
  </>
}

function BatchResults({rows,onClose}) {
  const [message,setMessage] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(rows.map(r => r.email + '\t' + r.code).join('\n'))
      setMessage('Recipients and codes copied.')
    } catch { setMessage('Clipboard unavailable. Download the CSV instead.') }
  }
  function download() {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([batchCsv(rows)],{type:'text/csv;charset=utf-8'}))
    link.download = 'CR8-coupons-' + rows[0].batch_id.slice(0,8) + '.csv'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href),1000)
  }
  return <section className="batch-results">
    <div className="coupon-actions">
      <strong role="status">{rows.length} {rows.length===1 ? 'code' : 'codes'} in this batch</strong>
      <button className="ghost-btn small" onClick={copy}>Copy list</button>
      <button className="ghost-btn small" onClick={download}>Download CSV</button>
      <button className="ghost-btn small" onClick={onClose}>Close</button>
    </div>
    <span role="status">{message}</span>
    <ul>{rows.map(r => <li key={r.code}><strong>{r.code}</strong> {r.email} · {couponValue(r.discount_type,r.discount)} off · {r.redeemed_at ? 'Redeemed' : 'Expires ' + format.format(new Date(Date.parse(r.expires_at)-1))}</li>)}</ul>
  </section>
}

function WebsiteCoupons() {
  const [rows,setRows] = useState([])
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [edit,setEdit] = useState(null)
  const [refresh,setRefresh] = useState(0)
  const today = easternDay.format(new Date())
  useEffect(()=>{
    let active=true
    supabase.from('website_coupons').select('*').order('created_at',{ascending:false}).then(({data,error})=>{
      if(active) error ? setError(error.message) : setRows(data)
    })
    return ()=>{active=false}
  },[refresh])

  async function change(values,code,form) {
    setBusy(true)
    setError('')
    try {
      const table=supabase.from('website_coupons')
      const action=code ? table.update(values).eq('code',code) : table.insert(values)
      const {error}=await action.select('code').single()
      if(error) throw error
      if(form){form.reset();setEdit(null)}
      setRefresh(n=>n+1)
    } catch(err) {
      setError(err.code==='23505'?'That code is already in use. Choose another.':err.message)
    } finally { setBusy(false) }
  }

  return <section className="placeholder-card">
    <h2>{edit?'Edit '+edit.code:'Website coupons'}</h2>
    <p>Publish a code on the booking page for anyone to use. Set the total number of bookings allowed across all customers. Unpublished codes cannot be redeemed.</p>
    <form className="coupon-tools coupon-create" key={edit?.code || 'draft'} onSubmit={e=>{
      e.preventDefault()
      const values=Object.fromEntries(new FormData(e.currentTarget))
      if(values.code) values.code=values.code.toUpperCase()
      if(values.discount_type==='percent' && Number(values.discount)>100) return setError('Enter a percentage up to 100.')
      change(values,edit?.code,e.currentTarget)
    }}>
      {!edit && <label>Code<input name="code" required className="search-input" pattern="[a-zA-Z][a-zA-Z0-9]{2,19}" title="Start with a letter. Use 3 to 20 letters or digits." placeholder="SPRING25" /></label>}
      <label>Discount type<select name="discount_type" className="search-input" defaultValue={edit?.discount_type}>
        <option value="dollar">Dollars ($)</option><option value="percent">Percentage (%)</option>
      </select></label>
      <label>Amount<input className="search-input" type="number" min="0.01" step="0.01" name="discount" required defaultValue={edit?.discount}/></label>
      <label>Booking limit<input className="search-input" type="number" min={edit?.uses||1} name="max_uses" required defaultValue={edit?.max_uses}/></label>
      <label>Valid through (Eastern)<input className="search-input" type="date" required min={today} name="valid_through" defaultValue={edit?.valid_through}/></label>
      <div className="coupon-actions">
        <button disabled={busy} className="primary-btn">{edit?'Save changes':'Create draft'}</button>
        {edit && <button type="button" className="ghost-btn" onClick={()=>setEdit(null)}>Cancel</button>}
      </div>
    </form>
    {error && <p role="alert">{error}</p>}
    {rows.map(row=>{
      const ended=row.valid_through<today || row.uses>=row.max_uses
      return <div className="coupon-default" key={row.code}>
        <div><strong>{row.code} · {couponValue(row.discount_type,row.discount)} off</strong>
          <div>{ended ? row.valid_through<today?'Expired':'Limit reached' : row.published?'Published':'Unpublished'} · Through {row.valid_through} · {row.uses} of {row.max_uses} bookings</div>
        </div>
        <div className="coupon-actions">
          <button className="ghost-btn" disabled={busy} onClick={()=>setEdit(row)}>Edit</button>
          <button className="ghost-btn" disabled={busy || (!row.published && ended)} onClick={()=>change({published:!row.published},row.code)}>{row.published?'Unpublish':'Publish'}</button>
        </div>
      </div>
    })}
  </section>
}
