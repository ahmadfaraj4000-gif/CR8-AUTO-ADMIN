import test from 'node:test'
import assert from 'node:assert/strict'
import { allRows, customerFromSubmission, documentCustomer, groupCustomers, matchesCustomer } from '../src/lib/customerDirectory.js'

const row = { name: 'Taylor Green', phone: '(518) 555-0178', email: 'taylor@example.org' }
test('appointment and estimate supply contact details and the correct vehicle', () => {
  const [c] = groupCustomers([
    customerFromSubmission({...row, phone: '+1 5185550178', vehicle: '2019 Ford F150'}, true),
    customerFromSubmission({...row,vehicle_year: '2022', vehicle_make:'Honda',vehicle_model:'Civic',vin:'SAMPLEVIN',zip:'12189'}),
    {...row, vehicle:'2022 Honda Civic', mileage:'44000',plate:'XYZ-123',address:'1 Sample Lane'}
  ])
  assert.equal(c.vehicles.length,2)
  assert.equal(c.masterRecords.length,3)
  for (const term of ['518555','taylor@','Ford','samplevin','xyz123','Civic Green']) assert(matchesCustomer(c,term))
  assert.deepEqual(documentCustomer(c,c.vehicles[1]),{customerName:row.name,customerPhone:'+1 5185550178',customerEmail:row.email,
    customerAddress:'1 Sample Lane',vehicle:'2022 Honda Civic',vin:'SAMPLEVIN',plate:'XYZ-123',mileage:'44000'})
})
test('different contacts and different VINs remain separate', () => {
  const people = groupCustomers([{...row,vehicle:'Car',vin:'A'}, {...row,vehicle:'Car',vin:'B'}, {...row,email:'another@example.org'}])
  assert.equal(people.length,2)
  assert.equal(people[0].vehicles.length,2)
})
test('older conversions retain VIN and vehicle from appointment notes', () => {
  const c = customerFromSubmission({...row,notes:'Vehicle: Ford Focus. Check engine\nVIN: EXAMPLE'}, true)
  assert.equal(c.vehicle,'Ford Focus')
  assert.equal(c.vin,'EXAMPLE')
})
test('pagination follows all result pages', async () => {
  const items = Array.from({length:1021},(_,id)=>id)
  const result = await allRows({order(){return this},range(start,end){return {data:items.slice(start,end+1)}}})
  assert.deepEqual(result.data,items)
})
