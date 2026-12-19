function asText(value: unknown) {
  return String(value || '').trim()
}

function compactLines(lines: Array<string | null | undefined>) {
  return lines.filter(Boolean).join('\n')
}

function offerLabel(kind: unknown, amount: unknown) {
  const value = Number(amount ?? 250)
  if (kind === 'percent') return value + '%'
  return value.toLocaleString('en-US', {style:'currency', currency:'USD', minimumFractionDigits:Number.isInteger(value) ? 0 : 2})
}

type Charge = { type: string; quantity: number; rate: string; description: string }
type ShopDocument = {
  documentType: 'estimate' | 'invoice'
  invoice: Record<string,string>
  items: Charge[]
  payments: Array<{amount: number; voidedAt?: string}>
}

function documentEmail(doc: ShopDocument) {
  const inv = doc.invoice
  const estimate = doc.documentType === 'estimate'
  const label = estimate ? 'Estimate' : 'Invoice'
  const escape = (value: unknown) => String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;').replace(/\r?\n/g,'<br>')
  const cents = (value: unknown) => {
    const result = Math.round(Number(value || 0) * 100)
    if (!Number.isSafeInteger(result)) throw new Error('Invalid price')
    return result
  }
  const dollars = (value: number) => {
    if (!Number.isSafeInteger(value)) throw new Error('Invalid total')
    return (value / 100).toLocaleString('en-US',{style:'currency',currency:'USD'})
  }
  const lines = doc.items.filter(item => item.description || Number(item.rate)).map(item => ({
    title: item.description || item.type, detail: item.type + ' · ' + Number(item.quantity || 0) + ' × ' + dollars(cents(item.rate)),
    amount: Math.round(Number(item.quantity || 0) * cents(item.rate))
  }))
  const subtotal = lines.reduce((sum, line) => sum + line.amount, 0)
  const discount = cents(inv.discount)
  const tax = Math.round(Math.max(0,subtotal - discount) * Number(inv.taxRate || 0) / 100)
  const total = subtotal - discount + tax
  const paid = doc.payments.reduce((sum,p) => sum + (p.voidedAt ? 0 : cents(p.amount)),0)
  const summary = [['Subtotal',dollars(subtotal)],['Discount',dollars(-discount)],['Tax (' + Number(inv.taxRate || 0) + '%)',dollars(tax)], [estimate ? 'Estimated total' : 'Total',dollars(total)]]
  if (!estimate) summary.push(['Paid',dollars(paid)],paid > total ? ['Credit',dollars(paid-total)] : ['Balance due',dollars(total-paid)])
  const dates = compactLines([inv.invoiceDate && 'Issued ' + inv.invoiceDate, inv.dueDate && (estimate ? 'Valid through ' : 'Due ') + inv.dueDate])
  const customer = compactLines([inv.customerName,inv.customerAddress,inv.customerPhone,inv.customerEmail])
  const vehicle = compactLines([inv.vehicle,inv.vin && 'VIN ' + inv.vin,inv.plate && 'Plate ' + inv.plate,inv.mileage && inv.mileage + ' mi'])
  const terms = compactLines([inv.notes,inv.terms,estimate ? 'Estimate subject to final inspection and parts availability.' : ''])
  const subject = 'CR8 Autos | ' + label + ' ' + asText(inv.invoiceNumber).replace(/[\r\n]/g,' ').slice(0,90)
  const textContent = [subject,dates,customer,vehicle,...lines.map(l => l.title + ' · ' + l.detail + ' · ' + dollars(l.amount)),...summary.map(s => s.join('  ')),terms,'CR8 Autos · 2603 2nd Ave, Watervliet, NY 12189 · (518) 495-6876 · cr8autos@gmail.com'].filter(Boolean).join('\n\n')
  const htmlContent = `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;background:#f6f6f4;color:#191919;font:16px/1.5 Arial,sans-serif">
<table role="presentation" align="center" width="100%" cellspacing="0" cellpadding="0" style="max-width:640px;background:white;border-top:5px solid #bf1e2e;table-layout:fixed;overflow-wrap:anywhere">
<tr><td style="padding:26px 6%">
<img width="136" src="https://cr8autos.com/logo-header-transparent.png" alt="CR8 Autos">
<h1 style="margin:22px 0 0;font-size:29px">${label}</h1>
<strong>${escape(inv.invoiceNumber)}</strong>
<p style="color:#555">${escape(dates)}</p>
<table role="presentation" width="100%" cellpadding="0" style="table-layout:fixed;font-size:14px"><tr>
<td valign="top" style="padding-right:8px;word-break:break-word"><strong>Customer</strong><br>${escape(customer)}</td>
<td valign="top" style="word-break:break-word"><strong>Vehicle</strong><br>${escape(vehicle)}</td></tr></table>
<table width="100%" cellspacing="0" cellpadding="0" style="margin:24px 0;font-size:15px">
<tr bgcolor="#191919" style="color:white"><th align="left" style="padding:10px">Charges</th><th align="right" style="padding:10px">Amount</th></tr>
${lines.map(l=>`<tr><td style="padding:12px 8px;border-bottom:1px solid #ddd;word-break:break-word">${escape(l.title)}<br><small>${escape(l.detail)}</small></td><td align="right" style="padding:8px;border-bottom:1px solid #ddd">${dollars(l.amount)}</td></tr>`).join('')}
${summary.map(([name,value],i)=>`<tr style="${i===summary.length-1?'background:#f7eeee;color:#981c2a;font-weight:bold':''}"><td style="padding:7px 8px">${escape(name)}</td><td align="right" style="padding:7px 8px">${value}</td></tr>`).join('')}
</table><p style="font-size:14px;color:#444">${escape(terms)}</p>
</td></tr><!-- booking-offer --><tr><td align="center" style="background:#191919;color:white;padding:22px;font-size:14px">
<strong>CR8 Autos</strong><br>2603 2nd Ave, Watervliet, NY 12189<br><a style="color:white" href="tel:+15184956876">(518) 495-6876</a> · <a style="color:white" href="mailto:cr8autos@gmail.com">cr8autos@gmail.com</a>
</td></tr></table></body></html>`
  const rows:[string,string?,boolean?][] = [
    [dates],['Customer',undefined,true],[customer],['Vehicle',undefined,true],[vehicle],
    ['Charges','Amount',true],
    ...lines.map(l=>[String(l.title)+'\n'+l.detail,dollars(l.amount)] as [string,string]),
    ...summary.map(([key,v],i)=>[key,v,i===summary.length-1] as [string,string,boolean]),
    [terms]
  ]
  return {subject, textContent, htmlContent, rows, label}

}

