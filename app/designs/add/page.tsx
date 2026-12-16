'use client'

import { useRef, useState } from 'react'
import Link from 'next/link'
import toast from 'react-hot-toast'
import { ArrowLeft, Loader2, Upload, Check, AlertCircle, Trash2, Link2, Plus } from 'lucide-react'
import { DESIGN_JURISDICTIONS, formatDesignNumber, designAppNumber } from '@/lib/design-jurisdictions'

interface PriorityClaim { country: string; applicationNumber: string; filingDate: string | null }

interface Draft {
  key: string
  fileName: string
  state: 'extracting' | 'ready' | 'saving' | 'saved' | 'error'
  error?: string
  existingId?: string
  savedId?: string
  priorityMatch?: { id: string; title: string } | null
  extracted?: any
  form: {
    jurisdiction: string
    applicationNumber: string
    registrationNumber: string
    title: string
    filingDate: string
    registrationDate: string
    owner: string
    inventors: string
    agentName: string
    docketNumber: string
    priorityClaims: PriorityClaim[]
  }
}

const EMPTY_FORM: Draft['form'] = {
  jurisdiction: 'GB', applicationNumber: '', registrationNumber: '', title: '', filingDate: '', registrationDate: '',
  owner: '', inventors: '', agentName: '', docketNumber: '', priorityClaims: [],
}

