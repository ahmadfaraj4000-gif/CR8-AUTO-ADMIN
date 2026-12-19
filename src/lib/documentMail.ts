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
  const taxable = Math.max(0,subtotal-discount)
  const taxOn = (base:number) => Math.round(base * Number(inv.taxRate || 0) / 100)
  const tax = taxOn(taxable)
  const total = taxable + tax
  const paid = doc.payments.reduce((sum,p) => sum + (p.voidedAt ? 0 : cents(p.amount)),0)
  const summary = [['Subtotal',dollars(subtotal)],...(discount ? [['Discount',dollars(-discount)]] : []),['Tax (' + Number(inv.taxRate || 0) + '%)',dollars(tax)], [estimate ? 'Estimated total' : 'Total',dollars(total)]]
  if (!estimate) summary.push(['Paid',dollars(paid)],paid > total ? ['Credit',dollars(paid-total)] : ['Balance due',dollars(total-paid)])
  const dates = compactLines([inv.invoiceDate && 'Issued ' + inv.invoiceDate, inv.dueDate && (estimate ? 'Valid through ' : 'Due ') + inv.dueDate])
  const customer = compactLines([inv.customerName,inv.customerAddress,inv.customerPhone,inv.customerEmail])
  const vehicle = compactLines([inv.vehicle,inv.vin && 'VIN ' + inv.vin,inv.plate && 'Plate ' + inv.plate,inv.mileage && inv.mileage + ' mi'])
  const terms = compactLines([inv.notes,inv.terms,estimate ? 'Estimate subject to final inspection and parts availability.' : ''])
  const subject = 'CR8 Autos | ' + label + ' ' + asText(inv.invoiceNumber).replace(/[\r\n]/g,' ').slice(0,90)
  const textContent = [subject,dates,customer,vehicle,...lines.map(l => l.title + ' · ' + l.detail + ' · ' + dollars(l.amount)),...summary.map(s => s.join('  ')),terms,'CR8 Autos · 2603 2nd Ave, Watervliet, NY 12189 · (518) 495-6876 · cr8autos@gmail.com'].filter(Boolean).join('\n\n')
  const [headline,balance] = summary[summary.length-1]
  const caption = 'font:700 11px/1.5 Arial,sans-serif;text-transform:uppercase;letter-spacing:1.4px'
  const originalHeading = `<div style="${caption};color:#ddd">${headline}</div><strong style="font-size:30px;line-height:1.3">${balance}</strong>`
  const htmlContent = `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1">
<style>@media only screen and (max-width:500px){.col{display:block!important;width:auto!important;padding:6px 0!important;text-align:left!important}.pad{padding:18px!important}.logo{width:95px!important}}</style></head>
<body style="margin:0;background:#f4f4f2;color:#1c1c1c;font:15px/1.5 Arial,sans-serif">
<table role="presentation" align="center" width="100%" cellspacing="0" cellpadding="0" style="max-width:640px;background:white;border-top:5px solid #bf1e2e;table-layout:fixed;overflow-wrap:anywhere">
<tr><td class="pad" style="padding:24px 32px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr>
<td><img class="logo" width="126" src="https://cr8autos.com/logo-header-transparent.png" alt="CR8 Autos"></td>
<td align="right"><h1 style="margin:0;font:700 26px Arial,sans-serif">${label}</h1></td></tr></table>
<div style="margin:12px 0 0;font-size:13px;color:#545454;word-break:break-word">${escape(inv.invoiceNumber)}</div>
</td></tr>
<tr><td bgcolor="#1c1c1c" class="pad" style="padding:22px 32px;color:#fff">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="color:white;table-layout:fixed"><tr>
<td class="col"><!-- price-heading --></td>
<td class="col" align="right" style="font-size:14px;line-height:1.7">${escape(dates)}</td>
</tr></table></td></tr>
<!-- booking-offer -->
<tr><td class="pad" style="padding:26px 32px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="table-layout:fixed;font-size:14px;line-height:1.6">
<tr>${[['Customer',customer],['Vehicle',vehicle]].map(([title,detail])=>detail?`<td class="col" valign="top" style="padding-right:12px;word-break:break-word"><div style="${caption};color:#9c1826;margin-bottom:5px">${title}</div>${escape(detail)}</td>`:'').join('')}</tr></table>
<table width="100%" cellspacing="0" cellpadding="0" style="margin-top:24px;font-size:14px;table-layout:fixed">
<tr><th align="left" style="border-bottom:2px solid #262626;padding:8px 0">Charges</th><th width="36%" align="right" style="padding:8px 0;border-bottom:2px solid #262626">Amount</th></tr>
${lines.map(l=>`<tr><td style="padding:12px 6px 12px 0;border-bottom:1px solid #ddd;word-break:break-word"><strong>${escape(l.title)}</strong><br><span style="color:#626262;font-size:13px">${escape(l.detail)}</span></td><td align="right" valign="top" style="padding:12px 0;border-bottom:1px solid #ddd">${dollars(l.amount)}</td></tr>`).join('')}
${summary.map(([name,value],i)=>`<tr style="${i===summary.length-1?'background:#f4f4f2;font-weight:bold;font-size:16px':''}"><td style="padding:6px 8px">${escape(name)}</td><td align="right" style="padding:6px 8px">${value}</td></tr>`).join('')}
<!-- coupon-breakdown -->
</table>
${terms?`<div style="margin-top:22px;${caption}">Notes &amp; terms</div><div style="margin-top:6px;color:#555;font-size:13px">${escape(terms)}</div>`:''}
</td></tr><tr><td align="center" style="background:#191919;color:white;padding:22px;font-size:14px">
<strong>CR8 Autos</strong><br>2603 2nd Ave, Watervliet, NY 12189<br><a style="color:white" href="tel:+15184956876">(518) 495-6876</a> · <a style="color:white" href="mailto:cr8autos@gmail.com">cr8autos@gmail.com</a>
</td></tr></table></body></html>`
  const rows:[string,string?,boolean?][] = [
    [dates],['Customer',undefined,true],[customer],['Vehicle',undefined,true],[vehicle],
    ['Charges','Amount',true],
    ...lines.map(l=>[String(l.title)+'\n'+l.detail,dollars(l.amount)] as [string,string]),
    ...summary.map(([key,v],i)=>[key,v,i===summary.length-1] as [string,string,boolean]),
    [terms]
  ]
  function quote(coupon?:MailOffer) {
    const plain = {heading:originalHeading, comparison:[], note:''}
    if (!coupon || total<=0 || (!estimate && paid>=total)) return plain
    const reduction = coupon.discount_type==='percent'
      ? Math.round(taxable*cents(coupon.discount)/10000) : cents(coupon.discount)
    const base = Math.max(0,taxable-reduction)
    const price = base + taxOn(base)
    if (price>=total) return plain
    const name = estimate ? 'Estimated total with coupon' : 'Total with coupon'
    const comparison = [['Original total',dollars(total)],['You save',dollars(total-price)],[name,dollars(price)]]
    if (!estimate && paid>0) comparison.push(['Balance with coupon',dollars(Math.max(0,price-paid))])
    const heading = `<div style="${caption};color:#eee">${name}</div>
      <strong style="display:block;font-size:32px;line-height:1.3;color:#fff">${dollars(price)}</strong>
      <div style="font-size:14px;color:#ddd">Was <s>${dollars(total)}</s></div>
      ${!estimate && paid>0 ? `<div style="margin-top:6px">Balance with coupon ${dollars(Math.max(0,price-paid))}</div>` : ''}`
    return {heading,comparison,note:'Book with the code to get this price. The attached '+label.toLowerCase()+' shows the original total.'}
  }
  return {subject, textContent, htmlContent, rows, label, quote}

}

