// Bulk-add design records from receipt PDFs (same path as /designs/add).
//   npx tsx --env-file=.env.local scripts/design-import.ts [--dry-run] <file.pdf> [...]
// US receipts are saved first so foreign filings claiming priority from them land in the same family.
import { readFileSync } from 'fs'
import { basename } from 'path'
import { extractDesignReceipt, type ExtractedDesign } from '../lib/design-receipt'
import { createDesign } from '../lib/designs'
import { prisma } from '../lib/prisma'

async function main() {
  const args = process.argv.slice(2)
  const dryRun = args.includes('--dry-run')
  const files = args.filter(a => a !== '--dry-run')
  if (!files.length) { console.error('Usage: design-import.ts [--dry-run] <file.pdf> ...'); process.exit(1) }

  const extracted: { file: string; x: ExtractedDesign }[] = []
  for (const file of files) {
    const x = await extractDesignReceipt(readFileSync(file))
    console.log(`read  ${basename(file)} → ${x.jurisdiction} ${x.applicationNumber} "${x.title}" filed ${x.filingDate}` +
      (x.priorityClaims.length ? ` (priority ${x.priorityClaims.map(p => `${p.country} ${p.applicationNumber}`).join(', ')})` : ''))
    extracted.push({ file, x })
  }
  if (dryRun) return

  extracted.sort((a, b) => Number(b.x.jurisdiction === 'US') - Number(a.x.jurisdiction === 'US'))
  for (const { file, x } of extracted) {
    const r = await createDesign({
      jurisdiction: x.jurisdiction, applicationNumber: x.applicationNumber ?? '', registrationNumber: x.registrationNumber,
      title: x.title, filingDate: x.filingDate, registrationDate: x.registrationDate, owner: x.owner,
      inventors: x.inventors, agentName: x.agentName, docketNumber: x.agentReference, priorityClaims: x.priorityClaims,
      extracted: x, sourceFile: basename(file),
    })
    console.log(r.ok ? `saved ${r.patent.applicationNumber} (${r.patent.id})` : `skip  ${basename(file)}: ${r.error}`)
  }
}

main().catch(e => { console.error(e); process.exit(1) }).finally(() => prisma.$disconnect())
