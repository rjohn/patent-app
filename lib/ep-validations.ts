// National validations of a granted EP patent, derived from INPADOC legal events
// (EPO OPS: GET /rest-services/legal/publication/epodoc/EP<n>).
//
// Evidence a state was validated (the patent took effect there):
//   PGFP  annual fee paid to the national office
//   PG25  lapse for non-payment of fees (it had to be in force to lapse that way)
//   REG   national codes that record a validation (DE R096, GB/IE FG4D, FR PLFP, …)
// A PG25 lapse "because of failure to submit a translation or pay the fee" means the
// state was never validated. A state is in force when validated and its latest
// fee payment is newer than its latest lapse.

export type ValidationStatus = 'IN_FORCE' | 'LAPSED' | 'NOT_VALIDATED'

export interface EpCountryValidation {
  country: string
  status: ValidationStatus
  validatedOn: string | null     // gazette date of the national validation record, when one exists
  nationalNumber: string | null  // national file number when the office reports one (e.g. DE 602012047512)
  lastFeeYear: number | null     // patent year of the latest national annual fee paid
  lastFeeDate: string | null
  lapsedOn: string | null
  lapseReason: string | null
}

export interface EpValidations {
  inForce: string[]        // country codes, sorted
  lapsed: string[]         // validated, later lapsed
  countries?: EpCountryValidation[]  // per-state detail (validated + not-validated states with events)
  checkedAt: string        // ISO timestamp
}

const VALIDATION_REG_CODES: Record<string, string[]> = {
  DE: ['R096'], GB: ['FG4D'], IE: ['FG4D'], FR: ['PLFP'], CH: ['EP'], ES: ['FG2A'], SE: ['TRGR'],
  NL: ['FP', 'T3'], DK: ['T3'], AT: ['UEP', 'REF'], FI: ['FGE'], NO: ['T2'], PT: ['SC4A'], PL: ['T3'], IT: ['IT'],
}

const cleanReason = (r: string) =>
  /TRANSLATION/i.test(r) ? 'Not validated (no translation / fee filed)'
  : /NON-PAYMENT/i.test(r) ? 'Annual fee not paid'
  : r ? r.charAt(0) + r.slice(1).toLowerCase() : null

export function parseEpValidations(xml: string, now = new Date()): EpValidations {
  type Acc = { validated: boolean; evidence: string[]; nationalNumber: string | null; fee: { date: string; year: number | null } | null; lapse: { date: string; reason: string } | null }
  const byCountry = new Map<string, Acc>()
  const acc = (c: string) => {
    let a = byCountry.get(c)
    if (!a) { a = { validated: false, evidence: [], nationalNumber: null, fee: null, lapse: null }; byCountry.set(c, a) }
    return a
  }

  const re = /<ops:legal code="([^"]*)"[\s\S]*?<\/ops:legal>/g
  let m: RegExpExecArray | null
  while ((m = re.exec(xml))) {
    const block = m[0]
    const code = m[1].trim()
    const field = (k: string) => block.match(new RegExp(`<ops:${k}[^>]*>([^<]*)<`))?.[1]?.trim() ?? ''
    const country = field('L501EP').toUpperCase()
    if (!/^[A-Z]{2}$/.test(country)) continue
    const date = field('L007EP') // gazette date, YYYY-MM-DD

    if (code === 'PGFP') {
      const a = acc(country)
      a.validated = true
      const year = parseInt(field('L520EP'), 10)
      if (!a.fee || date > a.fee.date) a.fee = { date, year: Number.isFinite(year) ? year : null }
    } else if (code === 'PG25') {
      const a = acc(country)
      const reason = field('L510EP')
      if (!/TRANSLATION/i.test(reason)) a.validated = true
      if (!a.lapse || date > a.lapse.date) a.lapse = { date, reason }
    } else if (code === 'REG') {
      const regCode = field('L502EP').toUpperCase()
      const natNum = field('L503EP')
      const a = acc(country)
      if (VALIDATION_REG_CODES[country]?.includes(regCode)) { a.validated = true; a.evidence.push(date) }
      if (natNum && !a.nationalNumber) a.nationalNumber = natNum
    }
  }

  const countries: EpCountryValidation[] = []
  for (const [country, a] of Array.from(byCountry.entries()).sort(([x], [y]) => x.localeCompare(y))) {
    if (!a.validated && !a.lapse) continue // only incidental REG notes, nothing to report
    // A translation-failure lapse after the only "evidence" means it never took effect (e.g. AT REF then lapse)
    const neverValidated = !a.validated || (!!a.lapse && /TRANSLATION/i.test(a.lapse.reason) && !a.fee)
    const lapsedNow = !!a.lapse && a.lapse.date >= (a.fee?.date ?? '')
    countries.push({
      country,
      status: neverValidated ? 'NOT_VALIDATED' : lapsedNow ? 'LAPSED' : 'IN_FORCE',
      validatedOn: neverValidated ? null : (a.evidence.sort()[0] ?? null),
      nationalNumber: neverValidated ? null : a.nationalNumber,
      lastFeeYear: a.fee?.year ?? null,
      lastFeeDate: a.fee?.date ?? null,
      lapsedOn: a.lapse?.date ?? null,
      lapseReason: a.lapse ? cleanReason(a.lapse.reason) : null,
    })
  }

  return {
    inForce: countries.filter(c => c.status === 'IN_FORCE').map(c => c.country),
    lapsed: countries.filter(c => c.status === 'LAPSED').map(c => c.country),
    countries,
    checkedAt: now.toISOString(),
  }
}
