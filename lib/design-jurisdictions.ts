// Client-safe design helpers (no Prisma import).

export const DESIGN_JURISDICTIONS: Record<string, { label: string; office: string; flag: string }> = {
  US: { label: 'United States',  office: 'USPTO', flag: '🇺🇸' },
  GB: { label: 'United Kingdom', office: 'UKIPO', flag: '🇬🇧' },
  EM: { label: 'European Union', office: 'EUIPO', flag: '🇪🇺' },
  WO: { label: 'Hague (WIPO)',   office: 'WIPO',  flag: '🌐' },
}

/** Patent.applicationNumber form: US digits only ("30067476"); other offices prefixed ("GB6576312"). */
export function designAppNumber(jurisdiction: string, raw: string): string {
  const j = jurisdiction.toUpperCase()
  const cleaned = raw.replace(/[^0-9A-Za-z]/g, '').replace(new RegExp(`^${j}`, 'i'), '')
  return j === 'US' ? cleaned.replace(/\D/g, '') : `${j}${cleaned}`
}

/** 30067476 → 30/067,476 ; GB6576312 → GB 6576312 */
export function formatDesignNumber(n: string | null, jurisdiction: string | null): string {
  if (!n) return '—'
  const j = (jurisdiction || 'US').toUpperCase()
  if (j === 'US' && /^\d{8}$/.test(n)) return `${n.slice(0, 2)}/${n.slice(2, 5)},${n.slice(5)}`
  return n.startsWith(j) ? `${j} ${n.slice(j.length)}` : n
}
