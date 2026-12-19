import test from 'node:test'
import assert from 'node:assert/strict'
import { batchCsv, recipientsFrom } from '../src/lib/couponBatch.js'

test('pasted recipient lists ignore case, extra separators and duplicates', () => {
  assert.deepEqual(recipientsFrom(' A@example.org, b@example.org;\na@example.org  '), ['a@example.org','b@example.org'])
  assert.deepEqual(recipientsFrom('  '), [])
})
test('coupon CSV quotes fields, protects spreadsheets and keeps six digit codes', () => {
  const csv = batchCsv([{email:'+tag@example.org', code:'654321', discount_type:'percent',discount:15,expires_at:'2030-01-01'}])
  assert(csv.includes(`"'+tag@example.org","654321","percent","15"`))
})
