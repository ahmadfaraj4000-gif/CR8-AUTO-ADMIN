const clean = value => String(value ?? '').trim().replace(/\s+/g, ' ')
const lower = value => clean(value).toLowerCase()
const phone = value => clean(value).replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')
const identifier = value => lower(value).replace(/[\s-]/g, '')

export function vehicleName(row) {
  return clean(row.vehicle) || [row.vehicle_year, row.vehicle_make, row.vehicle_model].filter(Boolean).join(' ')
}

export function customerFromSubmission(row, appointment = false) {
  const info = row.ai_result || {}
  const notes = appointment ? String(row.notes || '') : ''
  return {
    id: (appointment ? 'booking-' : 'lead-') + row.id,
    sourceId: row.id,
    sourceTable: appointment ? 'bookings' : 'estimate_leads',
    source: appointment ? 'appointment' : 'estimate lead',
    name: row.name || row.customer_name,
    phone: row.phone,
    email: row.email,
    address: row.address || (row.zip ? 'ZIP ' + row.zip : ''),
    vehicle: vehicleName(row) || notes.match(/^Vehicle:\s*([^\n]+?)(?:\.\s|\.$|$)/i)?.[1],
    vehicle_year: row.vehicle_year,
    vehicle_make: row.vehicle_make,
    vehicle_model: row.vehicle_model,
    vin: row.vin || info.vin || notes.match(/^VIN:[ \t]*([a-z0-9-]+)[ \t]*$/im)?.[1],
    plate: row.plate || row.license_plate,
    mileage: row.mileage ?? row.odometer,
    photo_urls: row.photo_urls || [],
    updatedAt: row.updated_at || row.created_at || row.appointment_date
  }
}

function addVehicle(vehicles, row) {
  const next = { vehicle: vehicleName(row), vin: clean(row.vin), plate: clean(row.plate), mileage: clean(row.mileage) }
  if (!Object.values(next).some(Boolean)) return
  if (row.sourceTable === 'estimate_leads') next.estimateLeadId = row.sourceId
  const matches = vehicles.filter(v => {
    if (next.vin && v.vin) return identifier(v.vin) === identifier(next.vin)
    if (next.plate && v.plate) return identifier(v.plate) === identifier(next.plate)
    return next.vehicle && lower(next.vehicle) === lower(v.vehicle)
  })
  if (matches.length === 1) {
    for (const field in next) matches[0][field] ||= next[field]
  } else vehicles.push(next)
}

// Combine only compatible contact details. A name alone is not enough to link customers.
export function groupCustomers(rows) {
  const groups = []
  const contacts = new Map()
  for (const row of [...rows].sort((a,b) => Date.parse(b.updatedAt || 0) - Date.parse(a.updatedAt || 0))) {
    const keys = [phone(row.phone) && 'p:' + phone(row.phone), lower(row.email) && 'e:' + lower(row.email)].filter(Boolean)
    const candidates = [...new Set(keys.flatMap(key => contacts.get(key) || []))].filter(c =>
      (!row.name || !c.name || lower(row.name) === lower(c.name)) &&
      (!row.phone || !c.phone || phone(row.phone) === phone(c.phone)) &&
      (!row.email || !c.email || lower(row.email) === lower(c.email)))
    let customer = candidates.length === 1 ? candidates[0] : null
    if (!customer) {
      customer = { ...row, id: groups.length, vehicles: [], sources: new Set(), masterRecords: [] }
      groups.push(customer)
    }
    for (const key of keys) {
      if (!contacts.has(key)) contacts.set(key, [])
      if (!contacts.get(key).includes(customer)) contacts.get(key).push(customer)
    }
    customer.masterRecords.push(row)
    if (row.source) customer.sources.add(row.source)
    for (const field of ['name','phone','email','address']) customer[field] ||= row[field]
    if (/^ZIP /i.test(customer.address) && row.address && !/^ZIP /i.test(row.address)) customer.address = row.address
    addVehicle(customer.vehicles, row)
  }
  return groups.map(c => ({ ...c, source: [...c.sources].join(', ') })).sort((a,b) => clean(a.name).localeCompare(clean(b.name)))
}

export function matchesCustomer(c, query) {
  const term = lower(query)
  if (!term) return true
  if (/^[+()\d .-]+$/.test(term) && phone(term) && phone(c.phone).includes(phone(term))) return true
  const text = lower([c.name,c.email,c.phone,c.address,...c.vehicles.flatMap(v => [v.vehicle,v.vin,v.plate])].join(' '))
  return term.split(' ').every(word => text.includes(word) ||
    (identifier(word) && c.vehicles.some(v => [v.plate,v.vin].some(id => identifier(id).includes(identifier(word))))))
}

export function documentCustomer(c, v = {}) {
  return {
    customerName: c.name || '', customerPhone: c.phone || '', customerEmail: c.email || '',
    customerAddress: c.address || '', vehicle: v.vehicle || '', vin: v.vin || '',
    mileage: v.mileage || '', plate: v.plate || ''
  }
}

// Supabase limits individual responses. Stable ordering keeps older entries searchable.
export async function allRows(query) {
  const results = []
  const ordered = query.order('id')
  for (let start = 0; ; start += 500) {
    const { data, error } = await ordered.range(start, start + 499)
    if (error) return { error }
    results.push(...data)
    if (data.length < 500) return { data: results }
  }
}
