import test from 'node:test'
import assert from 'node:assert/strict'
import { isPastAppointment, restoredStatus } from '../src/lib/recordViews.js'

test('Past excludes today and future appointments in Watervliet', () => {
  const time = new Date('2026-12-17T01:00:00Z')
  for (const [appointment_date, expected] of [['2026-12-15',true],['2026-12-16',false],['2026-12-17',false],[null,false]]) {
    assert.equal(isPastAppointment({ appointment_date },time), expected)
  }
})

test('Restore resumes prior lead status, including older archives', () => {
  assert.equal(restoredStatus({status_before_archive:'follow_up_needed'}),'follow_up_needed')
  assert.equal(restoredStatus({status_before_archive:null}),'new')
})
