import { afterEach, describe, expect, it, vi } from 'vitest'
import { countryIndicator, extractHtml, getRetrieval, readResearch, searchResearch } from './research'
import { prepareMarket } from './market-evidence'
import { checkStudySources } from './study-sources'
import { askJojoStudyPlan } from './ask-jojo-study'
import type { RunRecord } from './types'

afterEach(() => vi.unstubAllGlobals())

function smallPdf() {
  const stream = 'BT /F1 12 Tf 20 100 Td (Household count 42) Tj ET'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream',
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = [0]
  objects.forEach((object, i) => { offsets.push(pdf.length); pdf += (i + 1) + ' 0 obj\n' + object + '\nendobj\n' })
  const xref = pdf.length
  pdf += 'xref\n0 ' + offsets.length + '\n0000000000 65535 f \n'
  for (const offset of offsets.slice(1)) pdf += String(offset).padStart(10, '0') + ' 00000 n \n'
  return new TextEncoder().encode(pdf + 'trailer\n<< /Size ' + offsets.length + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF')
}

describe('focused source research', () => {
  it('extracts page text and retains matching evidence receipts', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      '<html><head><title>Local report</title><meta property="article:published_time" content="2025-04-01"></head><body><nav>Menu</nav><main><p>Household count 42</p></main></body></html>',
      { headers: { 'content-type': 'text/html' } },
    )))
    expect(extractHtml('<html><body><p>Visible</p><script>Hidden</script></body></html>').text).toBe('Visible')
    const read = await readResearch('https://example.org/report')
    expect(read.extractedText).toContain('Household count 42')
    expect(getRetrieval(read.retrievalId).url).toBe('https://example.org/report')
    const run = { input: {} } as RunRecord
    const request = { sources: [{ id: 's1', retrievalId: read.retrievalId, quote: 'Household count 42' }],
      findings: [{ id: 'f1', sourceId: 's1', kind: 'demand', statement: 'The report lists 42 households',
        locator: 'Report paragraph', limitations: 'Example area only' }] }
    const draft = prepareMarket(run, request)
    expect(draft.evidence.sources[0].retrievalId).toBe(read.retrievalId)
    expect(() => prepareMarket(run, { ...request, sources: [{ ...request.sources[0], quote: 'Not in report' }] })).toThrow(/Quote/)
    const plan = askJojoStudyPlan()
    plan.populationBasis.sources = [{ title: 'Local report', url: read.url, accessedAt: read.retrievedAt + 'T00:00:00.000Z',
      supports: 'Household count', limitations: 'Example area only', retrievalId: read.retrievalId, quote: 'Household count 42', locator: 'Main paragraph' }]
    expect(() => checkStudySources(plan)).not.toThrow()
    plan.populationBasis.sources[0].quote = 'Invented figure'
    expect(() => checkStudySources(plan)).toThrow(/quoted text/)
  })

  it('reads PDF text with page markers', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(smallPdf(), { headers: { 'content-type': 'application/pdf' } })))
    const read = await readResearch('https://example.org/report.pdf')
    expect(read.format).toBe('pdf')
    expect(read.pagesRead).toBe(1)
    expect(read.extractedText).toContain('[Page 1]')
    expect(read.extractedText).toContain('Household count 42')
  })

  it('preserves indicator definitions and missing observations', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      const url = String(input)
      if (url.includes('/country/PH?')) return Response.json([{}, [{ id: 'PHL', name: 'Philippines' }]])
      if (url.includes('/country/PHL/indicator/')) return Response.json([{}, [
        { date: '2024', value: 12, country: { value: 'Philippines' } }, { date: '2023', value: null },
      ]])
      return Response.json([{}, [{ id: 'SP.POP.TOTL', name: 'Population', sourceNote: 'Definition' }]])
    }))
    const data = await countryIndicator('PH', 'SP.POP.TOTL', 2023, 2024)
    expect(data.countryCode).toBe('PHL')
    expect(data.definition.sourceNote).toBe('Definition')
    expect(data.observations[1].value).toBeNull()
    expect(data.sourceUrl).toContain('2023:2024')
  })

  it('labels scholarly search as metadata', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ message: { items: [
      { title: ['A study'], DOI: '10.1234/example', abstract: '<p>Summary</p>' },
    ] } })))
    const results = await searchResearch('household study', 'scholarly', 2)
    expect(results.scope).toBe('scholarly metadata')
    expect(results.results[0].snippet).toBe('Summary')
  })
})
