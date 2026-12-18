export function couponValue(type, amount) {
  // Bookings made before variable coupons were always $250.
  const value = Number(amount ?? 250)
  return type === 'percent' ? value + '%' : value.toLocaleString('en-US', {
    style: 'currency', currency: 'USD', minimumFractionDigits: Number.isInteger(value) ? 0 : 2
  })
}
