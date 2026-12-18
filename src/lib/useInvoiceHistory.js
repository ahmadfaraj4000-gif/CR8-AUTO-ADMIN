import { useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import { numberDocument, RECORD_PREFIX, initializeHistory, readHistory, writeRecord, editRecord } from './invoiceHistory.js'
import { cloudError, fetchCloudInvoices, mergeCloudRecords, syncPending } from './invoiceSync.js'

const RESUME_KEY = 'cr8InvoiceResume'

export default function useInvoiceHistory() {
  const [initial] = useState(() => {
    try {
      initializeHistory()
      return { resumeId: localStorage.getItem(RESUME_KEY), history: readHistory(), error: '' }
    }
    catch (error) { return { record: null, history: [], error: `Browser invoice storage could not be opened: ${error.message}. Existing data has been left in place.` } }
  })
  const [record, setRecord] = useState(null)
  const [resumeId, setResumeId] = useState(initial.resumeId)
  const [history, setHistory] = useState(initial.history)
  const [error, setError] = useState(initial.error)
  const [status, setStatus] = useState('')
  const current = useRef(record)
  const mounted = useRef(true)
  function show(value) {
    // Leaving the editor cancels its debounce timer. Flush pending edits now.
    if (current.current?.dirty && current.current.id !== value?.id) sync()
    current.current = value
    setRecord(value)
    setStatus(value?.dirty ? 'Saving…' : 'Saved to shared history')
  }

  function refreshLocal() {
    const records = readHistory()
    if (mounted.current) setHistory(records)
    return records
  }

  function change(next) {
    try {
      // Merge the latest sync acknowledgement before making another edit.
      const stored = current.current?.id && JSON.parse(localStorage.getItem(RECORD_PREFIX + current.current.id) || 'null')
      if (typeof next === 'function' && stored && stored.revision !== current.current.revision) throw new Error('This invoice changed in another tab. Refresh history before editing it.')
      const base = stored && stored.revision === current.current?.revision ? stored : current.current
      const value = typeof next === 'function' ? next(numberDocument(base)) : next
      writeRecord(value)
      show(value)
      localStorage.setItem(RESUME_KEY, value.id)
      setResumeId(value.id)
      refreshLocal()
      return true
    } catch (failure) {
      setError(`Invoice could not be saved in this browser: ${failure.message}. Export a backup before leaving this page.`)
      return false
    }
  }

  async function sync(target) {
    try {
      await syncPending(supabase, localStorage, target?.id)
      if (!mounted.current) return false
      const active = refreshLocal().find(r => r.id === current.current?.id)
      if (target && (active?.revision !== target.revision || active.dirty || active.baseRevision !== target.revision)) {
        throw new Error('The document changed while saving. Review it and try again.')
      }
      setError('')
      if (active && active.revision === current.current.revision) {
        current.current = active
        setRecord(active)
        setStatus(active.dirty ? 'Saving…' : 'Autosaved ✓')
      }
      return true
    } catch (failure) {
      if (mounted.current) {
        setError(cloudError(failure))
        if (current.current?.dirty) setStatus('Saved on this device only')
      }
      return false
    }
  }

  async function saveAndClose() {
    const target = current.current
    if (!target?.id || !(await sync(target))) return false
    try {
      if (localStorage.getItem(RESUME_KEY) === target.id) {
        localStorage.removeItem(RESUME_KEY)
        setResumeId(null)
      }
      return true
    } catch (failure) {
      setError(failure.message)
      return false
    }
  }

  async function refresh() {
    try {
      refreshLocal()
      const remote = await fetchCloudInvoices(supabase)
      if (!mounted.current) return
      mergeCloudRecords(remote)
      const records = refreshLocal()
      const active = records.find(r => r.id === current.current?.id)
      if (active && !active.dirty) {
        current.current = active
        setRecord(active)
      }
      await sync()
    } catch (failure) { if (mounted.current) { setError(cloudError(failure)); setStatus('Saved in this browser only') } }
  }

  useEffect(() => {
    mounted.current = true
    if (!initial.error) refresh()
    const online = () => refresh()
    const storageChanged = (event) => {
      if (event.key === RESUME_KEY) setResumeId(event.newValue)
      if (!event.key?.startsWith(RECORD_PREFIX)) return
      try {
        const records = refreshLocal()
        const active = records.find(r => r.id === current.current?.id)
        if (active) { current.current = active; setRecord(active) }
      } catch (failure) { setError(failure.message) }
    }
    window.addEventListener('online', online)
    window.addEventListener('storage', storageChanged)
    return () => { mounted.current = false; if (!initial.error) syncPending(supabase).catch(() => {}); window.removeEventListener('online', online); window.removeEventListener('storage', storageChanged) }
  }, [])

  useEffect(() => {
    if (!record?.dirty) return
    const timer = window.setTimeout(() => sync(), 1000)
    return () => window.clearTimeout(timer)
  }, [record?.revision])

  return { record, history, error, status, change, refresh, sync, setError, show, saveAndClose,
    recovery: !!initial.error, resume: history.find(item => item.id === resumeId),
    edit: (changes) => change(old => editRecord(old, typeof changes === 'function' ? changes(old) : changes)),
    open: (saved) => {
      try {
        show(JSON.parse(localStorage.getItem(RECORD_PREFIX + saved.id) || 'null') || saved)
        return true
      } catch (failure) {
        setError(failure.message)
        return false
      }
    }
  }
}
