import Anthropic from '@anthropic-ai/sdk'

// Reads a design filing receipt / registration certificate PDF (USPTO, UKIPO, EUIPO, WIPO Hague…)
// and returns the bibliographic fields needed to create a DESIGN Patent record.

export interface ExtractedDesign {
  documentKind: string
  jurisdiction: string                // ISO-2 office code: US, GB, EM (EUIPO), WO (Hague), CN, JP…
  applicationNumber: string | null    // as printed
  registrationNumber: string | null
  filingDate: string | null           // YYYY-MM-DD
  registrationDate: string | null     // YYYY-MM-DD (UK/EU registration, or US grant date)
  title: string                       // product / article name
  owner: string | null
  inventors: string[]
  agentName: string | null
  agentReference: string | null       // attorney/agent docket
  priorityClaims: { country: string; applicationNumber: string; filingDate: string | null }[]
  disclaimer: string | null
  deferredRegistration: boolean | null
  notes: string | null
}

const nullableString = { type: ['string', 'null'] }
const nullableDate = { type: ['string', 'null'], description: 'YYYY-MM-DD' }

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'documentKind', 'jurisdiction', 'applicationNumber', 'registrationNumber', 'filingDate', 'registrationDate',
    'title', 'owner', 'inventors', 'agentName', 'agentReference', 'priorityClaims', 'disclaimer',
    'deferredRegistration', 'notes',
  ],
  properties: {
    documentKind: { type: 'string', description: 'e.g. "USPTO filing receipt", "UKIPO design application", "UKIPO registration certificate"' },
    jurisdiction: { type: 'string', description: 'Two-letter code of the office the design was filed at: US, GB, EM (EUIPO), WO (WIPO Hague), CN, JP, KR, CA…' },
    applicationNumber: nullableString,
    registrationNumber: nullableString,
    filingDate: nullableDate,
    registrationDate: nullableDate,
    title: { type: 'string', description: 'The product/article the design is applied to, e.g. "Canister"' },
    owner: nullableString,
    inventors: { type: 'array', items: { type: 'string' } },
    agentName: { type: ['string', 'null'], description: 'Law firm / agent of record' },
    agentReference: { type: ['string', 'null'], description: "The agent's or attorney's docket / reference number" },
    priorityClaims: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['country', 'applicationNumber', 'filingDate'],
        properties: {
          country: { type: 'string', description: 'Two-letter country code' },
          applicationNumber: { type: 'string' },
          filingDate: nullableDate,
        },
      },
    },
    disclaimer: nullableString,
    deferredRegistration: { type: ['boolean', 'null'] },
    notes: { type: ['string', 'null'], description: 'Short factual items printed on the document that do not fit other fields (e.g. confirmation number, art unit). No analysis or commentary. Null if none.' },
  },
}

const PROMPT = `This PDF is an official document for a design application or registration (for example a USPTO
design patent filing receipt, or a UK IPO registered design application / certificate). Extract its details.

- Copy numbers exactly as printed (keep slashes/commas, e.g. "30/067,476").
- Dates as YYYY-MM-DD. A "provisional" filing date is still the filing date.
- For a USPTO filing receipt, the attorney docket number goes in agentReference and the applicant in owner.
- Use null for anything the document does not state; do not guess.`

export async function extractDesignReceipt(pdf: Buffer): Promise<ExtractedDesign> {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })
  const message = await client.beta.messages.create({
    model: 'claude-opus-5-5',
    max_tokens: 4096,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
    messages: [{
      role: 'user',
      content: [
        { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdf.toString('base64') } },
        { type: 'text', text: PROMPT },
      ],
    }],
  })

  if (message.stop_reason === 'refusal') throw new Error('The document could not be processed')
  if (message.stop_reason === 'max_tokens') throw new Error('Extraction was cut off')
  const text = message.content.find(b => b.type === 'text')
  if (!text || text.type !== 'text') throw new Error('No data returned')
  return JSON.parse(text.text) as ExtractedDesign
}
