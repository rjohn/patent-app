import { z } from 'zod'
import type { Patent } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { designAppNumber } from '@/lib/design-jurisdictions'

export { DESIGN_JURISDICTIONS, designAppNumber, formatDesignNumber } from '@/lib/design-jurisdictions'

// ── Design protection rules by office ─────────────────────────────────────────
//
// US design patents: 15-year term from grant (14 years if filed before 2015-05-13), no maintenance fees.
// UK registered designs (UKIPO) and EU Registered Community Designs (EUIPO): registered for
// 5-year periods from the filing date, renewable up to 25 years, 6-month late-renewal grace.
// Other offices have no built-in schedule; add renewals manually on the Fees tab.

const FIVE_YEAR_RENEWALS = new Set(['GB', 'EM'])

function addYears(d: Date, years: number): Date {
  const r = new Date(d)
  r.setUTCFullYear(r.getUTCFullYear() + years)
  return r
}
function addMonths(d: Date, months: number): Date {
  const r = new Date(d)
  r.setUTCMonth(r.getUTCMonth() + months)
  return r
}
function endOfMonth(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0))
}

/** Expiry date for a design, or null when it can't be computed yet. */
export function designExpiry(p: { jurisdiction: string | null; filingDate: Date | null; grantDate: Date | null }): Date | null {
  const j = (p.jurisdiction || 'US').toUpperCase()
  if (j === 'US') {
    if (!p.grantDate) return null
    const pre2015 = p.filingDate && p.filingDate < new Date('2015-05-13')
    return addYears(p.grantDate, pre2015 ? 14 : 15)
  }
  if (FIVE_YEAR_RENEWALS.has(j) && p.filingDate) {
    const end = addYears(p.filingDate, 25)
    return j === 'EM' ? endOfMonth(end) : end
  }
  return null
}

export interface DesignRenewal {
  period: number        // 2..5 (the 5-year period being paid for)
  dueDate: Date
  gracePeriodEnd: Date
  label: string
}

/** Renewal schedule for a design, empty for offices without periodic renewals (e.g. US). */
export function designRenewals(p: { jurisdiction: string | null; filingDate: Date | null }): DesignRenewal[] {
  const j = (p.jurisdiction || 'US').toUpperCase()
  if (!FIVE_YEAR_RENEWALS.has(j) || !p.filingDate) return []
  return [5, 10, 15, 20].map((yr, i) => {
    const anniversary = addYears(p.filingDate!, yr)
    const dueDate = j === 'EM' ? endOfMonth(anniversary) : anniversary
    return {
      period: i + 2,
      dueDate,
      gracePeriodEnd: addMonths(dueDate, 6),
      label: `${yr}-year renewal (years ${yr + 1}–${yr + 5})`,
    }
  })
}

/**
 * Rebuilds the renewal rows for a design record, keeping any already marked PAID/WAIVED,
 * and sets expirationDate. Returns the fee rows now on file.
 */
export async function syncDesignFees(patentId: string) {
  const p = await prisma.patent.findUnique({
    where: { id: patentId },
    select: { id: true, jurisdiction: true, filingDate: true, grantDate: true, maintenanceFees: true },
  })
  if (!p) throw new Error('Not found')

  const schedule = designRenewals(p)
  const settled = new Map(
    p.maintenanceFees
      .filter(f => f.feeType === 'RENEWAL' && (f.status === 'PAID' || f.status === 'WAIVED'))
      .map(f => [f.dueDate.toISOString().slice(0, 10), f]),
  )
  const now = new Date()

  await prisma.$transaction([
    prisma.maintenanceFee.deleteMany({ where: { patentId, feeType: 'RENEWAL', status: { notIn: ['PAID', 'WAIVED'] } } }),
    ...schedule
      .filter(r => !settled.has(r.dueDate.toISOString().slice(0, 10)))
      .map(r => prisma.maintenanceFee.create({
        data: {
          patentId,
          feeType: 'RENEWAL',
          dueDate: r.dueDate,
          gracePeriodEnd: r.gracePeriodEnd,
          status: r.gracePeriodEnd < now ? 'OVERDUE' : r.dueDate < now ? 'DUE' : 'UPCOMING',
          currency: (p.jurisdiction || '').toUpperCase() === 'GB' ? 'GBP' : 'EUR',
          notes: `Design ${r.label}`,
        },
      })),
    prisma.patent.update({ where: { id: patentId }, data: { expirationDate: designExpiry(p) } }),
  ])

  return prisma.maintenanceFee.findMany({ where: { patentId }, orderBy: { dueDate: 'asc' } })
}

// ── Create a DESIGN record ────────────────────────────────────────────────────

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional()