export default function AddDesignPage() {
  const [drafts, setDrafts] = useState<Draft[]>([])
  const fileInput = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)

  const update = (key: string, patch: Partial<Draft> | ((d: Draft) => Partial<Draft>)) =>
    setDrafts(ds => ds.map(d => d.key === key ? { ...d, ...(typeof patch === 'function' ? patch(d) : patch) } : d))
  const setField = (key: string, field: keyof Draft['form'], value: any) =>
    update(key, d => ({ form: { ...d.form, [field]: value } }))

  async function handleFiles(files: FileList | File[]) {
    const pdfs = Array.from(files).filter(f => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'))
    if (!pdfs.length) { toast.error('Choose PDF files'); return }
    const queued = pdfs.map(f => ({ file: f, key: `${f.name}-${f.size}-${Math.random().toString(36).slice(2, 7)}` }))
    setDrafts(ds => [...ds, ...queued.map(q => ({ key: q.key, fileName: q.file.name, state: 'extracting' as const, form: EMPTY_FORM }))])

    // One request per file keeps each upload well under the serverless body-size limit.
    for (const { file, key } of queued) {
      try {
        const body = new FormData()
        body.append('file', file)
        const res = await fetch('/api/designs/extract', { method: 'POST', body })
        const json = await res.json()
        if (!res.ok) throw new Error(json.error || 'Extraction failed')
        const x = json.extracted
        update(key, {
          state: 'ready',
          extracted: x,
          existingId: json.existing?.id,
          priorityMatch: json.priorityMatches?.[0] ?? null,
          form: {
            jurisdiction: (x.jurisdiction || 'GB').toUpperCase(),
            applicationNumber: x.applicationNumber || '',
            registrationNumber: x.registrationNumber || '',
            title: x.title || '',
            filingDate: x.filingDate || '',
            registrationDate: x.registrationDate || '',
            owner: x.owner || '',
            inventors: (x.inventors || []).join('; '),
            agentName: x.agentName || '',
            docketNumber: x.agentReference || '',
            priorityClaims: x.priorityClaims || [],
          },
        })
      } catch (e) {
        update(key, { state: 'error', error: (e as Error).message })
      }
    }
  }

  async function save(d: Draft) {
    update(d.key, { state: 'saving', error: undefined })
    try {
      const f = d.form
      const res = await fetch('/api/designs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...f,
          registrationNumber: f.registrationNumber || null,
          filingDate: f.filingDate || null,
          registrationDate: f.registrationDate || null,
          owner: f.owner || null,
          agentName: f.agentName || null,
          docketNumber: f.docketNumber || null,
          inventors: f.inventors.split(';').map(s => s.trim()).filter(Boolean),
          extracted: d.extracted,
          sourceFile: d.fileName,
        }),
      })
      const json = await res.json()
      if (res.status === 409) { update(d.key, { state: 'ready', existingId: json.id, error: json.error }); return }
      if (!res.ok) throw new Error(json.error || 'Save failed')
      update(d.key, { state: 'saved', savedId: json.id })
    } catch (e) {
      update(d.key, { state: 'ready', error: (e as Error).message })
    }
  }

  const readyDrafts = drafts.filter(d => d.state === 'ready' && !d.existingId)
  async function saveAll() {
    for (const d of readyDrafts) await save(d)  // sequential so shared families are created once
    toast.success('Saved')
  }

  return (
    <div className="p-8 max-w-4xl animate-fade-in">
      <Link href="/designs" className="flex items-center gap-1.5 text-sm text-patent-muted hover:text-white transition-colors mb-6">
        <ArrowLeft className="w-4 h-4" /> Back to Designs
      </Link>
      <h1 className="page-title">Add Designs from Receipts</h1>
      <p className="text-muted mt-1 mb-6">
        Upload USPTO design filing receipts or foreign design receipts / certificates (UKIPO, EUIPO, Hague).
        Claude reads each PDF and fills in the details for you to check before saving.
      </p>

      <div
        onClick={() => fileInput.current?.click()}
        onDragOver={e => { e.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={e => { e.preventDefault(); setDragging(false); handleFiles(e.dataTransfer.files) }}
        className="card p-10 text-center cursor-pointer transition-colors mb-6"
        style={{ borderStyle: 'dashed', borderColor: dragging ? 'var(--patent-sky)' : undefined }}>
        <Upload className="w-8 h-8 mx-auto mb-3 text-patent-sky" />
        <p className="text-white/80 font-medium">Drop receipt PDFs here, or click to choose</p>
        <p className="text-xs text-patent-muted mt-1">Several files at once are fine</p>
        <input ref={fileInput} type="file" accept="application/pdf,.pdf" multiple className="hidden"
          onChange={e => { if (e.target.files) handleFiles(e.target.files); e.target.value = '' }} />
      </div>

      {readyDrafts.length > 1 && (
        <div className="flex justify-end mb-4">
          <button onClick={saveAll} className="btn-primary flex items-center gap-2 text-sm">
            <Plus className="w-4 h-4" /> Save all {readyDrafts.length}
          </button>
        </div>
      )}

      <div className="space-y-4">
        {drafts.map(d => (
          <DraftCard key={d.key} d={d} setField={setField} onSave={() => save(d)}
            onRemove={() => setDrafts(ds => ds.filter(x => x.key !== d.key))} />
        ))}
      </div>
    </div>
  )
}

function DraftCard({ d, setField, onSave, onRemove }: {
  d: Draft
  setField: (key: string, field: keyof Draft['form'], value: any) => void
  onSave: () => void
  onRemove: () => void
}) {
  const f = d.form
  const input = (field: keyof Draft['form'], label: string, opts: { mono?: boolean; type?: string; span?: boolean } = {}) => (
    <div className={opts.span ? 'col-span-2' : ''}>
      <label className="label block mb-1">{label}</label>
      <input type={opts.type || 'text'} value={f[field] as string} disabled={d.state !== 'ready'}
        onChange={e => setField(d.key, field, e.target.value)}
        className={`input w-full text-sm ${opts.mono ? 'font-mono' : ''}`} />
    </div>
  )

  return (
    <div className="card p-5">
      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="min-w-0">
          <div className="text-xs text-patent-muted truncate">{d.fileName}</div>
          {d.state !== 'extracting' && d.state !== 'error' && (
            <div className="text-white font-medium">
              {DESIGN_JURISDICTIONS[f.jurisdiction]?.flag ?? '🌐'}{' '}
              {f.title || 'Untitled'} · <span className="font-mono text-sm">{formatDesignNumber(designAppNumber(f.jurisdiction, f.applicationNumber || ''), f.jurisdiction)}</span>
            </div>
          )}
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          {d.state === 'extracting' && <span className="flex items-center gap-2 text-sm text-patent-muted"><Loader2 className="w-4 h-4 animate-spin" /> Reading…</span>}
          {d.state === 'saved' && (
            <Link href={`/patents/${d.savedId}`} className="flex items-center gap-1.5 text-sm text-green-400 hover:underline">
              <Check className="w-4 h-4" /> Saved — open
            </Link>
          )}
          {d.existingId && d.state !== 'saved' && (
            <Link href={`/patents/${d.existingId}`} className="text-xs text-yellow-400 hover:underline">Already tracked — open</Link>
          )}
          {(d.state === 'ready' || d.state === 'saving') && !d.existingId && (
            <button onClick={onSave} disabled={d.state === 'saving'} className="btn-primary flex items-center gap-2 text-sm">
              {d.state === 'saving' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Save
            </button>
          )}
          {d.state !== 'saving' && d.state !== 'saved' && (
            <button onClick={onRemove} className="btn-ghost p-2" title="Remove"><Trash2 className="w-4 h-4" /></button>
          )}
        </div>
      </div>

      {d.state === 'error' && <p className="text-sm text-red-400 flex items-center gap-2"><AlertCircle className="w-4 h-4" /> {d.error}</p>}

      {(d.state === 'ready' || d.state === 'saving' || d.state === 'saved') && (
        <>
          {d.error && <p className="text-sm text-red-400 mb-3">{d.error}</p>}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label block mb-1">Office</label>
              <select value={f.jurisdiction} disabled={d.state !== 'ready'} onChange={e => setField(d.key, 'jurisdiction', e.target.value)} className="input w-full text-sm">
                {Array.from(new Set([...Object.keys(DESIGN_JURISDICTIONS), f.jurisdiction])).map(j => (
                  <option key={j} value={j}>{j} — {DESIGN_JURISDICTIONS[j]?.label ?? j}</option>
                ))}
              </select>
            </div>
            {input('title', 'Design / product')}
            {input('applicationNumber', 'Application number', { mono: true })}
            {input('registrationNumber', f.jurisdiction === 'US' ? 'Patent number (once granted)' : 'Registration number', { mono: true })}
            {input('filingDate', 'Filing date', { type: 'date' })}
            {input('registrationDate', f.jurisdiction === 'US' ? 'Grant date' : 'Registration date', { type: 'date' })}
            {input('owner', 'Owner / applicant')}
            {input('docketNumber', 'Agent reference / docket', { mono: true })}
            {input('agentName', 'Agent / law firm')}
            {input('inventors', 'Inventors (separate with ;)')}
          </div>
          {f.priorityClaims.length > 0 && (
            <div className="mt-4 text-xs">
              <div className="label mb-1">Priority claims</div>
              {f.priorityClaims.map((pc, i) => (
                <div key={i} className="font-mono text-patent-muted">{pc.country} {pc.applicationNumber} · {pc.filingDate ?? 'no date'}</div>
              ))}
              {d.priorityMatch ? (
                <div className="mt-1 flex items-center gap-1.5 text-patent-sky">
                  <Link2 className="w-3 h-3" /> Will be grouped in a family with “{d.priorityMatch.title}”
                </div>
              ) : (
                <div className="mt-1 text-patent-muted opacity-70">The priority application isn&apos;t in the portfolio yet — add it first to group them in a family.</div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
