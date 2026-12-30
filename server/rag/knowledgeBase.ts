import fs from 'node:fs'
import path from 'node:path'
import { PROJECT_ROOT } from '../config.js'

export interface RagChunk {
  id: string
  docId: string
  docTitle: string
  heading: string
  breadcrumb: string
  tags: string[]
  text: string
  charCount: number
  tokens: string[]
  tf: Map<string, number>
}

export interface RagDocumentSummary {
  docId: string
  filename: string
  title: string
  chunkCount: number
  charCount: number
  tags: string[]
}

export interface RagSearchResult {
  id: string
  docId: string
  docTitle: string
  heading: string
  breadcrumb: string
  tags: string[]
  score: number
  snippet: string
  text: string
}

const STOPWORDS = new Set([
  'the', 'and', 'for', 'that', 'with', 'this', 'from', 'are', 'was', 'were',
  'have', 'has', 'had', 'not', 'but', 'you', 'your', 'can', 'will', 'all',
  'any', 'one', 'two', 'use', 'used', 'using', 'into', 'when', 'what', 'which',
  'how', 'who', 'why', 'each', 'more', 'only', 'also', 'than', 'then', 'them',
  'they', 'their', 'there', 'these', 'those', 'does', 'did', 'been', 'being',
  'its', 'may', 'must', 'per', 'non', 'set', 'run', 'runs',
])

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9_\-]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w))
}

function inferTags(docId: string, heading: string, text: string): string[] {
  const hay = `${docId} ${heading} ${text.slice(0, 400)}`.toLowerCase()
  const tags = new Set<string>()
  if (/intake|phase 1|checklist|confirmation gate|hard gate|adaptive|question/.test(hay)) tags.add('intake')
  if (/surface|clickable|segment|domaincontext|household|teardown/.test(hay)) tags.add('surface')
  if (/model a|7-state|log-odds|mulberry32|marketoffsets|wom_weights|driver|verdict_rules/.test(hay)) tags.add('rules-engine')
  if (/model b|journey|dag|repeatability|profileSize|50,000|vectorized/.test(hay)) tags.add('adaptive-study')
  if (/model c|158|reference-model|idea check|auc|brier|promising|toss-up/.test(hay)) tags.add('idea-check')
  if (/persona|archetype|hair_on_fire|thread|interactions_|validate_personas/.test(hay)) tags.add('personas')
  if (/wave|orchestrat|quinn|milo|edie|ada|vera|sage|clem|nico|tess|maya|tin/.test(hay)) tags.add('swarm-waves')
  if (/qa|sim-0|app-0|reconcil|verdict|audit|citation|verify_citations/.test(hay)) tags.add('qa-audit')
  if (/pilot|expand|revise|stop|action plan|14-day|real-world/.test(hay)) tags.add('pilot-plan')
  if (/limit|bias|chance|42.?49|ephemeral|sandbox|security|secret/.test(hay)) tags.add('limits-safety')
  if (/chart|pdf|reportlab|dejavusans|canvas|fan\.png/.test(hay)) tags.add('charts-pdf')
  if (tags.size === 0) tags.add('general')
  return Array.from(tags)
}

