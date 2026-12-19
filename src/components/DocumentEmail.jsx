import logo from '../assets/logo.png'
import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { documentEmail, bookingEmail } from '../lib/documentMail'
import { couponValue } from '../lib/couponValue'

const day = new Intl.DateTimeFormat('sv-SE', {timeZone:'America/New_York'})
const validThrough = c => day.format(new Date(Date.parse(c.expires_at)-1))
const option = c => <option key={c.code} value={c.code}>
  {c.coupon_name || 'Customer coupon'} · {couponValue(c.discount_type,c.discount)} off · {c.code} · through {validThrough(c)}
</option>

export default function DocumentEmail({ record, canIssueCoupons, onCancel, onSend }) {
  const dialog = useRef(null)
  const recipient = record.invoice.customerEmail.trim()
  const [codes,setCodes] = useState([])
  const [loading,setLoading] = useState(canIssueCoupons)
  const [error,setError] = useState('')
  const [choice,setChoice] = useState('')
  const [request] = useState(() => crypto.randomUUID())
  const selected = codes.find(c=>c.code===choice)
  const message = bookingEmail(documentEmail(record),selected)
  const ready = codes.filter(c=>!c.email)
  const assigned = codes.filter(c=>c.email)

  useEffect(()=>{
    const modal = dialog.current
    modal.showModal()
    let active = true
    async function list(assigned) {
      const rows = []
      for (let offset=0;;offset+=500) {
        let query = supabase.from('coupons')
          .select('code,coupon_name,email,discount_type,discount,expires_at,estimate_id,email_lead_id')
          .is('redeemed_at',null).gt('expires_at',new Date().toISOString())
        query = assigned ? query.eq('email',recipient.toLowerCase()) : query.is('email',null)
        const {data,error} = await query.order('coupon_name').order('code').range(offset,offset+499)
        if(error) throw error
        rows.push(...data)
        if(data.length<500 || !active) return rows
      }
    }
    if(canIssueCoupons) Promise.all([list(false),list(true)]).then(groups=>{
      if(active) setCodes(groups.flat().filter(c=>{
        const lead = c.estimate_id || c.email_lead_id
        return !lead || !record.invoice.estimateLeadId || lead===record.invoice.estimateLeadId
      }))
    }).catch(()=>{if(active) setError('Unable to load coupons. Reopen to retry or send without one.')})
      .finally(()=>{if(active) setLoading(false)})
    return ()=>{active=false;modal.close()}
  },[])

  function send() {
    if(selected && Date.parse(selected.expires_at)<=Date.now()) {
      setError('This coupon has expired. Choose another or send without one.')
      return
    }
    onSend(selected ? {issuance:request,kind:selected.discount_type,amount:Number(selected.discount),
      existing:selected.code,validThrough:validThrough(selected)} : null)
  }

  return <dialog ref={dialog} className="document-email reviewing no-print" onCancel={onCancel} aria-labelledby="email-title">
    <div className="mail-review">
      <header><h2 id="email-title">Email preview</h2>
        <button type="button" className="ghost-btn" aria-label="Close preview" onClick={onCancel}>×</button>
      </header>
      <div className="mail-summary"><strong>To</strong> {recipient}<br/><strong>Subject</strong> {message.subject}</div>
      <div className="mail-controls">
        {canIssueCoupons && <label>Attach a coupon
          <select disabled={loading} value={choice} onChange={e=>{setChoice(e.target.value);setError('')}}>
            <option value="">{loading?'Loading coupons…':'No coupon'}</option>
            {!!ready.length && <optgroup label="Available email coupons">{ready.map(option)}</optgroup>}
            {!!assigned.length && <optgroup label="Already assigned to this customer">{assigned.map(option)}</optgroup>}
          </select>
        </label>}
        {error ? <small role="alert">{error}</small> : canIssueCoupons && !loading && !codes.length &&
          <small>Create a coupon under Coupons → Email campaigns.</small>}
        <small>Attachments · {record.documentType==='invoice'?'Invoice':'Estimate'}.pdf{selected && ' · Booking coupon '+selected.code+'.pdf'}</small>
      </div>
      <iframe title="Customer email" sandbox="" srcDoc={message.htmlContent.replace('https://cr8autos.com/logo-header-transparent.png',logo).replaceAll('href=', 'data-href=')} />
      <div className="coupon-actions">
        <button type="button" className="ghost-btn" onClick={onCancel}>Cancel</button>
        <button type="button" className="primary-btn" disabled={loading} onClick={send}>Send {record.documentType}</button>
      </div>
    </div>
  </dialog>
}
