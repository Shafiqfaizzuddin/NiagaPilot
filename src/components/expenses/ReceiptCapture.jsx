import { useEffect, useRef, useState } from 'react'
import { extractReceipt, prepareReceiptModel, validateReceiptImage } from '../../services/receiptExtractionService'
import { extractHybridReceipt } from '../../services/hybridReceiptService'

export function ReceiptCapture({ businessId, onClose, onReview }) {
  const [file, setFile] = useState(null)
  const [status, setStatus] = useState(null)
  const [error, setError] = useState('')
  const [working, setWorking] = useState(false)
  const [mode, setMode] = useState('hybrid')
  const [allowCloud, setAllowCloud] = useState(false)
  const [modelState, setModelState] = useState('idle')
  const [modelError, setModelError] = useState('')
  const [previewUrl, setPreviewUrl] = useState('')
  const previewRef = useRef('')
  const scanController = useRef(null)
  const modelController = useRef(null)
  const cancelled = useRef(false)

  useEffect(() => {
    cancelled.current = false
    return () => { cancelled.current = true; scanController.current?.abort(); modelController.current?.abort(); if (previewRef.current) URL.revokeObjectURL(previewRef.current) }
  }, [])
  useEffect(() => {
    if (mode !== 'ollama') return undefined
    let active = true
    const controller = new AbortController()
    modelController.current = controller
    const timer = setTimeout(() => {
      if (!active) return
      prepareReceiptModel(businessId, controller.signal)
        .then(() => { if (active) setModelState('ready') })
        .catch((cause) => { if (active) { setModelState('error'); setModelError(cause.message) } })
    }, 0)
    return () => { active = false; clearTimeout(timer); controller.abort() }
  }, [businessId, mode])
  useEffect(() => {
    function onKeyDown(event) {
      if (event.key === 'Escape') { cancelled.current = true; scanController.current?.abort(); onClose() }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  function choose(event) {
    const selected = event.target.files?.[0]
    setError('')
    setStatus(null)
    if (previewRef.current) URL.revokeObjectURL(previewRef.current)
    previewRef.current = ''
    setPreviewUrl('')
    try {
      validateReceiptImage(selected)
      setFile(selected)
      if (URL.createObjectURL) { previewRef.current = URL.createObjectURL(selected); setPreviewUrl(previewRef.current) }
    }
    catch (cause) { setFile(null); setError(cause.message) }
  }

  async function scan() {
    if (!file || working || (mode === 'ollama' && modelState !== 'ready')) return
    setWorking(true)
    setError('')
    scanController.current = new AbortController()
    try {
      const report = (nextStatus) => { if (!cancelled.current) setStatus(nextStatus) }
      const extracted = mode === 'hybrid'
        ? await extractHybridReceipt(file, allowCloud, report, scanController.current.signal)
        : await extractReceipt(file, businessId, report, scanController.current.signal)
      if (!cancelled.current) onReview(file, extracted)
    } catch (cause) { if (!cancelled.current) { setStatus(null); setError(cause.message) } }
    finally { if (!cancelled.current) setWorking(false) }
  }

  function changeMode(nextMode) {
    setMode(nextMode)
    setError('')
    setStatus(null)
    setModelState(nextMode === 'ollama' ? 'loading' : 'idle')
    setModelError('')
  }

  async function retryModel() {
    setModelState('loading')
    setModelError('')
    const controller = new AbortController()
    modelController.current = controller
    try { await prepareReceiptModel(businessId, controller.signal); if (!cancelled.current) setModelState('ready') }
    catch (cause) { if (!cancelled.current) { setModelState('error'); setModelError(cause.message) } }
  }

  const stateText = status?.phase === 'downloading' ? `Downloading the on-device model: ${status.progress}%…`
    : status?.phase === 'checking_device' ? 'Checking the on-device model…'
      : status?.phase === 'inferencing' && mode === 'hybrid' ? status.cloudAllowed
        ? 'Reading receipt with Firebase AI Logic. Cloud fallback is allowed…'
        : 'Reading receipt on this device…'
        : status?.phase === 'inferencing' ? 'Reading receipt with Ollama…'
    : status?.phase === 'preparing' ? 'Preparing receipt image…'
      : status?.phase === 'connecting' ? 'Connecting to the local AI service…' : ''

  return <div role="dialog" aria-modal="true" aria-labelledby="receipt-title" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3">
    <div className="max-h-[95vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-5 shadow-xl sm:p-7">
      <h2 id="receipt-title" className="text-xl font-bold text-slate-900">Scan Receipt</h2>
      <p className="mt-2 text-sm text-slate-600">Take a photo or choose one JPEG or PNG image, up to 3 MB. Nothing is saved until you review and confirm.</p>
      <fieldset className="mt-5 space-y-2"><legend className="text-sm font-semibold text-slate-800">Scanner</legend>
        <label className="flex min-h-11 items-center gap-3 rounded-xl border border-slate-200 p-3 text-sm"><input type="radio" name="receipt-scanner" checked={mode === 'hybrid'} onChange={() => changeMode('hybrid')} disabled={working} className="accent-emerald-600 focus:ring-2 focus:ring-emerald-500" /> Firebase hybrid (Chrome on-device when available)</label>
        <label className="flex min-h-11 items-center gap-3 rounded-xl border border-slate-200 p-3 text-sm"><input type="radio" name="receipt-scanner" checked={mode === 'ollama'} onChange={() => changeMode('ollama')} disabled={working} className="accent-emerald-600 focus:ring-2 focus:ring-emerald-500" /> Local Ollama (same computer)</label>
      </fieldset>
      {mode === 'hybrid' ? <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
        <label className="flex min-h-11 items-start gap-3"><input type="checkbox" checked={allowCloud} onChange={(event) => setAllowCloud(event.target.checked)} disabled={working} className="mt-1 accent-emerald-600 focus:ring-2 focus:ring-emerald-500" /><span>Allow Firebase cloud fallback for this receipt. If the on-device model is unavailable or still downloading, the receipt image may be sent to Google for processing.</span></label>
        {!allowCloud && <p className="mt-2 text-xs text-slate-600">Cloud fallback is off. The first on-device model download may take several minutes; scans stop waiting after 39 seconds.</p>}
      </div> : <p className="mt-3 text-xs text-slate-600">Ollama runs on this computer. Start the local AI companion before scanning.</p>}
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <div><label htmlFor="receipt-camera" className="block text-sm font-medium text-slate-800">Take photo</label><input id="receipt-camera" type="file" accept="image/jpeg,image/png" capture="environment" onChange={choose} disabled={working} autoFocus className="mt-2 block w-full rounded-xl border border-slate-200 p-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" /></div>
        <div><label htmlFor="receipt-image" className="block text-sm font-medium text-slate-800">Choose image</label><input id="receipt-image" type="file" accept="image/jpeg,image/png" onChange={choose} disabled={working} className="mt-2 block w-full rounded-xl border border-slate-200 p-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" /></div>
      </div>
      {file && <p className="mt-2 break-all text-xs text-slate-500">Selected: {file.name}</p>}
      {previewUrl && <img src={previewUrl} alt="Selected receipt preview" className="mt-4 max-h-56 w-full rounded-xl border border-slate-200 object-contain" />}
      {mode === 'ollama' && modelState === 'loading' && <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">Loading the Ollama receipt model on this computer…</p>}
      {mode === 'ollama' && modelState === 'error' && <div role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700"><p>{modelError}</p><button type="button" onClick={retryModel} className="mt-2 min-h-11 rounded-xl border border-red-300 px-4 font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500">Retry model loading</button></div>}
      {stateText && <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{stateText}</p>}
      {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      <div className="mt-6 flex flex-wrap justify-end gap-3">
        <button type="button" onClick={() => { cancelled.current = true; scanController.current?.abort(); onClose() }} className="min-h-11 rounded-xl border border-slate-200 px-5 text-sm font-semibold">Cancel</button>
        <button type="button" onClick={scan} disabled={!file || working || (mode === 'ollama' && modelState !== 'ready')} className="min-h-11 rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white disabled:opacity-50">{working ? 'Scanning…' : 'Scan receipt'}</button>
      </div>
    </div>
  </div>
}