function splitMarkdownIntoChunks(docId: string, docTitle: string, raw: string): RagChunk[] {
  const lines = raw.replace(/\r\n/g, '\n').split('\n')
  const sections: Array<{ heading: string; breadcrumb: string; body: string }> = []
  const stack: Array<{ level: number; text: string }> = []
  let currentHeading = docTitle
  let buf: string[] = []

  const flush = () => {
    const body = buf.join('\n').trim()
    if (body.length >= 60) {
      const breadcrumb = stack.map((s) => s.text).join(' > ') || docTitle
      sections.push({ heading: currentHeading, breadcrumb, body })
    }
    buf = []
  }

  for (const line of lines) {
    const m = /^(#{1,4})\s+(.+)$/.exec(line)
    if (m) {
      flush()
      const level = m[1].length
      const title = m[2].replace(/`/g, '').trim()
      while (stack.length > 0 && stack[stack.length - 1].level >= level) {
        stack.pop()
      }
      stack.push({ level, text: title })
      currentHeading = title
      buf.push(line)
    } else {
      buf.push(line)
    }
  }
  flush()

  // Sub-chunk very long sections at paragraph boundaries (~1300 chars max, 180 char overlap)
  const chunks: RagChunk[] = []
  let counter = 0
  const MAX_CHARS = 1350

  for (const sec of sections) {
    if (sec.body.length <= MAX_CHARS) {
      counter++
      const tokens = tokenize(`${sec.breadcrumb} ${sec.body}`)
      const tf = new Map<string, number>()
      for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1)
      chunks.push({
        id: `${docId}#c${String(counter).padStart(3, '0')}`,
        docId,
        docTitle,
        heading: sec.heading,
        breadcrumb: sec.breadcrumb,
        tags: inferTags(docId, sec.heading, sec.body),
        text: sec.body,
        charCount: sec.body.length,
        tokens,
        tf,
      })
    } else {
      const paragraphs = sec.body.split(/\n{2,}/)
      let acc = ''
      for (const p of paragraphs) {
        if (acc.length + p.length + 2 > MAX_CHARS && acc.length > 200) {
          counter++
          const tokens = tokenize(`${sec.breadcrumb} ${acc}`)
          const tf = new Map<string, number>()
          for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1)
          chunks.push({
            id: `${docId}#c${String(counter).padStart(3, '0')}`,
            docId,
            docTitle,
            heading: sec.heading,
            breadcrumb: sec.breadcrumb,
            tags: inferTags(docId, sec.heading, acc),
            text: acc.trim(),
            charCount: acc.trim().length,
            tokens,
            tf,
          })
          // Carry small overlap
          acc = acc.slice(-180) + '\n\n' + p
        } else {
          acc = acc ? `${acc}\n\n${p}` : p
        }
      }
      if (acc.trim().length >= 60) {
        counter++
        const tokens = tokenize(`${sec.breadcrumb} ${acc}`)
        const tf = new Map<string, number>()
        for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1)
        chunks.push({
          id: `${docId}#c${String(counter).padStart(3, '0')}`,
          docId,
          docTitle,
          heading: sec.heading,
          breadcrumb: sec.breadcrumb,
          tags: inferTags(docId, sec.heading, acc),
          text: acc.trim(),
          charCount: acc.trim().length,
          tokens,
          tf,
        })
      }
    }
  }

  return chunks
}

class CrucibleRagIndex {
  private chunks: RagChunk[] = []
  private docs: RagDocumentSummary[] = []
  private df = new Map<string, number>()
  private avgLen = 1
  private initialized = false

  ensureLoaded(): void {
    if (this.initialized) return
    const corpusDir = path.join(PROJECT_ROOT, 'server', 'rag', 'corpus')
    if (!fs.existsSync(corpusDir)) {
      this.initialized = true
      return
    }

    const files = fs
      .readdirSync(corpusDir)
      .filter((f) => f.endsWith('.md'))
      .sort()

    for (const file of files) {
      const fullPath = path.join(corpusDir, file)
      const raw = fs.readFileSync(fullPath, 'utf-8')
      const docId = file.replace(/\.md$/, '')
      const h1 = /^#\s+(.+)$/m.exec(raw)
      const docTitle = h1 ? h1[1].replace(/<[^>]+>/g, '').trim() : docId
      const docChunks = splitMarkdownIntoChunks(docId, docTitle, raw)
      this.chunks.push(...docChunks)

      const tagSet = new Set<string>()
      for (const c of docChunks) c.tags.forEach((t) => tagSet.add(t))
      this.docs.push({
        docId,
        filename: file,
        title: docTitle,
        chunkCount: docChunks.length,
        charCount: raw.length,
        tags: Array.from(tagSet),
      })
    }

    // Also index a structured summary of the curated reference-model.json
    const refPath = path.join(PROJECT_ROOT, 'server', 'engine', 'reference-model.json')
    if (fs.existsSync(refPath)) {
      const refRaw = fs.readFileSync(refPath, 'utf-8')
      const ref = JSON.parse(refRaw)
      const summaryMd =
        `# CrucibleFish ${ref.cases}-Case Historical Reference Model (Model C)\n\n` +
        `Cases: ${ref.cases}, Positives: ${ref.positives}, Held-out AUC: ${ref.heldOutAuc} (90% CI ${ref.heldOutAuc90.join('–')}), ` +
        `Held-out Brier: ${ref.heldOutBrier} vs Base-rate Brier: ${ref.baseRateBrier}.\n` +
        `Features (${ref.features.length}): ${ref.features.join(', ')}.\n` +
        `Verdict probability cuts: Weak < ${ref.cuts[0]}, Toss-up ${ref.cuts[0]}–${ref.cuts[1]}, Promising >= ${ref.cuts[1]}.\n` +
        `Historical bands: Weak (${ref.bands[0].good}/${ref.bands[0].cases} scaled), ` +
        `Toss-up (${ref.bands[1].good}/${ref.bands[1].cases} scaled), ` +
        `Promising (${ref.bands[2].good}/${ref.bands[2].cases} scaled).`
      const refChunks = splitMarkdownIntoChunks('08_reference_model', `${ref.cases}-Case Historical Reference Model`, summaryMd)
      this.chunks.push(...refChunks)
      this.docs.push({
        docId: '08_reference_model',
        filename: 'reference-model.json',
        title: `${ref.cases}-Case Historical Reference Model (Model C)`,
        chunkCount: refChunks.length,
        charCount: summaryMd.length,
        tags: ['idea-check', 'limits-safety'],
      })
    }

    // Build BM25 document frequencies
    let totalLen = 0
    for (const c of this.chunks) {
      totalLen += c.tokens.length
      for (const term of c.tf.keys()) {
        this.df.set(term, (this.df.get(term) ?? 0) + 1)
      }
    }
    this.avgLen = this.chunks.length > 0 ? totalLen / this.chunks.length : 1
    this.initialized = true
  }

