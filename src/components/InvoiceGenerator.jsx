import DocumentEmail from './DocumentEmail'
import { groupCustomers, matchesCustomer, documentCustomer } from '../lib/customerDirectory'
import logo from '../assets/logo.png'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { formatInvoiceDate, newLineItem, todayISO } from '../lib/invoiceDraft'
import useInvoiceHistory from '../lib/useInvoiceHistory'
import { blankDocument, createRecord, addPayment, voidPayment, invoiceTotals, invoiceStatus, matchingHistory, importRecords, readHistory, LEGACY_BACKUP_KEY, RECORD_PREFIX } from '../lib/invoiceHistory'
import { supabase } from '../lib/supabase'
import { fromCloud } from '../lib/invoiceSync'

const currency = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD'
})

function money(value) {
  const number = Number(value || 0)
  return currency.format(Number.isFinite(number) ? number : 0)
}

function customerKey(customer) {
  return [
    customer.customerName || customer.name,
    customer.customerPhone || customer.phone,
    customer.customerEmail || customer.email,
    customer.vehicle,
    customer.vin
  ]
    .filter(Boolean)
    .join('|')
    .toLowerCase()
}

function normalizeCustomer(customer) {
  return {
    id: customer.id || customerKey(customer) || crypto.randomUUID(),
    name: customer.customerName || customer.name || '',
    phone: customer.customerPhone || customer.phone || '',
    email: customer.customerEmail || customer.email || '',
    address: customer.customerAddress || customer.address || '',
    vehicle: customer.vehicle || '',
    vin: customer.vin || '',
    mileage: customer.mileage || '',
    plate: customer.plate || '',
    source: customer.source || 'invoice',
    updatedAt: customer.updatedAt || new Date().toISOString()
  }
}

