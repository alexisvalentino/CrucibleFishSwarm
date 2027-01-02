import type { StudyPlan } from './adaptive-study'

type Scope = StudyPlan['geography']['scope']
type Scalar = string | number | boolean
const asOf = '2026-12-18T00:00:00.000Z'
const census = 'https://psa.gov.ph/content/household-population-number-households-and-average-household-size-philippines-2024-census'
const regionalTable = 'https://psa.gov.ph/system/files/phcd/Press%20Release_Number%20of%20Households.pdf#page=3'
const sex = 'https://psa.gov.ph/content/age-and-sex-distribution-philippine-population-2024-census-population'
const housing = 'https://psa.gov.ph/statistics/income-expenditure/apis/node/1684059920'
const rooms = 'https://openstat.psa.gov.ph/PXWeb/pxweb/en/DB/DB__1D/5001D3BSLE1.px/'
const ncr = 'https://rssoncr.psa.gov.ph/system/files/publication/2026%20Regional%20Social%20Economic%20Trends%20%28RSET%29.pdf'
const davao = 'https://rsso11.psa.gov.ph/content/household-population-number-households-and-average-household-size-davao-region-2024-census'
const values = (items: Array<[Scalar, number]>) => items.map(([value, weight]) => ({ value, weight }))
const roomMix = (one: number, two: number) => values([[1, one], [2, two], [3, 12], [4, 5], [5, 100 - one - two - 17]])
const propertyMix = (single: number, apartment: number, other: number) =>
  values([['Single house', single], ['Apartment or rowhouse', apartment], ['Other building', other]])

/** PSA 2024 Census, Table C. Counts cover households of all kinds. */
const regions: Array<[string, number, number, string[]]> = [
  ['National Capital Region', 3738378, 3.7, ['NCR', 'Metro Manila']],
  ['Cordillera Administrative Region', 473422, 3.8, ['CAR']],
  ['Ilocos Region', 1451660, 3.7, ['Region I']],
  ['Cagayan Valley', 985185, 3.8, ['Region II']],
  ['Central Luzon', 3515396, 3.7, ['Region III']],
  ['CALABARZON', 4815565, 3.5, ['Region IV-A', 'Region 4A']],
  ['MIMAROPA Region', 837270, 3.9, ['MIMAROPA', 'Region IV-B']],
  ['Bicol Region', 1470175, 4.1, ['Region V']],
  ['Western Visayas', 1249201, 3.9, ['Region VI']],
  ['Negros Island Region', 1321004, 3.7, ['NIR']],
  ['Central Visayas', 1783736, 3.7, ['Region VII']],
  ['Eastern Visayas', 1155969, 4.0, ['Region VIII']],
  ['Zamboanga Peninsula', 1217556, 4.2, ['Region IX']],
  ['Northern Mindanao', 1337636, 3.9, ['Region X']],
  ['Davao Region', 1513680, 3.5, ['Region XI']],
  ['SOCCSKSARGEN', 1174715, 3.8, ['Region XII']],
  ['Caraga', 706133, 4.0, ['Region XIII']],
  ['BARMM', 918525, 4.9, ['Bangsamoro', 'Bangsamoro Autonomous Region in Muslim Mindanao']],
]
const normalize = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')
const findRegion = (name: string) => regions.find(([label, , , aliases]) => [label, ...aliases].some(a => normalize(a) === normalize(name)))

/** Shape an illustrative size distribution to the published regional mean. */
function sizesForMean(mean: number) {
  const base = [5, 14, 24, 27, 18, 8, 3, 1]
  const weights = (tilt: number) => base.map((w, i) => w * Math.exp(tilt * (i - 3)))
  const expected = (w: number[]) => w.reduce((n, v, i) => n + v * (i + 1), 0) / w.reduce((a, b) => a + b, 0)
  let low = -3, high = 3
  for (let i = 0; i < 60; i++) {
    const mid = (low + high) / 2
    if (expected(weights(mid)) < mean) low = mid
    else high = mid
  }
  return weights((low + high) / 2).map((weight, i) => ({ value: i + 1, weight }))
}