export const CreateDesignSchema = z.object({
  jurisdiction: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, 'Jurisdiction must be a 2-letter code'),
  applicationNumber: z.string().trim().min(1, 'Application number is required'),
  registrationNumber: z.string().trim().nullable().optional(),
  title: z.string().trim().min(1, 'Title is required').max(500),
  filingDate: isoDate,
  registrationDate: isoDate,
  owner: z.string().trim().nullable().optional(),
  inventors: z.array(z.string()).optional().default([]),
  agentName: z.string().trim().nullable().optional(),
  docketNumber: z.string().trim().nullable().optional(),
  priorityClaims: z.array(z.object({
    country: z.string().trim().toUpperCase(),
    applicationNumber: z.string().trim().min(1),
    filingDate: isoDate,
  })).optional().default([]),
  familyId: z.string().nullable().optional(),
  extracted: z.any().optional(),   // raw extraction result, kept in rawJsonData
  sourceFile: z.string().nullable().optional(),
})

export type CreateDesignResult =
  | { ok: true; patent: Patent }
  | { ok: false; status: number; error: string; id?: string }

/**
 * Creates a DESIGN record (from a reviewed receipt extraction or typed in), links it to the family of the
 * portfolio application it claims priority from (creating the family if needed), and generates renewals.
 */
export async function createDesign(input: unknown): Promise<CreateDesignResult> {
  const parsed = CreateDesignSchema.safeParse(input)
  if (!parsed.success) return { ok: false, status: 400, error: parsed.error.issues[0]?.message ?? 'Invalid input' }
  const d = parsed.data
  const applicationNumber = designAppNumber(d.jurisdiction, d.applicationNumber)

  const existing = await prisma.patent.findUnique({ where: { applicationNumber }, select: { id: true } })
  if (existing) return { ok: false, status: 409, error: `${applicationNumber} is already tracked`, id: existing.id }

  const regNum = d.registrationNumber ? designAppNumber(d.jurisdiction, d.registrationNumber) : null
  if (regNum) {
    const clash = await prisma.patent.findUnique({ where: { patentNumber: regNum }, select: { id: true } })
    if (clash) return { ok: false, status: 409, error: `Registration ${regNum} is already tracked`, id: clash.id }
  }

  // Family: explicit choice, else the family of a portfolio record named in a priority claim.
  // If that priority record has no family yet, create one for both.
  let familyId = d.familyId || null
  if (!familyId && d.priorityClaims.length) {
    const priorityRecord = await prisma.patent.findFirst({
      where: { applicationNumber: { in: d.priorityClaims.map(pc => designAppNumber(pc.country || 'US', pc.applicationNumber)) } },
      select: { id: true, title: true, familyId: true },
    })
    if (priorityRecord?.familyId) familyId = priorityRecord.familyId
    else if (priorityRecord) {
      const fam = await prisma.patentFamily.create({
        data: { name: `${priorityRecord.title} (Design)`, technologyArea: 'Design' },
      })
      await prisma.patent.update({ where: { id: priorityRecord.id }, data: { familyId: fam.id } })
      familyId = fam.id
    }
  }

  const registered = d.jurisdiction !== 'US' && !!(regNum || d.registrationDate)
  const granted = d.jurisdiction === 'US' && !!d.registrationDate
  const earliestPriority = d.priorityClaims.map(pc => pc.filingDate).filter((x): x is string => !!x).sort()[0]

  const patent = await prisma.patent.create({
    data: {
      type: 'DESIGN',
      jurisdiction: d.jurisdiction,
      applicationNumber,
      patentNumber: regNum,
      title: d.title,
      status: registered || granted ? 'GRANTED' : 'PENDING',
      // Same convention as utility applications: pending filings are tracked applications
      // (Tracked Applications page) and join the portfolio (Patents list, counts) once granted/registered.
      source: registered || granted ? 'PORTFOLIO' : 'CONTINUATION',
      filingDate: d.filingDate ? new Date(d.filingDate) : null,
      grantDate: d.registrationDate ? new Date(d.registrationDate) : null,
      priorityDate: earliestPriority ? new Date(earliestPriority) : null,
      assignee: d.owner || null,
      attorney: d.agentName || null,
      inventors: d.inventors,
      docketNumber: d.docketNumber || null,
      familyId,
      rawJsonData: d.extracted ? { source: 'receipt', sourceFile: d.sourceFile ?? null, extracted: d.extracted } : undefined,
      priorityClaims: {
        create: d.priorityClaims.map(pc => ({
          country: pc.country,
          applicationNumber: pc.applicationNumber,
          filingDate: pc.filingDate ? new Date(pc.filingDate) : null,
        })),
      },
    },
  })

  await syncDesignFees(patent.id)
  return { ok: true, patent }
}
