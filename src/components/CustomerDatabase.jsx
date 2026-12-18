import { groupCustomers, matchesCustomer } from '../lib/customerDirectory'
import { useMemo } from 'react'

function formatDate(value) {
  if (!value) return '—'
  return new Date(value).toLocaleDateString()
}

export default function CustomerDatabase({ customers = [], search, onDelete }) {
  const directory = useMemo(() => groupCustomers(customers), [customers])
  const masterCustomers = directory.filter(c => matchesCustomer(c, search))

  return (
    <section className="customer-database">
      <div className="customer-database-header">
        <div>
          <p className="eyebrow">Customer Database</p>
          <h2>Master customers</h2>
          <p className="muted">Vehicles from invoices, appointments, and estimate leads are attached under one customer profile.</p>
        </div>

        <strong>{masterCustomers.length}</strong>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Customer</th>
              <th>Contact</th>
              <th>Vehicle</th>
              <th>Source</th>
              <th>Updated</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {masterCustomers.length === 0 ? (
              <tr>
                <td className="empty-cell" colSpan="6">
                  No customers found yet.
                </td>
              </tr>
            ) : (
              masterCustomers.map((customer) => (
                <tr key={customer.id}>
                  <td>
                    <div className="cell-title">{customer.name || '—'}</div>
                    <div className="cell-sub">{customer.address || 'No address saved'}</div>
                  </td>
                  <td>
                    <div className="cell-title">{customer.phone || '—'}</div>
                    <div className="cell-sub">{customer.email || '—'}</div>
                  </td>
                  <td>
                    <div className="cell-title">{customer.vehicles.length} vehicle{customer.vehicles.length === 1 ? '' : 's'}</div>
                    <div className="customer-vehicle-list">
                      {customer.vehicles.length === 0 ? (
                        <span className="cell-sub">No vehicles saved</span>
                      ) : (
                        customer.vehicles.map((vehicle, index) => (
                          <div className="customer-vehicle-chip" key={index}>
                            <strong>{vehicle.vehicle || 'Vehicle'}</strong>
                            <span>{[vehicle.vin ? `VIN ${vehicle.vin}` : '', vehicle.plate ? `Plate ${vehicle.plate}` : '', vehicle.mileage ? `${vehicle.mileage} mi` : ''].filter(Boolean).join(' · ') || 'No vehicle IDs saved'}</span>
                          </div>
                        ))
                      )}
                    </div>
                  </td>
                  <td>
                    <span className="status-pill status-confirmed">{customer.source || 'invoice'}</span>
                  </td>
                  <td>{formatDate(customer.updatedAt || customer.created_at)}</td>
                  <td>
                    <button className="delete-btn small" onClick={() => onDelete?.(customer)}>
                      Delete Master
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  )
}
