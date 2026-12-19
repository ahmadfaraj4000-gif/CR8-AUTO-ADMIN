import { batchCsv } from '../lib/couponBatch'
import { couponValue } from '../lib/couponValue'
import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'

const format = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short'
})

const easternDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/New_York' })
export default function Coupons({ bookings = [], onSelect }) {
  const [web,setWeb] = useState(false)
  return <>
    <div className="coupon-actions channel-switch" role="group" aria-label="Coupon channel">
      <button className={web?'ghost-btn':'primary-btn'} aria-pressed={!web} onClick={()=>setWeb(false)}>Email campaigns</button>
      <button className={web?'primary-btn':'ghost-btn'} aria-pressed={web} onClick={()=>setWeb(true)}>Website coupons</button>
    </div>
    <div hidden={web}><EmailCoupons bookings={bookings} onSelect={onSelect} /></div>
    {web && <WebsiteCoupons />}
  </>
}

function EmailCoupons({ bookings, onSelect }) {
  const [name,setName] = useState('')
  const [kind, setKind] = useState('dollar')
  const [amount, setAmount] = useState('')
  const [rows, setRows] = useState([])
  const [expires, setExpires] = useState('')
  const [editing, setEditing] = useState(null)
  const today = easternDay.format(new Date())
  const [quantity, setQuantity] = useState('1')
  const [limit,setLimit] = useState('1')
  const [unlimited,setUnlimited] = useState(false)
  const [customerLimit,setCustomerLimit] = useState('1')
  const [history,setHistory] = useState(null)
  const [batch, setBatch] = useState([])
  const [page, setPage] = useState(0)
  const request = useRef({})
  const total = Number(quantity)
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [loading, setLoading] = useState(true)

  function resetForm() {
    setName('')
    setQuantity('1')
    setLimit('1')
    setCustomerLimit('1')
    setUnlimited(false)
    setEditing(null)
    setKind('dollar')
    setAmount('')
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
      if (term) query = query.ilike(/^\d{1,6}$/.test(term) ? 'code' : term.includes('@') ? 'email' : 'coupon_name', '%' + term + '%')
      const result = await query
      if (!current) return
      setRows(result.data || [])
      if (result.error) setError(result.error.message)
      setLoading(false)
    }, 200)
    return () => { current = false; clearTimeout(timer) }
  }, [search, refresh, page])

  async function toggle(row) {
    setBusy(true)
    setError('')
    try {
      const {error} = await supabase.rpc('pause_email_coupon',{target:row.code,pause:!row.paused})
      if(error) throw error
      setRefresh(n=>n+1)
      setNotice(row.code + (row.paused ? ' reactivated' : ' paused'))
    } catch(e) { setError(e.message) } finally { setBusy(false) }
  }

  async function save(row) {
    if (busy) return
    if (row && !window.confirm(`Redeem ${couponValue(row.discount_type, row.discount)} coupon ${row.code}? This cannot be undone.`)) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const value = { kind, amount: Number(amount), total_limit:unlimited ? null : Number(limit), customer_limit:Number(customerLimit) }
      if (!row && !editing) {
        if (!name.trim() || !total || total > 500) throw new Error('Enter a name and a quantity from 1 to 500.')
        const args = { ...value, name:name.trim(), quantity:total, valid_through:expires }
        const signature = JSON.stringify(args)
        if (request.current.signature !== signature) request.current = { signature, id: crypto.randomUUID() }
        const result = await supabase.rpc('configure_email_coupon', { ...args, request_id: request.current.id })
        if (result.error) throw result.error
        if (result.data?.length !== total) throw new Error('Could not confirm the full batch. Retry with the same settings.')
        request.current = {}
        setBatch(total>1 ? result.data : [])
        setPage(0)
        resetForm()
        setNotice(total===1 ? 'Created ' + name.trim() + ' · ' + result.data[0].code : 'Created ' + total + ' codes.')
        setSearch('')
        setRefresh(n => n + 1)
        return
      }
      const { data, error } = row
        ? await supabase.rpc('manage_coupon', { redeem_code: row.code }).single()
        : await supabase.rpc('configure_email_coupon', { ...value, valid_through: expires, existing_code: editing }).single()
      if (error) throw error
      if (!row) { resetForm(); setSearch('') }
      setNotice((row ? 'Redeemed ' : 'Updated ') + data.code)
      setBatch(items => items.map(item => item.code === data.code ? data : item))
      setRefresh(n => n + 1)
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }

  return <>
    <section className="placeholder-card">
      <h2>{editing ? 'Edit coupon ' + editing : 'Create email coupons'}</h2>
      <p>{editing ? 'These changes apply to this code only.' : 'Send the same code with multiple invoices or estimates. Each successful booking counts as one use.'}</p>
      <form className="coupon-tools coupon-create" onSubmit={event => { event.preventDefault(); save() }}>
        {!editing && <>
          <label>Coupon name<input className="search-input" required maxLength={60} disabled={busy} placeholder="Winter repair special" value={name} onChange={e=>setName(e.target.value)} /></label>
          <label>Distinct codes<input className="search-input" required type="number" min="1" max="500" step="1" disabled={busy} value={quantity} onChange={e=>setQuantity(e.target.value)} /></label>
        </>}
        <label>Discount type
          <select className="search-input" disabled={busy} value={kind} onChange={event => { setKind(event.target.value); setAmount('') }}>
            <option value="dollar">Dollars ($)</option>
            <option value="percent">Percentage (%)</option>
          </select>
        </label>
        <label>{kind === 'percent' ? 'Percent off (%)' : 'Amount off ($)'}
          <input className="search-input" type="number" required inputMode="decimal" disabled={busy} min="0.01" max={kind === 'percent' ? 100 : 99999999.99} step="0.01" value={amount} onChange={event => setAmount(event.target.value)} />
        </label>
        <label>Valid through (Eastern)
          <input className="search-input" type="date" required disabled={busy} min={today} value={expires} onChange={event => setExpires(event.target.value)} />
        </label>
        <fieldset className="redemption-settings">
          <legend>Redemptions per code</legend>
          <div>
            <label>Total uses<input className="search-input" type="number" min="1" max="2147483647" required disabled={busy || unlimited} value={unlimited?'':limit} placeholder={unlimited?'Unlimited':''} onChange={e=>setLimit(e.target.value)} /></label>
            <label className="unlimited-option"><input type="checkbox" checked={unlimited} disabled={busy} onChange={e=>setUnlimited(e.target.checked)} />Unlimited total</label>
            <label>Uses per customer<input className="search-input" type="number" min="1" max={unlimited?2147483647:limit} required disabled={busy} value={customerLimit} onChange={e=>setCustomerLimit(e.target.value)} /></label>
          </div>
          <small>Customers must book with the email address that received the code.</small>
        </fieldset>
        <div className="coupon-actions">
          <button className="primary-btn"  disabled={busy}>{editing ? 'Update coupon' : total > 1 ? 'Generate ' + total + ' codes' : 'Generate code'}</button>
          {editing ? <button className="ghost-btn" type="button" disabled={busy} onClick={resetForm}>Cancel</button> : <small>Up to 500 distinct codes per batch</small>}
        </div>
      </form>
      <div role="status">{notice}</div>
      {!!batch.length && <BatchResults key={batch[0].batch_id} rows={batch} onClose={() => setBatch([])} />}
      {error && <div className="error-box" role="alert">{error}</div>}
    </section>
    <div className="coupon-tools">
      <input type="search" className="search-input" aria-label="Find coupon" placeholder="Find by name, code or email" value={search} onChange={event => { setSearch(event.target.value); setPage(0) }} />
      <span>Page {page+1} · Eastern time</span>
    </div>
    {history && <section className="placeholder-card redemption-history">
      <div className="coupon-actions"><strong>Bookings with {history}</strong>
        <button className="ghost-btn small" onClick={()=>setHistory(null)}>Close</button>
      </div>
      {!bookings.some(b=>b.coupon_code===history) && <p>No matching appointments in the current booking records.</p>}
      {bookings.filter(b=>b.coupon_code===history).map(b=>
        <button className="redemption-row" key={b.id} onClick={()=>onSelect(b)}>
          <span><strong>{b.name}</strong> · {b.email}</span>
          <span>{b.appointment_date} · {b.appointment_time} · {b.status}</span>
        </button>)}
    </section>}
    <div className="table-wrap">
      <table>
        <thead><tr><th>Email coupon</th><th>Redemptions</th><th>Per customer</th><th>Expires</th><th>Status</th><th>Action</th></tr></thead>
        <tbody>
          {loading || !rows.length ? <tr><td colSpan="6">{loading ? 'Loading…' : 'No coupons found.'}</td></tr> : rows.slice(0,50).map(row => {
            const count = row.redeemed_at ? 1 : row.uses || 0
            const status = row.redeemed_at ? 'Redeemed' : row.paused ? 'Paused' : row.max_uses!=null && count>=row.max_uses ? 'Limit reached' : Date.parse(row.expires_at) <= Date.now() ? 'Expired' : row.shared || row.email ? 'Active' : 'Available'
            return <tr key={row.code}>
              <td><strong>{row.coupon_name || 'Email coupon'}</strong><div>{row.code}</div><div className="cell-sub">{couponValue(row.discount_type, row.discount)} off</div></td><td><strong>{count} / {row.max_uses===null?'Unlimited':row.max_uses || 1}</strong>
                {row.max_uses!=null && <div className="cell-sub">{row.max_uses-count} remaining</div>}
                {count>0 && <button className="batch-link" onClick={()=>{setHistory(row.code);requestAnimationFrame(()=>document.querySelector('.redemption-history')?.scrollIntoView({block:'nearest'}))}}>View bookings</button>}
                {row.batch_id && <button className="batch-link" onClick={async () => {
                  const { data, error } = await supabase.from('coupons').select('*').eq('batch_id',row.batch_id).order('email').order('code')
                  if (error) return setError(error.message)
                  setBatch(data)
                  document.querySelector('.coupon-create')?.scrollIntoView()
                }}>View batch</button>}
                {!row.shared && row.email && <div className="cell-sub">{row.email}</div>}
              </td>
              <td>{row.per_customer || 1}</td><td>{format.format(new Date(Date.parse(row.expires_at) - 1))}</td>
              <td>{status}</td><td><div className="coupon-actions">
                {!row.redeemed_at && <button className="ghost-btn small" disabled={busy} onClick={() => {
                  setKind(row.discount_type)
                  setAmount(String(row.discount))
                  setEditing(row.code)
                  setUnlimited(row.max_uses===null)
                  setLimit(String(row.max_uses ?? Math.max(1,row.uses || 0)))
                  setCustomerLimit(String(row.per_customer || 1))
                  setExpires(status === 'Expired' ? '' : easternDay.format(new Date(Date.parse(row.expires_at) - 1)))
                  setNotice('')
                  setError('')
                  document.querySelector('.coupon-create select').focus()
                }}>Edit coupon</button>}
                {!row.redeemed_at && <button className="ghost-btn small" disabled={busy} onClick={()=>toggle(row)}>{row.paused?'Reactivate':'Pause'}</button>}
                {status === 'Active' && !row.shared && <button className="secondary-btn" disabled={busy || !!editing} onClick={() => save(row)}>Redeem</button>}</div></td>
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
      await navigator.clipboard.writeText(rows.map(r => (r.coupon_name || r.email) + '\t' + r.code).join('\n'))
      setMessage('Codes copied.')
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
    <ul>{rows.map(r => <li key={r.code}><strong>{r.code}</strong> {r.coupon_name || r.email} · {couponValue(r.discount_type,r.discount)} off · {r.redeemed_at ? 'Redeemed' : 'Expires ' + format.format(new Date(Date.parse(r.expires_at)-1))}</li>)}</ul>
  </section>
}

const placements = {
  listing:'Booking list only (no pop-up)',
  home:'Homepage',
  booking:'Booking page',
  both:'Both pages',
  hidden:'Code only (no promotion)'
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
    <p>Publish to activate a code. The latest active pop-up appears on every visit to the selected pages. Booking skips it when a discount code is already filled in.</p>
    <form className="coupon-tools coupon-create" key={edit?.code || 'draft'} onSubmit={e=>{
      e.preventDefault()
      const values=Object.fromEntries(new FormData(e.currentTarget))
      values.coupon_name=values.coupon_name.trim() || null
      if(values.code) values.code=values.code.toUpperCase()
      if(values.discount_type==='percent' && Number(values.discount)>100) return setError('Enter a percentage up to 100.')
      change(values,edit?.code,e.currentTarget)
    }}>
      <label>Coupon name (optional)<input className="search-input" name="coupon_name" maxLength={60} defaultValue={edit?.coupon_name || ''} placeholder="Winter repairs" /></label>
      {!edit && <label>Code<input name="code" required className="search-input" pattern="[a-zA-Z][a-zA-Z0-9]{2,19}" title="Start with a letter. Use 3 to 20 letters or digits." placeholder="SPRING25" /></label>}
      <label>Discount type<select name="discount_type" className="search-input" defaultValue={edit?.discount_type}>
        <option value="dollar">Dollars ($)</option><option value="percent">Percentage (%)</option>
      </select></label>
      <label>Amount<input className="search-input" type="number" min="0.01" step="0.01" name="discount" required defaultValue={edit?.discount}/></label>
      <label>Show on<select className="search-input" name="placement" defaultValue={edit?.placement || 'listing'}>
        {Object.entries(placements).map(([value,title])=><option key={value} value={value}>{title}</option>)}
      </select></label>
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
        <div><strong>{row.coupon_name && row.coupon_name + ' · '}{row.code} · {couponValue(row.discount_type,row.discount)} off</strong>
          <div>{ended ? row.valid_through<today?'Expired':'Limit reached' : row.published?'Published':'Unpublished'} · {placements[row.placement]} · Through {row.valid_through} · {row.uses} of {row.max_uses} bookings</div>
        </div>
        <div className="coupon-actions">
          <button className="ghost-btn" disabled={busy} onClick={()=>setEdit(row)}>Edit</button>
          <button className="ghost-btn" disabled={busy || (!row.published && ended)} onClick={()=>change({published:!row.published},row.code)}>{row.published?'Unpublish':'Publish'}</button>
        </div>
      </div>
    })}
  </section>
}
