export function recipientsFrom(text) {
  return [...new Set(text.toLowerCase().split(/[\s,;]+/).filter(Boolean))]
}

export function batchCsv(rows) {
  const quote = value => {
    const text = String(value)
    return '"' + (/^[=+@-]/.test(text) ? "'" : '') + text.replaceAll('"', '""') + '"'
  }
  return [['Recipient','Code','Discount type','Amount','Expires (UTC)','Redeemed (UTC)'],
    ...rows.map(c => [c.email,c.code,c.discount_type,c.discount,new Date(c.expires_at).toISOString(),c.redeemed_at || ''])
  ].map(row => row.map(quote).join(',')).join('\r\n')
}
