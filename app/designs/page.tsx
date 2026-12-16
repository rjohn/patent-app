'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Loader2, Plus, Shapes, AlertCircle, CalendarClock, Globe } from 'lucide-react'
import { DESIGN_JURISDICTIONS, formatDesignNumber } from '@/lib/design-jurisdictions'

interface DesignRow {
  id: string
  applicationNumber: string | null
  patentNumber: string | null
  jurisdiction: string | null
  title: string
  status: string
  filingDate: string | null
  grantDate: string | null
  expirationDate: string | null
  docketNumber: string | null
  family: { id: string; name: string } | null
  priorityClaims: { country: string; applicationNumber: string; filingDate: string | null }[]
  nextRenewal: { dueDate: string; status: string; notes: string | null } | null
}

const STATUS_CLASS: Record<string, string> = {
  GRANTED: 'status-granted', PENDING: 'status-pending', ABANDONED: 'status-abandoned', EXPIRED: 'status-expired',
}

export default function DesignsPage() {
  const router = useRouter()
  const [rows, setRows] = useState<DesignRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [jurisdiction, setJurisdiction] = useState('ALL')

  useEffect(() => {
    fetch('/api/designs')
      .then(async r => { const j = await r.json(); if (!r.ok) throw new Error(j.error); setRows(j) })
      .catch(e => setError(e.message || 'Failed to load designs'))
      .finally(() => setLoading(false))
  }, [])

  const jurisdictions = useMemo(() => Array.from(new Set(rows.map(r => (r.jurisdiction || 'US').toUpperCase()))).sort(), [rows])
  const shown = jurisdiction === 'ALL' ? rows : rows.filter(r => (r.jurisdiction || 'US').toUpperCase() === jurisdiction)
  const in6Months = Date.now() + 183 * 86400000
  const dueSoon = rows.filter(r => r.nextRenewal && new Date(r.nextRenewal.dueDate).getTime() < in6Months).length

  return (
    <div className="p-8 max-w-6xl animate-fade-in">
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <h1 className="page-title">Designs</h1>
          <p className="text-muted mt-1">US design patents and foreign registered designs</p>
        </div>
        <Link href="/designs/add" className="btn-primary flex items-center gap-2 text-sm">
          <Plus className="w-4 h-4" /> Add from Receipt
        </Link>
      </div>

      <div className="grid grid-cols-3 gap-4 mb-6">
        {[
          { label: 'Design filings', value: rows.length, icon: <Shapes className="w-5 h-5" /> },
          { label: 'Jurisdictions', value: jurisdictions.length, icon: <Globe className="w-5 h-5" /> },
          { label: 'Renewals due in 6 months', value: dueSoon, icon: <CalendarClock className="w-5 h-5" /> },
        ].map(s => (
          <div key={s.label} className="card p-4 flex items-center gap-3">
            <div className="text-patent-sky">{s.icon}</div>
            <div>
              <div className="text-2xl font-semibold text-white">{s.value}</div>
              <div className="text-xs text-patent-muted">{s.label}</div>
            </div>
          </div>
        ))}
      </div>

      {jurisdictions.length > 1 && (
        <div className="flex gap-1.5 mb-4">
          {['ALL', ...jurisdictions].map(j => (
            <button key={j} onClick={() => setJurisdiction(j)}
              className="text-xs px-3 py-1.5 rounded-md transition-colors"
              style={{
                background: jurisdiction === j ? 'rgba(74,144,217,0.2)' : 'rgba(255,255,255,0.05)',
                color: jurisdiction === j ? 'var(--patent-sky)' : 'var(--patent-muted)',
              }}>
              {j === 'ALL' ? 'All' : `${DESIGN_JURISDICTIONS[j]?.flag ?? '🌐'} ${j}`}
            </button>
          ))}
        </div>
      )}

      {error && <div className="flex items-center gap-2 text-red-400 mb-4"><AlertCircle className="w-4 h-4" /> {error}</div>}

      {loading ? (
        <div className="flex items-center justify-center h-48"><Loader2 className="w-6 h-6 animate-spin text-patent-muted" /></div>
      ) : shown.length === 0 ? (
        <div className="card p-12 text-center">
          <Shapes className="w-10 h-10 text-patent-muted mx-auto mb-4" />
          <p className="text-white/70 font-medium mb-1">No designs yet</p>
          <p className="text-sm text-patent-muted">Upload a filing receipt to add a US design application or a foreign design filing.</p>
        </div>
      ) : (
        <div className="card overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-patent-muted" style={{ borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
                <th className="px-4 py-3 font-medium">Design</th>
                <th className="px-4 py-3 font-medium">Country</th>
                <th className="px-4 py-3 font-medium">App. / Reg.</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Filed</th>
                <th className="px-4 py-3 font-medium">Priority</th>
                <th className="px-4 py-3 font-medium">Next renewal</th>
                <th className="px-4 py-3 font-medium">Expires</th>
              </tr>
            </thead>
            <tbody>
              {shown.map(r => {
                const j = (r.jurisdiction || 'US').toUpperCase()
                const pc = r.priorityClaims[0]
                const due = r.nextRenewal ? new Date(r.nextRenewal.dueDate) : null
                return (
                  <tr key={r.id} onClick={() => router.push(`/designs/${r.id}`)}
                    className="cursor-pointer hover:bg-white/5 transition-colors"
                    style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                    <td className="px-4 py-3">
                      <div className="text-white font-medium">{r.title}</div>
                      {r.family && <div className="text-xs text-patent-muted truncate max-w-xs">{r.family.name}</div>}
                    </td>
                    <td className="px-4 py-3 text-xs text-patent-muted whitespace-nowrap">
                      {DESIGN_JURISDICTIONS[j]?.flag ?? '🌐'} {j}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">
                      <div style={{ color: 'var(--patent-sky)' }}>{formatDesignNumber(r.applicationNumber, j)}</div>
                      {r.patentNumber && <div className="text-patent-muted">{j === 'US' ? r.patentNumber : `Reg. ${formatDesignNumber(r.patentNumber, j)}`}</div>}
                      {r.docketNumber && <div className="text-[10px] text-patent-muted">{r.docketNumber}</div>}
                    </td>
                    <td className="px-4 py-3"><span className={STATUS_CLASS[r.status] || 'status-badge'}>{r.status}</span></td>
                    <td className="px-4 py-3 text-xs text-patent-muted">{r.filingDate?.slice(0, 10) ?? '—'}</td>
                    <td className="px-4 py-3 text-xs text-patent-muted font-mono">
                      {pc ? `${pc.country} ${pc.applicationNumber}` : '—'}
                    </td>
                    <td className="px-4 py-3 text-xs" style={{ color: due && due.getTime() < in6Months ? '#facc15' : 'var(--patent-muted)' }}>
                      {due ? due.toISOString().slice(0, 10) : j === 'US' ? 'None (US)' : '—'}
                    </td>
                    <td className="px-4 py-3 text-xs text-patent-muted">{r.expirationDate?.slice(0, 10) ?? (j === 'US' ? '15 yrs from grant' : '—')}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
