/**
 * Rewrites the shares an AI write-up quotes into the words the rest of the app uses, so a founder
 * reads "about 32 to 44 in 100" instead of "between 32.4% and 43.8%". The prompt already asks for
 * plain words; this makes it hold when the model ignores that. Only shares are touched: a
 * percentage with a decimal, a range of two percentages, or a whole one followed by "of"
 * ("34% of simulated customers"). Price changes such as "25% less" are left alone.
 * Run the unmatched-number check on the original text first: rounded numbers would not match.
 */
import { ACTION_NAME } from '../src/engine/actions'
import type { Verdict } from '../src/engine/types'

/** Longest first, so "WAIT BEFORE PIVOT" is replaced before any shorter id could match inside it. */
const IDS = (Object.keys(ACTION_NAME) as Verdict[]).sort((a, b) => b.length - a.length)
const ID_RE = new RegExp(String.raw`(["“”']?)\b(${IDS.map((id) => id.replace(/ /g, String.raw`\s+`)).join('|')})\b(["“”']?)`, 'g')

/**
 * Swaps the internal action ids (PROTOTYPE, WAIT BEFORE PIVOT, ...) for the short names the app
 * shows, in quotes. Only the uppercase ids match, so "hold the price" or "trim scope" stay as written.
 */
export function actionNames(text: string): string {
  return text.replace(ID_RE, (_m, _open: string, id: string) => `“${ACTION_NAME[id.replace(/\s+/g, ' ') as Verdict]}”`)
}

const NUM = String.raw`(\d+(?:\.\d+)?)`
const near = (v: string) => String(Math.round(Number(v)))

export function plainShares(text: string): string {
  return (
    text
      // Ranges: "between 32.4% and 43.8%", "32.4% to 43.8%", "32.4%–43.8%", with an optional "of" after.
      .replace(new RegExp(String.raw`(?:between\s+)?${NUM}\s?%\s*(?:and|to|–|—|-)\s*${NUM}\s?%(\s+of\b)?`, 'gi'), (_m, a: string, b: string, of?: string) =>
        near(a) === near(b) ? `about ${near(a)} in 100${of ? '' : ''}` : `about ${near(a)} to ${near(b)} in 100`,
      )
      // A whole share of something: "34% of simulated customers" -> "about 34 in 100 simulated customers".
      .replace(new RegExp(String.raw`(?<![\d.])${NUM}\s?%\s+of\s+`, 'gi'), (_m, a: string) => `about ${near(a)} in 100 `)
      // Any other share with a decimal: "at 13.0%" -> "at about 13 in 100".
      .replace(new RegExp(String.raw`(?<![\d.])(\d+\.\d+)\s?%`, 'g'), (_m, a: string) => `about ${near(a)} in 100`)
      // Points with a decimal: "+11.6 pts" -> "about 12 points".
      .replace(new RegExp(String.raw`[+−-]?(\d+\.\d+)\s?(?:pts|percentage points)\b`, 'g'), (_m, a: string) => `about ${near(a)} points`)
      // Statistics words the prompt forbids but the model sometimes keeps.
      .replace(/\b(t)he median simulated active share\b/gi, (_m, t: string) => `${t}he share of simulated customers still using it`)
      .replace(/\bmedian\s+(?=simulated|active|day-30|share)/gi, '')
      // "46% median", "46 in 100 median": the word after the number adds nothing for a founder.
      .replace(/(%|\bin 100)\s+median\b/gi, '$1')
      .replace(/\s*\(AUC\s+\d(?:\.\d+)?\)/g, '')
      // "about about" when the model already wrote "about".
      .replace(/\b(about|around|roughly)\s+about\s+/gi, 'about ')
  )
}