/** Public household benchmarks inform a targeted, illustrative customer sample. */
export function askJojoPopulation(regionInput: string, scopeInput?: Scope, locations?: StudyPlan['geography']['locations']) {
  const region = regionInput.trim() || (scopeInput === 'global' ? 'Global' : 'Unspecified location')
  const normalized = normalize(region)
  const country = ['philippines', 'the philippines'].includes(normalized)
  const regional = findRegion(region)
  const cityMean = ['quezon city', 'davao city', 'city of davao'].includes(normalized) ? 3.4
    : ['manila', 'city of manila'].includes(normalized) ? 3.9 : undefined
  const inferredScope: Scope = !regionInput.trim() ? (scopeInput === 'global' ? 'global' : 'unspecified')
    : country ? 'country' : regional ? 'region' : cityMean !== undefined || /\bcity\b/i.test(region) ? 'city'
    : /\b(barangay|neighborhood)\b/i.test(region) ? 'hyperlocal' : /\btown\b/i.test(region) ? 'town' : 'region'
  const scope = scopeInput ?? inferredScope
  const known = scope === inferredScope && (country || !!regional || cityMean !== undefined)
  const geography: StudyPlan['geography'] = { scope, ...(regionInput.trim() ? { place: regionInput.trim() } : scope === 'global' ? { place: 'Global' } : {}), locations: locations ?? (country && scope === 'country'
    ? regions.map(([name, count]) => ({ name, weight: count / 1000 })) : [{ name: region, weight: 1 }]) }
  const sources: StudyPlan['populationBasis']['sources'] = known ? [
    { title: 'PSA 2024 Census · household size', url: census, accessedAt: asOf, supports: 'National and regional household context', limitations: 'All households, including those outside the target customer group.' },
    { title: 'PSA 2024 Census · regional table', url: regionalTable, accessedAt: asOf, supports: 'Household counts and average size for each region, Table C', limitations: 'Regional household totals are used as proxies for customer distribution.' },
    { title: 'PSA 2024 Census · age and sex', url: sex, accessedAt: asOf, supports: 'National household population sex split of 50.5% and 49.5%', limitations: 'All ages nationally; contact-level and local splits are assumptions.' },
    { title: 'PSA 2022 APIS · housing and appliances', url: housing, accessedAt: asOf, supports: 'National and NCR building types', limitations: 'Families in general, not the company customer base.' },
    { title: 'PSA 2022 NDHS · sleeping rooms', url: rooms, accessedAt: asOf, supports: 'One, two and three or more sleeping rooms by region', limitations: 'Three or more is grouped. The split above two is assumed.' },
  ] : []
  if (known && cityMean !== undefined) sources.push(normalized.includes('davao')
    ? { title: 'PSA 2024 Census · Davao', url: davao, accessedAt: asOf, supports: 'Davao City household size', limitations: 'All households in the city.' }
    : { title: 'PSA NCR 2026 regional trends', url: ncr, accessedAt: asOf, supports: '2024 household size in NCR cities', limitations: 'All households in the city.' })
  const mixes: NonNullable<StudyPlan['populationMixes']> = [
    { field: 'householdSize', values: sizesForMean(known ? cityMean ?? regional?.[2] ?? 3.8 : 3.8) },
    { field: 'sleepingRooms', values: known ? roomMix(42.5, 38.6) : values([[1, 1], [2, 2], [3, 2], [4, 1]]) },
    { field: 'otherRooms', values: values([[1, 65], [2, 30], [3, 5]]) },
  ]
  if (known && country && scope === 'country' && !locations) {
    for (const [name, , mean] of regions) mixes.push({ field: 'householdSize', when: { field: '@location', equals: name }, values: sizesForMean(mean) })
    mixes.push(
      { field: 'sleepingRooms', values: roomMix(42.08, 39.09) },
      { field: 'propertyType', values: propertyMix(92.35, 5.0, 2.65) },
      { field: 'sleepingRooms', when: { field: '@location', equals: 'National Capital Region' }, values: roomMix(45.4, 35.2) },
      { field: 'propertyType', when: { field: '@location', equals: 'National Capital Region' }, values: propertyMix(76.1, 12.9, 11) },
    )
  } else if (known && regional?.[0] === 'National Capital Region') {
    mixes.push({ field: 'sleepingRooms', values: roomMix(45.4, 35.2) }, { field: 'propertyType', values: propertyMix(76.1, 12.9, 11) })
  }
  return {
    geography, populationMixes: mixes,
    populationBasis: { mode: known ? 'source_informed' as const : 'assumptions' as const,
      note: known ? 'Public household benchmarks inform the sample. Local proxies, target customer shares, age, detailed distributions and behavior remain assumptions.' : 'No local customer data was supplied. All population and behavior weights are editable assumptions.', sources,
      assumptions: [
        country && known && scope === 'country' && !locations ? 'Regional sample sizes follow 2024 household counts across the Philippines.' : 'The selected locations represent the requested scope. Unspecified location weights are illustrative.',
        'Target mix assumes 90% existing customers, 85% homeowners and 80% air-conditioner owners or prospects. No company customer roster was supplied.',
        'Contact age and housing tenure weights are assumptions. National sex and housing figures are proxies where used.',
        'Household sizes follow the published regional averages where available. Detailed size and room distributions are assumed.',
        'Request mix and need for human help vary by customer relationship and request type. Behavior weights are assumptions.',
        'Behavior rates are shared across locations until local usage evidence is available.',
      ] },
    populationContext: { unit: 'household' as const, memberCountField: 'householdSize',
      breakdowns: { rooms: 'totalRooms', property: 'propertyType', sex: 'sex', age: 'ageBand' },
      profileFields: ['relationship', 'productGroup', 'tenure', 'requestType'],
      note: 'One modeled contact per household. Priority customers are existing homeowners who bought an air conditioner.',
      roomNote: 'Rooms include sleeping and other living rooms, excluding kitchens and bathrooms. Other rooms and the split above two sleeping rooms are assumed.',
      cohorts: [
        { id: 'priority', label: 'Priority customers', conditions: [{ field: 'relationship', equals: 'Existing customer' }, { field: 'homeowner', equals: true }, { field: 'productGroup', equals: 'Air conditioner' }] },
        { id: 'existing', label: 'Existing customers', conditions: [{ field: 'relationship', equals: 'Existing customer' }] },
        { id: 'owners', label: 'Homeowners', conditions: [{ field: 'homeowner', equals: true }] },
      ] },
  }
}
