const shopDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit'
})

export function isPastAppointment(booking, now = new Date()) {
  return Boolean(booking.appointment_date && booking.appointment_date < shopDate.format(now))
}

export function restoredStatus(lead) {
  return lead.status_before_archive && lead.status_before_archive !== 'archived'
    ? lead.status_before_archive : 'new'
}
