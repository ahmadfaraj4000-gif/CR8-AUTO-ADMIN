import { documentEmail, bookingEmail } from '../lib/documentMail'
import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { couponValue } from '../lib/couponValue'

export default function DocumentEmail({ record, canIssueCoupons, sent, onCancel, onSend, total }) {
  const [preview, setPreview] = useState(null)
  const dialog = useRef(null)
  const { invoice } = record
  const recipient = invoice.customerEmail.trim()
  const [mode, setMode] = useState('none')
  const [expires, setExpires] = useState('')
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/New_York' }).format(new Date())
  const [kind, setKind] = useState('dollar')
  const [amount, setAmount] = useState('')
  const [available, setAvailable] = useState([])
  const [loading, setLoading] = useState(canIssueCoupons)
  const [problem, setProblem] = useState('')
  const [request] = useState(() => crypto.randomUUID())
  const selected = available.find(c => c.code === mode)

  useEffect(() => {
    const modal = dialog.current
    modal.showModal()
    let active = true
    async function load() {
      try {
        const [defaults, codes] = await Promise.all([
          supabase.rpc('estimate_offer'),
          supabase.from('coupons').select('code,discount_type,discount,expires_at,email_document_id,estimate_id,email_lead_id')
            .eq('email', recipient.toLowerCase()).is('redeemed_at',null).gt('expires_at',new Date().toISOString())
            .order('created_at',{ascending:false})
        ])
        if (!active) return
        if (defaults.error || codes.error) throw new Error()
        setKind(defaults.data.discount_type)
        setAmount(String(defaults.data.discount))
        const valid = codes.data.filter(c => {
          const lead = c.estimate_id || c.email_lead_id
          return !lead || !invoice.estimateLeadId || lead === invoice.estimateLeadId
        })
        setAvailable(valid)
        const prior = valid.find(c => c.email_document_id === record.id)
        if (prior) setMode(prior.code)
        else if (record.documentType === 'estimate' && !sent) setMode('new')
      } catch {
        if (active) setProblem('Coupons could not be loaded. Reopen to retry or send without a coupon.')
      } finally {
        if (active) setLoading(false)
      }
    }
    if (canIssueCoupons) load()
    return () => { active = false; modal.close() }
  }, [])

  function submit(event) {
    event.preventDefault()
    const offer = mode === 'none' ? null : {
      issuance: request,
      kind: selected?.discount_type || kind,
      amount: Number(selected?.discount ?? amount),
      existing: selected?.code,
      validThrough: selected ? null : expires
    }
    const coupon = offer ? selected || {
      code: '••••••', discount_type: kind, discount: Number(amount),
      expires_at: expires + 'T23:59:59Z'
    } : undefined
    const message = bookingEmail(documentEmail(record), coupon, mode === 'new' ? expires : undefined)
    setPreview({ ...message, offer })
    dialog.current.scrollTop = 0
  }

  return <dialog ref={dialog} className={'document-email no-print' + (preview ? ' reviewing' : '')} onCancel={onCancel} aria-labelledby="email-title">
    {preview ? <div className="mail-review">
      <header><h2 id="email-title">Email preview</h2>
        <button type="button" className="ghost-btn" aria-label="Close preview" onClick={onCancel}>×</button>
      </header>
      <div><strong>To</strong> {recipient}<br/><strong>Subject</strong> {preview.subject}</div>
      <small>Attachments · {record.documentType === 'invoice' ? 'Invoice' : 'Estimate'}.pdf{preview.offer && ' · Booking coupon.pdf'}
        {mode === 'new' && ' · The code is generated when you send.'}</small>
      <iframe title="Customer email" sandbox="" srcDoc={preview.htmlContent.replaceAll('href=', 'data-href=')} />
      <div className="coupon-actions">
        <button type="button" className="ghost-btn" onClick={() => setPreview(null)}>Back</button>
        <button type="button" className="primary-btn" onClick={() => onSend(preview.offer)}>Send {record.documentType}</button>
      </div>
    </div> : <form onSubmit={submit}>
      <h2 id="email-title">{sent ? 'Send another copy' : 'Email ' + record.documentType}</h2>
      <div><strong>{recipient}</strong><br/>{[invoice.customerName, invoice.vehicle].filter(Boolean).join(' · ')}</div>
      <div>{invoice.invoiceNumber} · {total}</div>
      {loading && <span role="status">Checking available coupons…</span>}
      {problem && <span role="alert">{problem}</span>}
      {canIssueCoupons && !loading && !problem && <>
        <label>Booking coupon
          <select value={mode} onChange={e => setMode(e.target.value)}>
            <option value="none">Send without a coupon</option>
            <option value="new">Create a new coupon</option>
            {available.map(c => <option key={c.code} value={c.code}>Use {c.code} · {couponValue(c.discount_type,c.discount)} off</option>)}
          </select>
        </label>
        {mode === 'new' && <div className="email-offer">
          <label>Discount type<select value={kind} onChange={e => { setKind(e.target.value); setAmount('') }}>
            <option value="dollar">Dollars ($)</option><option value="percent">Percentage (%)</option>
          </select></label>
          <label>{kind === 'percent' ? 'Percent off' : 'Amount off'}<input type="number" required inputMode="decimal" min="0.01" max={kind === 'percent' ? 100 : 99999999.99} step="0.01" value={amount} onChange={e => setAmount(e.target.value)} /></label>
        </div>}
        {mode === 'new' && <label>Valid through (Eastern time)
          <input type="date" required min={today} value={expires} onChange={e => setExpires(e.target.value)} />
        </label>}
        {selected && <small>Valid through {new Date(Date.parse(selected.expires_at)-1).toLocaleString('en-US',{timeZone:'America/New_York',dateStyle:'medium',timeStyle:'short'})} Eastern.</small>}
      </>}
      <small>Attaching the {record.documentType} PDF{mode !== 'none' && ' and a separate coupon PDF'}. {mode !== 'none' && 'The booking coupon does not change the total.'}</small>
      <div className="coupon-actions">
        <button type="button" onClick={onCancel} className="ghost-btn">Cancel</button>
        <button type="submit" className="primary-btn" disabled={loading}>Preview email</button>
      </div>
    </form>}
  </dialog>
}
