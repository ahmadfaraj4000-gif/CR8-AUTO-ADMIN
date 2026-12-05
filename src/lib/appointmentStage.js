export function appointmentStage(booking) {
  if (['archived', 'cancelled'].includes(booking.status)) return booking.status
  if (booking.pickup_date || booking.status === 'completed') return 'Picked up'
  if (booking.dropoff_date || ['car_in_shop', 'waiting_on_parts'].includes(booking.status)) return 'In shop'
  return 'Scheduled'
}