  query(
    q: string,
    opts?: { topK?: number; tagBoost?: string[]; docFilter?: string },
  ): RagSearchResult[] {
    this.ensureLoaded()
    const topK = opts?.topK ?? 6
    const qTokens = tokenize(q)
    const N = this.chunks.length
    if (N === 0) return []

    const k1 = 1.5
    const b = 0.75
    const boostTags = new Set(opts?.tagBoost ?? [])

    const scored: Array<{ chunk: RagChunk; score: number }> = []
    for (const chunk of this.chunks) {
      if (opts?.docFilter && chunk.docId !== opts.docFilter) continue
      let score = 0
      const dl = Math.max(1, chunk.tokens.length)

      for (const qt of qTokens) {
        const tf = chunk.tf.get(qt) ?? 0
        if (tf === 0) continue
        const df = this.df.get(qt) ?? 0
        const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5))
        score += idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + b * (dl / this.avgLen))))
      }

      // Heading / breadcrumb lexical bonus
      const headLower = `${chunk.heading} ${chunk.breadcrumb}`.toLowerCase()
      for (const qt of qTokens) {
        if (headLower.includes(qt)) score += 0.65
      }

      // Tag boost when retrieving for a specific phase or specialist
      if (boostTags.size > 0) {
        let overlap = 0
        for (const t of chunk.tags) {
          if (boostTags.has(t)) overlap++
        }
        if (overlap > 0) {
          score = score > 0 ? score * (1 + 0.28 * overlap) : 0.45 * overlap
        }
      }

      if (score > 0) {
        scored.push({ chunk, score })
      }
    }

    scored.sort((a, b) => b.score - a.score)
    return scored.slice(0, topK).map(({ chunk, score }) => ({
      id: chunk.id,
      docId: chunk.docId,
      docTitle: chunk.docTitle,
      heading: chunk.heading,
      breadcrumb: chunk.breadcrumb,
      tags: chunk.tags,
      score: Number(score.toFixed(3)),
      snippet: chunk.text.slice(0, 260).replace(/\s+/g, ' ').trim() + (chunk.text.length > 260 ? '...' : ''),
      text: chunk.text,
    }))
  }

  formatForPrompt(results: RagSearchResult[]): string {
    if (results.length === 0) return ''
    return results
      .map(
        (r) =>
          `[RAG:${r.id} | ${r.docTitle} > ${r.heading}]\n${r.text}`,
      )
      .join('\n\n---\n\n')
  }

  getStats() {
    this.ensureLoaded()
    const tagCounts: Record<string, number> = {}
    for (const c of this.chunks) {
      for (const t of c.tags) tagCounts[t] = (tagCounts[t] ?? 0) + 1
    }
    return {
      documentCount: this.docs.length,
      chunkCount: this.chunks.length,
      totalChars: this.chunks.reduce((s, c) => s + c.charCount, 0),
      documents: this.docs,
      tagCounts,
    }
  }
}

export const crucibleRag = new CrucibleRagIndex()
