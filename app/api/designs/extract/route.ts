import { NextRequest, NextResponse } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import { prisma } from '@/lib/prisma'
import { extractDesignReceipt } from '@/lib/design-receipt'
import { designAppNumber } from '@/lib/designs'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// POST multipart { file: PDF } → extracted design fields, plus any existing record with the same number
// and the portfolio records its priority claims point to. Nothing is saved here.
export async function POST(req: NextRequest) {
  const form = await req.formData().catch(() => null)
  const file = form?.get('file') as File | null
  if (!file) return NextResponse.json({ error: 'No file provided' }, { status: 400 })
  if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
    return NextResponse.json({ error: 'Only PDF files are supported' }, { status: 400 })
  }

  try {
    const extracted = await extractDesignReceipt(Buffer.from(await file.arrayBuffer()))
    const jurisdiction = (extracted.jurisdiction || 'US').toUpperCase()
    const appNum = extracted.applicationNumber ? designAppNumber(jurisdiction, extracted.applicationNumber) : null

    const existing = appNum
      ? await prisma.patent.findUnique({ where: { applicationNumber: appNum }, select: { id: true, title: true } })
      : null

    const priorityNums = extracted.priorityClaims.map(pc => designAppNumber(pc.country || 'US', pc.applicationNumber))
    const priorityMatches = priorityNums.length
      ? await prisma.patent.findMany({
          where: { applicationNumber: { in: priorityNums } },
          select: { id: true, applicationNumber: true, title: true, familyId: true },
        })
      : []

    return NextResponse.json({ fileName: file.name, extracted, existing, priorityMatches })
  } catch (e) {
    console.error('[designs/extract]', e)
    const msg = e instanceof Anthropic.APIError ? `Claude API error (${e.status})` : (e as Error).message
    return NextResponse.json({ error: msg || 'Extraction failed' }, { status: 502 })
  }
}
