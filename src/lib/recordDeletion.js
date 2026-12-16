import { supabase } from './supabase'

export async function finishRecordPhotoCleanup() {
  let previous
  while (true) {
    const { data: paths, error } = await supabase.rpc('cr8_pending_record_photos')
    if (error) throw error
    if (!paths.length) return
    if (paths[0] === previous) throw new Error('Storage did not remove the queued photos. Check staff Storage permissions and retry.')
    previous = paths[0]
    const result = await supabase.storage.from('estimate-lead-photos').remove(paths)
    if (result.error) throw result.error
  }
}

export async function deleteRecord(kind, id) {
  const { error } = await supabase.rpc('cr8_delete_record', { p_kind: kind, p_id: id })
  if (error) throw error
  try {
    await finishRecordPhotoCleanup()
  } catch (error) {
    throw new Error('The record was deleted. Photo cleanup is queued. Retry deletion or reopen the portal to finish. ' + error.message)
  }
}

export async function removeAppointments(ids, pastOnly = true) {
  const { data, error } = await supabase.rpc('cr8_remove_appointments', {
    p_ids: ids, p_past_only: pastOnly
  })
  if (error) throw error
  return data
}