type MailOffer = {code: string; discount_type: string; discount: number; expires_at: string}

const cta = 'Book your appointment to finalize your estimate'
function bookingEmail(content: ReturnType<typeof documentEmail>, coupon?: MailOffer, previewDate?:string) {
  const url = 'https://cr8autos.com/booking.html' + (coupon ? '#coupon='+coupon.code : '')
  const value = coupon ? offerLabel(coupon.discount_type,coupon.discount) + ' off your repair' : ''
  const instructions = coupon ? 'Use this email address to book. Valid once through ' +
    (previewDate ? new Date(previewDate+'T12:00:00Z').toLocaleDateString('en-US',{timeZone:'America/New_York',dateStyle:'long'}) + ' at 11:59 PM' : new Date(Date.parse(coupon.expires_at)-1).toLocaleString('en-US',{timeZone:'America/New_York',dateStyle:'long',timeStyle:'short'})) + ' Eastern time.' : ''
  const offer = `<tr><td style="padding:24px 6%;text-align:center;background:#f8eeee">
    ${coupon ? `<strong style="font-size:23px;color:#981c2a">${value}</strong>
    <p style="font:700 22px monospace;letter-spacing:3px;margin:10px 0">${coupon.code}</p>
    <p style="font-size:14px;line-height:1.5">${instructions}</p>` : ''}
    <a href="${url}" style="background:#bf1e2e;color:#fff;display:inline-block;border-radius:28px;padding:13px 22px;font-weight:bold;text-decoration:none">${cta}</a>
  </td></tr>`
  return {
    subject:content.subject,
    textContent:[content.textContent,value,coupon && 'Code '+coupon.code,instructions,cta,url].filter(Boolean).join('\n'),
    htmlContent:content.htmlContent.replace('<!-- booking-offer -->',offer),
    couponRows:[[value,undefined,true],['Booking code',coupon?.code,true],[instructions],[cta],[url]] as [string,string?,boolean?][]
  }
}

export { documentEmail, bookingEmail }
