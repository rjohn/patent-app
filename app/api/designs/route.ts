import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { createDesign } from '@/lib/designs'

export const dynamic = 'force-dynamic'

// GET: every DESIGN record with its next open renewal and priority claims.
export async function GET() {
  try {
    const designs = await prisma.patent.findMany({
      where: { type: 'DESIGN' },
      orderBy: [{ filingDate: 'asc' }, { applicationNumber: 'asc' }],
      select: {
        id: true, applicationNumber: true, patentNumber: true, jurisdiction: true, title: true, status: true,
        filingDate: true, grantDate: true, expirationDate: true, docketNumber: true, assignee: true,
        family: { select: { id: true, name: true } },
        priorityClaims: { select: { country: true, applicationNumber: true, filingDate: true } },
        maintenanceFees: {
          where: { status: { in: ['UPCOMING', 'DUE', 'OVERDUE'] } },
          orderBy: { dueDate: 'asc' }, take: 1,
          select: { dueDate: true, status: true, notes: true },
        },
      },
    })
    return NextResponse.json(designs.map(({ maintenanceFees, ...d }) => ({ ...d, nextRenewal: maintenanceFees[0] ?? null })))
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Failed to fetch designs' }, { status: 500 })
  }
}

// POST: create a DESIGN record — see createDesign() in lib/designs.ts.
export async function POST(req: NextRequest) {
  const result = await createDesign(await req.json().catch(() => ({})))
  if (!result.ok) return NextResponse.json({ error: result.error, ...(result.id ? { id: result.id } : {}) }, { status: result.status })
  return NextResponse.json(result.patent, { status: 201 })
}