type MailOffer = {code: string; discount_type: string; discount: number; expires_at: string; per_customer?:number; shared?:boolean}

const cta = 'Book your appointment to finalize your estimate'
function bookingEmail(content: ReturnType<typeof documentEmail>, coupon?: MailOffer) {
  const {heading,comparison,note} = content.quote(coupon)
  const breakdown = comparison.slice(1).map(([key,amount],i)=>
    `<tr style="color:#951725;background:#fcf4f4;font-weight:${i?700:400}"><td style="padding:8px">${key}</td><td align="right" style="padding:8px">${amount}</td></tr>`).join('')
  const url = 'https://cr8autos.com/booking.html' + (coupon ? '#coupon='+coupon.code : '')
  const value = coupon ? offerLabel(coupon.discount_type,coupon.discount) + ' off your repair' : ''
  const limit = coupon?.per_customer || 1
  const instructions = coupon ? 'Book with this email address. ' +
    (limit===1 ? 'One use per customer.' : 'Up to ' + limit + ' uses per customer.') +
    (coupon.shared ? ' Subject to availability.' : '') + ' Valid through ' +
    (new Date(Date.parse(coupon.expires_at)-1).toLocaleString('en-US',{timeZone:'America/New_York',dateStyle:'long',timeStyle:'short'})) + ' Eastern time.' : ''
  const offer = `<tr><td style="padding:20px 6%;text-align:center;background:#fcf4f4">
    ${coupon ? `${comparison.length ? `<div style="font:800 32px/1.15 Arial,sans-serif;letter-spacing:-0.6px;color:#ad1427;margin:0 0 6px;text-transform:uppercase;text-wrap:balance">You save <span style="white-space:nowrap">${comparison[1][1]}</span></div>` : ''}<strong style="font-size:18px;color:#191919">${value}</strong>
    <p style="font:700 22px monospace;letter-spacing:3px;margin:10px auto;border:1px dashed #b57a81;background:#fff;width:152px;padding:8px;color:#981c2a">${coupon.code}</p>
    <p style="font-size:13px;line-height:1.5;margin:10px 0 16px">${instructions}<br>${note || 'This offer is separate from the document total.'}</p>` : ''}
    <a href="${url}" style="background:#bf1e2e;color:#fff;display:inline-block;border-radius:28px;padding:13px 22px;font-weight:bold;text-decoration:none">${cta}</a>
  </td></tr>`
  return {
    subject:content.subject,
    textContent:[...comparison.map(row=>row.join('  ')),note,content.textContent,value,coupon && 'Code '+coupon.code,instructions,cta,url].filter(Boolean).join('\n'),
    htmlContent:content.htmlContent.replace('<!-- price-heading -->',()=>heading).replace('<!-- booking-offer -->',()=>offer).replace('<!-- coupon-breakdown -->',()=>breakdown),
    couponRows:[[value,undefined,true],...comparison.map(([k,v])=>[k,v,k.includes('with coupon')]),[note],['Booking code',coupon?.code,true],[instructions],[cta],[url]] as [string,string?,boolean?][]
  }
}

export { documentEmail, bookingEmail }