function downloadBackup() {
  const data = { version: 1, exportedAt: new Date().toISOString(), records: readHistory(), legacyDraft: localStorage.getItem(LEGACY_BACKUP_KEY) }
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `CR8-invoices-${todayISO()}.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function InvoiceGenerator(props) {
  const store = useInvoiceHistory()
  if (store.recovery) return <section className="invoice-module"><h2>Invoice recovery needed</h2><p role="alert">{store.error}</p><p>Do not clear browser data. The original draft is still stored in this browser.</p></section>
  return <InvoiceEditor {...props} store={store} />
}

function InvoiceEditor({ canIssueCoupons, customers = [], onCustomerSaved, store }) {
  const [invoiceView, setInvoiceView] = useState('edit')
  const [historyFilter, setHistoryFilter] = useState('all')
  const [historySearch, setHistorySearch] = useState('')
  const [browsing, setBrowsing] = useState(false)
  const toolbar = useRef(null)
  const documentHeading = useRef(null)
  const focusDocument = useRef(false)
  const [notice, setNotice] = useState('')
  const [payment, setPayment] = useState({ amount: '', date: todayISO(), method: 'Cash', reference: '', note: '' })
  const [voidId, setVoidId] = useState('')
  const [voidReason, setVoidReason] = useState('')
  const emailField = useRef(null)
  const [emailRevision, setEmailRevision] = useState(null)
  const [sending, setSending] = useState(false)
  const [sentRevision, setSentRevision] = useState('')
  const [closing, setClosing] = useState(false)
  const { record, history, resume } = store
  const dashboard = !record
  const { documentType, invoice, items } = record || { invoice: {}, items: [] }
  const setInvoice = (change) => store.edit(old => ({ invoice: typeof change === 'function' ? change(old.invoice) : change }))
  const setItems = (change) => store.edit(old => ({ items: typeof change === 'function' ? change(old.items) : change }))
  const documentLabel = documentType === 'estimate' ? 'Estimate' : 'Invoice'
  const documentLabelUpper = documentLabel.toUpperCase()
  const totals = record && invoiceTotals(record)
  const relatedHistory = matchingHistory(history, invoice, invoice)
  const visibleHistory = (historyFilter === 'vehicle' ? relatedHistory : history)
    .filter(saved => !['invoice', 'estimate'].includes(historyFilter) || saved.documentType === historyFilter)
    .filter(saved => historyFilter !== 'partial' || invoiceStatus(saved) === 'Partially paid')
    .filter(saved => [saved.invoice.invoiceNumber, saved.invoice.customerName, saved.invoice.customerPhone, saved.invoice.vehicle, saved.invoice.vin, saved.invoice.plate].join(' ').toLowerCase().includes(historySearch.toLowerCase()))

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 6000)
    return () => window.clearTimeout(timer)
  }, [notice])

  useLayoutEffect(() => {
    if (!focusDocument.current || browsing) return
    focusDocument.current = false
    const heading = documentHeading.current || toolbar.current
    heading.focus({ preventScroll: true })
    const top = toolbar.current.getBoundingClientRect().top
    const inset = window.matchMedia('(max-width: 900px)').matches ? 96 : 12
    if (top < inset) toolbar.current.scrollIntoView({ block: 'start', behavior: 'instant' })
  })

  function returnToDocument() {
    focusDocument.current = true
    setBrowsing(false)
  }

  function openInvoice(saved) {
    if (store.open(saved)) {
      setInvoiceView('edit')
      setPayment({ amount: '', date: todayISO(), method: 'Cash', reference: '', note: '' })
      setVoidId('')
      setNotice('')
      returnToDocument()
    }
  }

  async function importBackup(event) {
    const file = event.target.files?.[0]
    if (!file) return
    try {
      const count = importRecords(JSON.parse(await file.text()))
      await store.refresh()
      setNotice(`Recovered ${count} invoice${count === 1 ? '' : 's'} from the backup. Existing invoices were retained.`)
    } catch (error) { store.setError(error.message) }
    event.target.value = ''
  }

  async function openSharedVersion() {
    try {
      const { data, error } = await supabase.from('invoices').select('id, revision, document').eq('id', record.id).single()
      if (error) throw error
      // Preserve conflicting local work as a separate recovery copy before opening the shared invoice.
      const copy = { ...record, id: crypto.randomUUID(), baseRevision: null, dirty: true, recoveredFrom: record.id,
        invoice: { ...record.invoice, invoiceNumber: record.invoice.invoiceNumber + '-LOCAL-COPY' } }
      localStorage.setItem(RECORD_PREFIX + copy.id, JSON.stringify(copy))
      if (!store.change(fromCloud(data))) return
      returnToDocument()
      setNotice('Opened the shared version. Your previous edits are retained as a LOCAL-COPY in history; compare before recording further payments.')
    } catch (error) { store.setError(error.message) }
  }

  const customerOptions = useMemo(() => groupCustomers([
    ...customers, ...history.filter(saved => saved.id !== record?.id && (saved.invoice.customerName || saved.invoice.customerPhone || saved.invoice.customerEmail)).map(saved => normalizeCustomer({ ...saved.invoice, updatedAt: saved.updatedAt }))
  ]), [customers, history, record?.id])

  function fillCustomer(customer, vehicle) {
    const fields = documentCustomer(customer, vehicle)
    fields.estimateLeadId = vehicle?.estimateLeadId || null
    if ((invoice.customerName || invoice.customerPhone || invoice.customerEmail || invoice.vehicle || invoice.vin) &&
      !window.confirm('Replace the customer and vehicle on this document? Charges and payments will stay unchanged.')) return false
    const saved = setInvoice(current => ({ ...current, ...fields }))
    if (saved) {
      setHistorySearch('')
      setHistoryFilter('all')
    }
    return saved
  }

  function updateInvoice(field, value) {
    setInvoice((current) => ({ ...current, [field]: value }))
  }

  function updateItem(id, field, value) {
    setItems((current) =>
      current.map((item) =>
        item.id === id ? { ...item, [field]: value } : item
      )
    )
  }

  function addItem(type) {
    setItems((current) => [...current, newLineItem(type)])
  }

  function removeItem(id) {
    setItems((current) => current.filter((item) => item.id !== id))
  }

  function showDashboard() {
    store.show(null)
    setHistoryFilter('all')
    setHistorySearch('')
    setNotice('')
    returnToDocument()
  }

  async function saveAndClose() {
    setClosing(true)
    try {
      if (await store.saveAndClose()) {
        saveCustomer()
        showDashboard()
      }
    } finally {
      setClosing(false)
    }
  }

  function emailDocument() {
    const recipient = (invoice.customerEmail || '').trim()
    if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(recipient)) {
      setInvoiceView('edit')
      window.requestAnimationFrame(() => {
        emailField.current?.focus()
        emailField.current?.reportValidity()
      })
      setNotice('Enter the customer’s email address before sending.')
      return
    }
    if (!items.some(item => item.description?.trim() || Number(item.rate))) {
      setNotice('Add a charge before emailing this document.')
      return
    }
    setEmailRevision(record.revision)
  }

  async function sendDocument(offer) {
    setEmailRevision(null)
    if (emailRevision !== record.revision) return
    const recipient = invoice.customerEmail.trim()
    setSending(true)
    setNotice('')
    try {
      if (!(await store.sync(record))) return
      const { data, error } = await supabase.functions.invoke('send-cr8-notifications', {
        headers: { 'x-cr8-document': 'email' },
        body: { id: record.id, revision: record.revision, recipient, offer }
      })
      if (error) {
        if ([401,403].includes(error.context?.status)) throw new Error('Sign in again to email documents.')
        throw new Error('Email delivery could not be confirmed. Check before retrying.')
      }
      if (data?.status !== 'accepted') {
        const problems = {
          coupon: 'Coupon unavailable or changed. Check Coupons before trying again.',
          stale: 'This document changed. Refresh history and review it before sending.',
          recipient: 'Check the saved customer email and try again.',
          empty: 'Add a charge before sending.',
          limit: 'The shop has reached its daily email limit. Try again later.',
          duplicate: 'A send was already attempted for this version. Wait a minute before retrying.'
        }
        throw new Error(problems[data?.status] || 'Email delivery could not be confirmed. Check before retrying.')
      }
      setSentRevision(record.revision)
      setNotice(`${documentLabel} submitted for delivery to ${recipient}.`)
    } catch (error) {
      store.setError(error.message)
    } finally {
      setSending(false)
    }
  }

  function startBlank(type) {
    store.show(blankDocument(type))
    setInvoiceView('edit')
    setPayment({ amount: '', date: todayISO(), method: 'Cash', reference: '', note: '' })
    setVoidId('')
    setNotice('')
    setHistoryFilter('all')
    setHistorySearch('')
    returnToDocument()
  }

  function startNewInvoice(context = {}) {
    const next = createRecord(invoice.invoiceNumber)
    next.documentType = documentType
    next.invoice = { ...next.invoice, ...context }
    if (store.change(next)) {
      setInvoiceView('edit')
      setPayment({ amount: '', date: todayISO(), method: 'Cash', reference: '', note: '' })
      setVoidId('')
      setNotice('')
      returnToDocument()
    }
  }

  function recordPayment(event) {
    event.preventDefault()
    try {
      if (store.change(current => addPayment(current, payment))) {
        setPayment({ amount: '', date: todayISO(), method: 'Cash', reference: '', note: '' })
        setNotice('Payment recorded. The paid amount and balance have been updated.')
      }
    } catch (error) { store.setError(error.message) }
  }

  function saveCustomer() {
    const customer = normalizeCustomer({
      customerName: invoice.customerName,
      customerPhone: invoice.customerPhone,
      customerEmail: invoice.customerEmail,
      customerAddress: invoice.customerAddress,
      vehicle: invoice.vehicle,
      vin: invoice.vin,
      mileage: invoice.mileage,
      plate: invoice.plate
    })

    if (!customer.name && !customer.phone && !customer.email) return
    onCustomerSaved?.(customer)
  }

  return (
    <section className="invoice-module" inert={closing || sending ? '' : undefined} aria-busy={closing || sending}>
      <section ref={toolbar} tabIndex={-1} className="document-toolbar no-print" aria-label="Invoice and estimate controls"
        onKeyDown={event => { if (browsing && event.key === 'Escape') returnToDocument() }}>
        <div className={dashboard ? 'document-finder document-home' : 'document-finder'}>
          <label className="document-search">
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="10" cy="10" r="7" /><path d="m15 15 6 6" />
            </svg>
            <input type="search" aria-label="Search invoices and estimates" aria-controls="invoice-history"
              placeholder="Search" value={dashboard || browsing ? historySearch : ''}
              onFocus={() => setBrowsing(!dashboard)} onClick={() => setBrowsing(!dashboard)}
              onChange={event => { setHistorySearch(event.target.value); setBrowsing(!dashboard) }} />
            <span aria-hidden="true">Find an invoice or estimate</span>
          </label>
          {dashboard ? <div className="document-create">
            <button className="primary-btn" onClick={() => startBlank('invoice')}>+ New Invoice</button>
            <button className="ghost-btn" onClick={() => startBlank('estimate')}>+ New Estimate</button>
          </div> : browsing
            ? <button className="ghost-btn" onClick={returnToDocument}>Done</button>
            : <button className="ghost-btn" onClick={showDashboard}>All documents</button>}
        </div>
        {dashboard && resume && !historySearch && historyFilter === 'all' &&
          <button className="document-resume" onClick={() => openInvoice(resume)}>
            <span><strong>{[resume.invoice.customerName || 'Unnamed customer', resume.invoice.vehicle].filter(Boolean).join(' · ')}</strong>
              <small>{resume.documentType === 'estimate' ? 'Estimate' : 'Invoice'} {resume.invoice.invoiceNumber} · {new Date(resume.updatedAt).toLocaleString()}</small>
            </span>
            <strong>Continue Editing</strong>
          </button>}
        <section key={dashboard ? 'home' : 'finder'} id="invoice-history" className="invoice-history" aria-label="Saved invoices and estimates" hidden={!dashboard && !browsing}>
          <div className="invoice-history-filters">
            <span role="status">{dashboard && !historySearch && historyFilter === 'all' ? 'Recent documents' : <>{visibleHistory.length} {visibleHistory.length === 1 ? 'document' : 'documents'}</>}</span>
            <select aria-label="Filter saved documents" value={historyFilter} onChange={event => setHistoryFilter(event.target.value)}>
              <option value="all">All documents</option>
              <option value="invoice">Invoices</option>
              <option value="estimate">Estimates</option>
              <option value="partial">Partially paid invoices</option>
              {record && <option value="vehicle">This customer and vehicle</option>}
            </select>
          </div>
          <p className="history-hint">Search by customer, phone, vehicle, VIN, plate or document number.</p>
          <div className="invoice-history-list">
            {visibleHistory.length ? visibleHistory.map(saved => {
              const amounts = invoiceTotals(saved)
              return <button key={saved.id} className="invoice-history-card" aria-current={saved.id === record?.id ? 'true' : undefined} onClick={() => openInvoice(saved)}>
                <span className="history-person">
                  <strong>{saved.invoice.customerName || 'Unnamed customer'}</strong>
                  <span>{saved.invoice.vehicle || 'No vehicle'} · {formatInvoiceDate(saved.invoice.invoiceDate)}</span>
                </span>
                <span className="history-number">
                  <strong>{saved.invoice.invoiceNumber}</strong>
                  <span>{invoiceStatus(saved)}{saved.dirty ? ' · Browser copy' : ''}</span>
                </span>
                <span className="history-amount">
                  <strong>{money(amounts.total)}</strong>
                  {saved.documentType === 'invoice' && <span>Paid {money(amounts.amountPaid)} · {amounts.credit > 0 ? 'Credit ' + money(amounts.credit) : 'Due ' + money(amounts.balanceDue)}</span>}
                </span>
                <span className="history-edit">Edit</span>
              </button>
            }) : <p className="muted">{history.length ? 'No documents match this search.' : 'No saved invoices or estimates yet.'}</p>}
          </div>
          <details className="history-options">
            <summary>History tools</summary>
            <div className="history-tools" role="group" aria-label="History tools">
              <button className="ghost-btn small" onClick={store.refresh}>Refresh history</button>
              <button className="ghost-btn small" onClick={() => { try { downloadBackup() } catch (error) { store.setError(error.message) } }}>Export backup</button>
              <label className="ghost-btn small invoice-import">Import backup<input type="file" accept=".json,application/json" onChange={importBackup} /></label>
              {record && <button className="ghost-btn small" onClick={() => startNewInvoice({ customerName: invoice.customerName, customerPhone: invoice.customerPhone, customerEmail: invoice.customerEmail, customerAddress: invoice.customerAddress, vehicle: invoice.vehicle, vin: invoice.vin, mileage: invoice.mileage, plate: invoice.plate })}>New {documentLabel.toLowerCase()} for this customer and vehicle</button>}
            </div>
          </details>
        </section>
        {record && <div className="document-current" hidden={browsing}>
          <div className="document-identity">
            <h2 ref={documentHeading} tabIndex={-1}>{!record.id && 'New '}{documentLabel} <span>{invoice.invoiceNumber}</span></h2>
            <div className="document-customer">{[invoice.customerName, invoice.vehicle].filter(Boolean).join(' · ') || 'No customer selected'}</div>
            <div className="document-save-status" role="status">{record.id ? store.status : 'Autosave starts with your first edit'}</div>
          </div>
          <div className="document-controls">
            <div className="document-views" role="group" aria-label="Document view">
              <button aria-pressed={invoiceView === 'edit'} onClick={() => setInvoiceView('edit')}>Edit</button>
              <button aria-pressed={invoiceView === 'preview'} onClick={() => setInvoiceView('preview')}>Preview</button>
            </div>
            <div className="document-outputs">
              <button className="ghost-btn" disabled={!record.id || closing} onClick={saveAndClose}>{closing ? 'Saving…' : 'Save & Close'}</button>
              <button className="ghost-btn" disabled={sending || closing} onClick={emailDocument}>{sending ? 'Sending…' : 'Email'}</button>
              <button className="primary-btn" disabled={!record.id || closing} onClick={() => { saveCustomer(); store.sync(); setInvoiceView('preview'); setTimeout(() => window.print(), 80) }}>Print</button>
            </div>
          </div>
        </div>}
      </section>
      {store.error ? <div className="invoice-error no-print" role="alert"><p>{store.error}</p><button className="ghost-btn small" onClick={store.refresh}>Retry shared storage</button>{record && store.error.includes(`Invoice ${record.invoice.invoiceNumber} changed on another device`) ? <button className="ghost-btn small" onClick={openSharedVersion}>Open shared version and keep my copy</button> : null}</div> : null}
      {notice && <div className="invoice-notice no-print"><span role="status">{notice}</span><button aria-label="Dismiss notification" onClick={() => setNotice('')}>×</button></div>}
      {record && <>
      {emailRevision && emailRevision === record.revision &&
        <DocumentEmail record={record} canIssueCoupons={canIssueCoupons} sent={sentRevision===record.revision}
          total={money(totals.total)} onCancel={() => setEmailRevision(null)} onSend={sendDocument} />}
      <div className="invoice-workspace" hidden={browsing}>
        <div className={`invoice-form no-print ${invoiceView === 'edit' ? 'active' : ''}`}>
          <div className="invoice-form-section document-details">
            <h3>{documentLabel} Details</h3>
            <div className="invoice-form-grid">
              <label>
                Document type
                <select value={documentType} onChange={event => record.id ? store.edit({ documentType: event.target.value }) : startBlank(event.target.value)}>
                  <option value="invoice">Invoice</option>
                  <option value="estimate" disabled={record.payments.some(payment => !payment.voidedAt)}>Estimate</option>
                </select>
              </label>
              <label>
                {documentLabel} Date
                <input type="date" value={invoice.invoiceDate} onChange={(e) => updateInvoice('invoiceDate', e.target.value)} />
              </label>
              <label>
                Due Date
                <input type="date" value={invoice.dueDate} onChange={(e) => updateInvoice('dueDate', e.target.value)} />
              </label>
              <label>
                NY TAX
                <input type="number" step="0.01" value={invoice.taxRate} onChange={(e) => updateInvoice('taxRate', e.target.value)} />
              </label>
            </div>
          </div>

          <div className="invoice-form-section">
            <div className="invoice-section-title-row">
              <h3>Customer</h3>
              <button className="ghost-btn small" onClick={saveCustomer}>Save Customer</button>
            </div>
            <CustomerLookup key={record.id || 'new'} customers={customerOptions} onChoose={fillCustomer} />
            <div className="invoice-form-grid">
              <label>
                Name
                <input value={invoice.customerName} onChange={(e) => updateInvoice('customerName', e.target.value)} />
              </label>
              <label>
                Phone
                <input value={invoice.customerPhone} onChange={(e) => updateInvoice('customerPhone', e.target.value)} />
              </label>
              <label>
                Email
                <input ref={emailField} type="email" value={invoice.customerEmail} onChange={(e) => updateInvoice('customerEmail', e.target.value)} />
              </label>
              <label>
                Address
                <input value={invoice.customerAddress} onChange={(e) => updateInvoice('customerAddress', e.target.value)} />
              </label>
            </div>
          </div>

          <div className="invoice-form-section">
            <h3>Vehicle</h3>
            <div className="invoice-form-grid">
              <label>
                Vehicle
                <input placeholder="2018 Toyota Camry" value={invoice.vehicle} onChange={(e) => updateInvoice('vehicle', e.target.value)} />
              </label>
              <label>
                VIN
                <input value={invoice.vin} onChange={(e) => updateInvoice('vin', e.target.value)} />
              </label>
              <label>
                Mileage
                <input value={invoice.mileage} onChange={(e) => updateInvoice('mileage', e.target.value)} />
              </label>
              <label>
                Plate
                <input value={invoice.plate} onChange={(e) => updateInvoice('plate', e.target.value)} />
              </label>
            </div>
          </div>

          <div className="invoice-form-section">
            <div className="invoice-section-title-row">
              <h3>Charges</h3>
              <div className="invoice-mini-actions">
                <button className="ghost-btn small" onClick={() => addItem('part')}>+ Part</button>
                <button className="ghost-btn small" onClick={() => addItem('labor')}>+ Labor</button>
                <button className="ghost-btn small" onClick={() => addItem('other')}>+ Other</button>
              </div>
            </div>

            <div className="line-item-editor">
              {items.map((item) => (
                <div className="line-item-row" key={item.id}>
                  <select aria-label="Charge type" value={item.type} onChange={(e) => updateItem(item.id, 'type', e.target.value)}>
                    <option value="part">Part</option>
                    <option value="labor">Labor</option>
                    <option value="other">Other</option>
                  </select>
                  <input
                    placeholder="Description"
                    value={item.description}
                    onChange={(e) => updateItem(item.id, 'description', e.target.value)}
                  />
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Qty/Hrs"
                    value={item.quantity}
                    onChange={(e) => updateItem(item.id, 'quantity', e.target.value)}
                  />
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Rate"
                    value={item.rate}
                    onChange={(e) => updateItem(item.id, 'rate', e.target.value)}
                  />
                  <strong>{money(Number(item.quantity || 0) * Number(item.rate || 0))}</strong>
                  <button className="ghost-btn small" onClick={() => removeItem(item.id)}>Remove</button>
                </div>
              ))}
            </div>
          </div>

          <div className="invoice-form-section">
            <h3>Adjustments</h3>
            <div className="invoice-form-grid">
              <label>
                Discount
                <input type="number" step="0.01" value={invoice.discount} onChange={(e) => updateInvoice('discount', e.target.value)} />
              </label>
              <label>
                Amount Paid
                <input type="number" step="0.01" value={totals.amountPaid} readOnly title="Calculated from payment history" />
              </label>
            </div>
          </div>

          <div className="invoice-form-section">
            <h3>Payment History</h3>
            <p><strong>Paid {money(totals.amountPaid)} · Balance due {money(totals.balanceDue)}</strong>{totals.credit > 0 ? ` · Credit ${money(totals.credit)}` : ''}</p>
            {record.payments.length ? record.payments.map(entry => <div className="invoice-payment" key={entry.id}>
              <strong>{money(entry.amount)} · {entry.method}{entry.voidedAt ? ' · VOIDED' : ''}</strong>
              <span>{entry.date ? formatInvoiceDate(entry.date) : 'Payment date not recorded'}{entry.reference ? ` · Reference: ${entry.reference}` : ''}</span>
              {entry.note ? <span>{entry.note}</span> : null}
              {entry.voidedAt ? <span>Void reason: {entry.voidReason}</span> : <button className="ghost-btn small" onClick={() => { setVoidId(entry.id); setVoidReason('') }}>Void payment</button>}
              {voidId === entry.id ? <div><label>Reason for voiding<input value={voidReason} onChange={e => setVoidReason(e.target.value)} /></label><button className="ghost-btn small" onClick={() => { try { if (store.change(current => voidPayment(current, entry.id, voidReason))) setVoidId('') } catch (error) { store.setError(error.message) } }}>Confirm void</button><button className="ghost-btn small" onClick={() => setVoidId('')}>Cancel</button></div> : null}
            </div>) : <p className="muted">No payments recorded on this invoice.</p>}
            {documentType === 'invoice' ? <form onSubmit={recordPayment} className="invoice-payment-form">
              <h4>Record a payment</h4>
              <div className="invoice-form-grid">
                <label>Payment amount<input required type="number" min="0.01" step="0.01" value={payment.amount} onChange={e => setPayment({ ...payment, amount: e.target.value })} /></label>
                <label>Payment date<input required type="date" value={payment.date} onChange={e => setPayment({ ...payment, date: e.target.value })} /></label>
                <label>Payment type<select value={payment.method} onChange={e => setPayment({ ...payment, method: e.target.value })}>{['Cash', 'Card', 'Check', 'Zelle', 'Venmo', 'Cash App', 'Bank transfer', 'Other'].map(method => <option key={method}>{method}</option>)}</select></label>
                <label>Reference / check number<input value={payment.reference} onChange={e => setPayment({ ...payment, reference: e.target.value })} /></label>
              </div>
              <label>Payment note<input value={payment.note} onChange={e => setPayment({ ...payment, note: e.target.value })} /></label>
              <button className="primary-btn" type="submit">Record payment</button>
            </form> : <p className="muted">Change this estimate to an invoice before recording a payment.</p>}
          </div>

          <div className="invoice-form-section">
            <h3>Notes / Terms</h3>
            <label>
              Notes
              <textarea value={invoice.notes} onChange={(e) => updateInvoice('notes', e.target.value)} />
            </label>
            <label>
              Terms
              <textarea value={invoice.terms} onChange={(e) => updateInvoice('terms', e.target.value)} />
            </label>
          </div>
        </div>

        <article className={`invoice-preview print-area ${invoiceView === 'preview' ? 'active' : ''}`}>
            <div className="invoice-header">
              <div className="invoice-logo-block">
                <img src={logo} alt="CR8 Autos Logo" className="invoice-logo" />

                <div className="invoice-shop-info">
                  <h2>CR8 AUTOS</h2>
                  <p>Body Shop & Repair</p>
                  <p>Watervliet, NY</p>
                  <p>(518) 495-6876</p>
                  <p>cr8autos@gmail.com</p>
                </div>
              </div>

              <div className="invoice-meta">
                <h1>{documentLabelUpper}</h1>
                <p>{documentLabel} #: {invoice.invoiceNumber}</p>
                <p>Date: {formatInvoiceDate(invoice.invoiceDate)}</p>
                {documentType === 'invoice' ? (
                  <p>Due: {formatInvoiceDate(invoice.dueDate)}</p>
                ) : (
                  <p>Valid Through: {formatInvoiceDate(invoice.dueDate)}</p>
                )}
              </div>
            </div>

          <div className="invoice-info-grid">
            <section>
              <h3>Bill To</h3>
              <p><strong>{invoice.customerName || 'Customer Name'}</strong></p>
              <p>{invoice.customerPhone || 'Customer phone'}</p>
              <p>{invoice.customerEmail || 'Customer email'}</p>
              <p>{invoice.customerAddress || 'Customer address'}</p>
            </section>

            <section>
              <h3>Vehicle</h3>
              <p><strong>{invoice.vehicle || 'Vehicle'}</strong></p>
              <p>VIN: {invoice.vin || '—'}</p>
              <p>Mileage: {invoice.mileage || '—'}</p>
              <p>Plate: {invoice.plate || '—'}</p>
            </section>

            <section>
              <h3>Shop Info</h3>
              <p><strong>CR8 Autos</strong></p>
              <p>Watervliet, NY</p>
              <p>Phone: (518) 495-6876</p>
              <p>Email: cr8autos@gmail.com</p>
            </section>
          </div>

          <table className="invoice-table">
            <thead>
              <tr>
                <th>Type</th>
                <th>Description</th>
                <th>Qty/Hrs</th>
                <th>Rate</th>
                <th>Total</th>
              </tr>
            </thead>
            <tbody>
              {items.length === 0 ? (
                <tr>
                  <td colSpan="5">No charges added.</td>
                </tr>
              ) : (
                items.map((item) => (
                  <tr key={item.id}>
                    <td>{item.type}</td>
                    <td>{item.description || '—'}</td>
                    <td>{item.quantity || 0}</td>
                    <td>{money(item.rate)}</td>
                    <td>{money(Number(item.quantity || 0) * Number(item.rate || 0))}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>

          {record.payments.length ? <section className="invoice-printed-payments"><h3>Payment History</h3><table className="invoice-table"><thead><tr><th>Date</th><th>Type</th><th>Reference / Notes</th><th>Amount</th></tr></thead><tbody>{record.payments.map(entry => <tr key={entry.id}><td>{entry.date ? formatInvoiceDate(entry.date) : 'Not recorded'}</td><td>{entry.method}{entry.voidedAt ? ' (Voided)' : ''}</td><td>{[entry.reference, entry.note, entry.voidedAt ? `Void: ${entry.voidReason}` : ''].filter(Boolean).join(' · ') || '—'}</td><td>{money(entry.amount)}</td></tr>)}</tbody></table></section> : null}

          <div className="invoice-bottom-grid">
            <div className="invoice-notes-block">
              <h3>Notes</h3>
              <p>{invoice.notes}</p>
              <h3>Terms</h3>
              <p>{invoice.terms}</p>
            </div>

            <div className="invoice-totals-card">
              <div><span>Parts</span><strong>{money(totals.partsSubtotal)}</strong></div>
              <div><span>Labor</span><strong>{money(totals.laborSubtotal)}</strong></div>
              <div><span>Other</span><strong>{money(totals.otherSubtotal)}</strong></div>
              <div><span>Subtotal</span><strong>{money(totals.subtotal)}</strong></div>
              <div><span>Discount</span><strong>-{money(totals.discount)}</strong></div>
              <div><span>Tax</span><strong>{money(totals.tax)}</strong></div>
              <div><span>Total</span><strong>{money(totals.total)}</strong></div>
              {documentType === 'invoice' ? (
                <>
                  <div><span>Paid</span><strong>{money(totals.amountPaid)}</strong></div>
                  <div className="balance-row"><span>Balance Due</span><strong>{money(totals.balanceDue)}</strong></div>
                  {totals.credit > 0 ? <div><span>Credit</span><strong>{money(totals.credit)}</strong></div> : null}
                </>
              ) : (
                <div className="balance-row"><span>Estimated Total</span><strong>{money(totals.total)}</strong></div>
              )}
            </div>
          </div>

          <footer className="invoice-footer">
            <p>{documentType === 'invoice' ? 'Thank you for your business.' : 'Estimate is subject to final inspection and parts availability.'}</p>
          </footer>
        </article>
      </div>

      </>}
    </section>
  )
}

function CustomerLookup({ customers, onChoose }) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const matches = open ? customers.filter(customer => matchesCustomer(customer, query)) : []
  function choose(customer, vehicle) {
    if (onChoose(customer, vehicle)) {
      setOpen(false)
      setQuery('')
    }
  }
  return <div className="customer-lookup" onKeyDown={e => { if (e.key === 'Escape') setOpen(false) }}
    onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}>
    <label>Find a customer
      <input type="search" autoComplete="off" placeholder="Name, phone, email, vehicle, VIN or plate"
        value={query} onFocus={() => setOpen(true)} onClick={() => setOpen(true)}
        onChange={e => { setQuery(e.target.value); setOpen(true) }} />
    </label>
    {open && <div className="customer-results" onMouseDown={e => e.preventDefault()}>
      <div className="customer-result-count"><span role="status">{matches.length} {matches.length === 1 ? 'match' : 'matches'}</span>
        <button type="button" onClick={() => setOpen(false)}>Close</button></div>
      {matches.slice(0,30).map(c => <div className="customer-match" key={c.id}>
        <strong>{c.name || c.email || c.phone}</strong>
        <small>{[c.phone, c.email, c.source].filter(Boolean).join(' · ')}</small>
        {c.vehicles.map((v,i) => <button type="button" key={i} onClick={() => choose(c,v)}>
          {v.vehicle || 'Use vehicle'}
          <small>{[v.vin && 'VIN ' + v.vin, v.plate && 'Plate ' + v.plate, v.mileage && v.mileage + ' mi'].filter(Boolean).join(' · ')}</small>
        </button>)}
        <button type="button" onClick={() => choose(c)}>{c.vehicles.length ? 'Use contact with a new vehicle' : 'Use contact details'}</button>
      </div>)}
      {matches.length > 30 && <p>Showing the first 30. Type more to narrow the results.</p>}
      {!matches.length && <p>No matching customers. Enter their details below.</p>}
    </div>}
  </div>
}
