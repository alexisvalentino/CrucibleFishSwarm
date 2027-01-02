import { useEffect, useRef, useState } from 'react'
import { bandWidth } from '@/engine/simulate'
import { ChevronRight, Download, FileJson, Globe, Loader2, Play, SendHorizontal, ShieldCheck, Upload, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Segmented } from '@/components/segmented'
import { GroundingError, STATUS_HELP, customerCsvTemplate, reduceCustomerFile } from '@/engine/privacy'
import { ActionHelp } from '@/components/action-help'
import { assumptionsFor, PROVENANCE_LABEL, riskRegister, testFirst, type Provenance, type Risk } from '@/engine/assumptions'
import { SOURCE_TAG } from '@/components/evidence-tag'
import { DEFAULT_MARKET, currencyOf, money, pricingOf } from '@/engine/market'
import { detailCount, keyAnswered, KeyQuestions, MarketDetail, MarketFields, RegulatedKinds } from '@/components/market-fields'
import { DEFAULT_MONTHS_KEPT, breakEvenRule, modelPassRule, plan, testSize, validPassRule } from '@/engine/advice'
import { ActionChangesBody, GoChanges, OutlookLine, PlanBody } from '@/components/plan-card'
import { actionName } from '@/engine/actions'
import { AiAudit } from '@/components/ai-audit'
import { CopyPlanButton } from '@/components/copy-plan-button'
import { EvidencePanel } from '@/components/evidence-panel'
import type { Brief, RunMode } from '@/engine/types'
import { AI_MAX_PROFILES, GUIDE_QUESTION_CHARS, judgeKey, type Workbench } from '@/hooks/use-workbench'
import { getApiToken, setApiToken } from '@/lib/api'
import { cn, pct } from '@/lib/utils'
import { CustomersTab, StateTag, weakestSegment } from '@/components/customers-tab'
import { WhatIf } from '@/components/what-if'
import { Badge, ReferenceCard } from '@/components/reference-card'
import { ideaCheckFor } from '@/lib/idea-check'
import { LogResult } from '@/components/log-result'
export { StateTag }

/** The bar that holds the section switch under the Plan and Explore tabs, so both sit in the same place and look the same. */
const SECTION_BAR = 'shrink-0 border-b border-tv-border bg-white px-3 py-2'

/** The right panel has three tabs: write the idea, read the plan, and explore the detail behind it. */
export type ExploreView = 'watch' | 'assumptions' | 'ask'

export function SidePanel({
  wb,
  tab,
  onTab,
  guideView,
  onGuideView,
  exploreView,
  onExploreView,
  onOpenRecord,
}: {
  wb: Workbench
  tab: string
  onTab: (t: string) => void
  guideView: GuideView
  onGuideView: (v: GuideView) => void
  exploreView: ExploreView
  onExploreView: (v: ExploreView) => void
  /** Open the track record, where every logged real test is listed. */
  onOpenRecord: () => void
}) {
  // A question asked from anywhere opens Ask, which lives under Explore.
  const setGuide = (v: GuideView) => {
    if (v === 'ask') {
      onExploreView('ask')
      onTab('explore')
    } else onGuideView(v)
  }
  const planView: GuideView = guideView === 'ask' ? 'plan' : guideView
  return (
    <Tabs value={tab} onValueChange={onTab} className="flex h-full min-h-0 flex-col gap-0">
      <TabsList className="h-10 w-full shrink-0 justify-start gap-5 rounded-none border-b border-tv-border bg-white px-3 py-0">
        {[
          ['idea', 'Idea'],
          ['plan', 'Plan'],
          ['explore', 'Explore'],
        ].map(([v, l]) => (
          <TabsTrigger
            key={v}
            value={v}
            className="h-full flex-none rounded-none border-0 border-b-2 border-transparent px-0 text-[13px] font-medium text-tv-ink-3 shadow-none data-[state=active]:border-tv-blue data-[state=active]:text-tv-ink data-[state=active]:shadow-none"
          >
            {l}
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsContent value="idea" forceMount className="data-[state=inactive]:hidden min-h-0 flex-1 overflow-y-auto">
        <IdeaTab wb={wb} />
      </TabsContent>
      <TabsContent value="plan" forceMount className="data-[state=inactive]:hidden flex min-h-0 flex-1 flex-col">
        <Guide wb={wb} part="plan" view={planView} onView={setGuide} onOpenRecord={onOpenRecord} onOpenCustomer={(id) => { wb.focusProfile(id); onExploreView('watch'); onTab('explore') }} />
      </TabsContent>
      <TabsContent value="explore" forceMount className="data-[state=inactive]:hidden flex min-h-0 flex-1 flex-col">
        <div className={SECTION_BAR}>
          <Segmented<ExploreView>
            label="Explore section"
            value={exploreView}
            onChange={onExploreView}
            className="w-full"
            options={[
              { value: 'watch', label: 'Customers', title: 'Each simulated customer, their moves and contacts' },
              { value: 'assumptions', label: 'Assumptions', title: 'Every number the simulation uses and where it comes from' },
              { value: 'ask', label: wb.s.guideThread.length ? `Ask · ${wb.s.guideThread.length}` : 'Ask', title: 'Questions about this run, answered from its data' },
            ]}
          />
        </div>
        <div hidden={exploreView !== 'watch'} className="flex min-h-0 flex-1 flex-col">
          <CustomersTab wb={wb} onOpenGuide={() => onExploreView('ask')} />
        </div>
        <div hidden={exploreView !== 'assumptions'} className="flex min-h-0 flex-1 flex-col">
          <Assumptions wb={wb} />
        </div>
        <div hidden={exploreView !== 'ask'} className="flex min-h-0 flex-1 flex-col">
          <Guide wb={wb} part="ask" view="ask" onView={setGuide} onOpenRecord={onOpenRecord} onOpenCustomer={(id) => { wb.focusProfile(id); onExploreView('watch') }} />
        </div>
      </TabsContent>
    </Tabs>
  )
}
/* ---------------------------------------------------------------- Idea & Data */

function Field({
  id,
  label,
  value,
  onChange,
  placeholder,
  multiline,
  rows = 2,
  hint,
  required,
  maxLength,
  showErrors,
}: {
  id: keyof Brief
  label: string
  value: string
  onChange: (v: string) => void
  placeholder?: string
  multiline?: boolean
  /** Lines a multiline field starts with. It grows with its text. */
  rows?: number
  hint?: string
  required?: boolean
  /** Matches the server's limit, so the browser never sends text the server would reject. */
  maxLength?: number
  /** Set after a Run press with missing fields, so every empty required field shows its message. */
  showErrors?: boolean
}) {
  // Only flag a required field after the founder has left it, so a fresh form isn't all red.
  const [touched, setTouched] = useState(false)
  const invalid = !!required && (touched || !!showErrors) && !value.trim()
  const cls = cn('border-tv-border bg-white text-[13px] shadow-none focus-visible:ring-0 focus-visible:border-tv-blue', invalid && 'border-tv-down')
  const common = {
    id,
    value,
    maxLength,
    placeholder,
    required,
    'aria-required': required || undefined,
    'aria-invalid': invalid || undefined,
    'aria-describedby': invalid ? `${id}-error` : undefined,
    onBlur: () => setTouched(true),
  }
  return (
    <div className="grid gap-1">
      <Label htmlFor={id} className="text-[11px] font-medium text-tv-ink-2">
        {label}
        {required ? <span className="ml-0.5 text-tv-down" aria-hidden="true">*</span> : <span className="ml-1 font-normal text-tv-ink-3">optional</span>}
      </Label>
      {multiline ? (
        <Textarea {...common} onChange={(e) => onChange(e.target.value)} rows={rows} className={cn(cls, 'min-h-0 resize-none py-1.5')} />
      ) : (
        <Input {...common} onChange={(e) => onChange(e.target.value)} className={cn(cls, 'h-8')} />
      )}
      {invalid && (
        <p id={`${id}-error`} className="text-[11px] text-tv-down">
          {label} is required.
        </p>
      )}
      {hint && <p className="text-[11px] text-tv-ink-3">{hint}</p>}
    </div>
  )
}

/** One numbered step of the brief. Optional steps say so in the title row. */
/**
 * An optional step that starts closed, so the required steps and the Run button sit close together.
 * Its header says what's set inside, and it opens on its own once it holds something.
 */
function FoldStep({ n, title, hint, status, hasContent, children }: { n: number; title: string; hint: string; status: string; hasContent: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(hasContent)
  useEffect(() => {
    if (hasContent) setOpen(true)
  }, [hasContent])
  return (
    <details id={`step-${n}`} className="group scroll-mt-12" open={open} onToggle={(e) => setOpen(e.currentTarget.open)} aria-label={title}>
      <summary className="flex cursor-pointer list-none items-start gap-2 [&::-webkit-details-marker]:hidden">
        <span className="num mt-px grid size-5 shrink-0 place-items-center rounded-full bg-tv-blue-tint text-[11px] font-semibold text-tv-blue">{n}</span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1 text-[13px] font-semibold text-tv-ink">
            {title}
            <span className="ml-0.5 text-[11px] font-normal text-tv-ink-3">optional</span>
            <ChevronRight className="ml-auto size-3.5 shrink-0 text-tv-ink-3 transition-transform group-open:rotate-90" />
          </span>
          <span className="block text-[11px] leading-snug text-tv-ink-3">{open ? hint : status}</span>
        </span>
      </summary>
      <div className="mt-2.5 grid gap-2.5 pl-7 [&>*]:min-w-0">{children}</div>
    </details>
  )
}

function Step({ n, title, hint, optional, fold, children }: { n: number; title: string; hint?: string; optional?: boolean; fold?: { folded: boolean; onToggle: () => void; summary: string }; children: React.ReactNode }) {
  return (
    <section id={`step-${n}`} className="grid scroll-mt-12 gap-2.5" aria-label={title}>
      <div className="flex items-start gap-2">
        <span className="num mt-px grid size-5 shrink-0 place-items-center rounded-full bg-tv-blue-tint text-[11px] font-semibold text-tv-blue">{n}</span>
        <div className="min-w-0">
          <h3 className="text-[13px] font-semibold text-tv-ink">
            {title}
            {optional && <span className="ml-1.5 text-[11px] font-normal text-tv-ink-3">optional</span>}
          </h3>
          {hint && <p className="text-[11px] leading-snug text-tv-ink-3">{hint}</p>}
          {fold?.folded && <p className="truncate text-[11px] leading-snug text-tv-ink-3" data-testid="step-summary">{fold.summary}</p>}
        </div>
        {fold && (
          <button type="button" onClick={fold.onToggle} aria-expanded={!fold.folded} aria-controls={`step-${n}-body`} className="ml-auto min-h-7 shrink-0 rounded px-2 text-[11px] font-medium text-tv-blue hover:bg-tv-blue-tint">
            {fold.folded ? 'Edit' : 'Fold'}
          </button>
        )}
      </div>
      <div id={`step-${n}-body`} hidden={fold?.folded} className="grid gap-2.5 pl-7 [&>*]:min-w-0">{children}</div>
    </section>
  )
}

/**
 * Idea & Data, filled in top to bottom: describe the idea, set the market inputs, optionally check
 * the market and set the pass mark, then press the one Run button at the bottom. Nothing here runs
 * the simulation on its own; the button says when the shown result is out of date.
 */
function IdeaTab({ wb }: { wb: Workbench }) {
  const { s, set } = wb
  const b = s.brief
  const upd = (k: keyof Brief) => (v: string) => set('brief', { ...b, [k]: v })
  const missing = (
    [
      ['ideaName', 'idea name'],
      ['targetUsers', 'first users'],
      ['coreOffer', 'core offer'],
      ['currentWorkaround', 'current workaround'],
    ] as const
  ).filter(([k]) => !b[k].trim())
  const ready = missing.length === 0
  const groundingMissing = s.mode === 'customer_data' && !s.grounding
  const aiReady = !!s.apiStatus?.ai
  const aiCap = s.apiStatus?.aiCallCap ?? 100
  // More market detail starts open when the brief already has some. Run settings start closed.
  const [detailOpen, setDetailOpen] = useState(() => detailCount(b.market ?? DEFAULT_MARKET) > 0)
  const [advOpen, setAdvOpen] = useState(false)
  const [ideaFolded, setIdeaFolded] = useState(false)

  // Missing fields don't disable Run: pressing it shows which fields to fill.
  const blocked = groundingMissing || s.running || !!s.busy
  const [showMissing, setShowMissing] = useState(false)
  // One button, one press: it fetches the AI review when needed and then runs.
  const label = s.running ? `Running ${Math.round(s.progress * 100)}%` : s.busy === 'ai' ? 'Getting AI review…' : 'Run'
  // The page opens on the free local baseline while AI-Assisted is selected.
  const baselineOnly = !!s.result && s.mode === 'ai' && s.result.config.mode !== 'ai'

  return (
    <form
      className="flex min-h-full flex-col"
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        if (!ready) {
          // Show every missing field and move focus to the first, instead of failing silently.
          const form = e.currentTarget
          setShowMissing(true)
          form.querySelector<HTMLElement>(`#${missing[0][0]}`)?.focus()
          return
        }
        if (!blocked) wb.runAll()
      }}
    >
      <StepNav />
      <div className="grid flex-1 gap-5 p-3 [&>*]:min-w-0">
        <Step
          n={1}
          title="Describe the idea"
          hint={ideaFolded ? undefined : 'Used in the plan, the AI review and the market search. The wording does not change the baseline numbers.'}
          fold={ready ? { folded: ideaFolded, onToggle: () => setIdeaFolded((f) => !f), summary: `${b.ideaName.trim()} · ${b.targetUsers.trim()}` } : undefined}
        >
          <Autofill wb={wb} />
          <Field id="ideaName" label="Idea name" value={b.ideaName} onChange={upd('ideaName')} placeholder="e.g. FixFinder" required showErrors={showMissing} maxLength={120} />
          <Field id="targetUsers" label="First users" value={b.targetUsers} onChange={upd('targetUsers')} placeholder="Who you will reach first" multiline rows={1} required showErrors={showMissing} maxLength={400} />
          <Field id="coreOffer" label="Core offer" value={b.coreOffer} onChange={upd('coreOffer')} placeholder="What it does for them" multiline required showErrors={showMissing} maxLength={800} />
          <Field id="currentWorkaround" label="Current workaround" value={b.currentWorkaround} onChange={upd('currentWorkaround')} placeholder="How they solve it today" multiline rows={1} required showErrors={showMissing} maxLength={400} />
          <Field id="region" label="Launch region" value={b.region ?? ''} onChange={upd('region')} placeholder="Global" maxLength={120} />
          {/* Like the text above, this doesn't change the numbers: the AI audit and report use it. */}
          <RegulatedKinds m={b.market ?? DEFAULT_MARKET} onChange={(market) => set('brief', { ...b, market })} />
        </Step>

        <Step n={2} title="Set the market inputs" hint="Who pays, the price and how often the problem comes up change the simulation. The text in step 1 does not.">
          <MarketFields wb={wb} market={b.market ?? DEFAULT_MARKET} onChange={(market) => set('brief', { ...b, market })} />
          <details className="group rounded-md border border-tv-border bg-white" open={detailOpen} onToggle={(e) => setDetailOpen(e.currentTarget.open)}>
            <summary className="flex cursor-pointer items-center gap-1 px-2.5 py-2 text-[12px] font-semibold text-tv-ink">
              <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" /> More market detail
              <span className="ml-auto text-[11px] font-normal text-tv-ink-3">{detailCount(b.market ?? DEFAULT_MARKET) > 0 ? `${detailCount(b.market ?? DEFAULT_MARKET)} market answers` : 'optional'}</span>
            </summary>
            <div className="border-t border-tv-border p-2.5">
              <MarketDetail market={b.market ?? DEFAULT_MARKET} onChange={(market) => set('brief', { ...b, market })} />
            </div>
          </details>
        </Step>

        <Step n={3} title="Answer the questions that matter most" hint="These decide the idea check. Skip any you can't answer yet: the middle answer is used.">
          <LiveCheck wb={wb} />
          <KeyQuestions market={b.market ?? DEFAULT_MARKET} onChange={(market) => set('brief', { ...b, market })} />
        </Step>

        <FoldStep
          n={4}
          title="Check the market"
          hint="Replace guesses with real prices and complaints, from the web or from your own customer calls."
          status={s.evidence?.facts.length ? `${s.evidence.facts.length} facts found, ${s.evidence.facts.filter((f) => f.status === 'accepted').length} used` : 'Find real prices and complaints, from the web or your customer calls.'}
          hasContent={!!s.evidence?.facts.length || s.busy === 'evidence'}
        >
          <EvidencePanel wb={wb} />
        </FoldStep>

        <Step n={5} title="Run it" hint="Choose how to run, then press Run. Baseline needs no AI and no key.">
          <div className="grid gap-1" data-testid="run-mode-line">
            <Segmented<RunMode>
              label="Run mode"
              value={s.mode}
              onChange={(v) => set('mode', v)}
              className="w-full"
              options={[
                { value: 'rule', label: 'Baseline', title: 'Fixed rules only. Same inputs always give the same result. No AI calls.' },
                {
                  value: 'ai',
                  label: 'AI-Assisted',
                  disabled: !aiReady,
                  title: aiReady
                    ? `A model reviews the assumptions for each segment (4 calls, cap ${aiCap}). Its changes are shown beside the result as a what-if; the action and pass marks stay rules-only.`
                    : s.apiStatus?.offline
                      ? 'API not reachable. Run `npm run dev` or deploy to Vercel.'
                      : 'Set OPENAI_API_KEY on the server to enable.',
                },
                { value: 'customer_data', label: 'Customer Data', title: 'Start from your own customers, reduced to grouped counts in this browser. Upload a CSV or JSON file below.' },
              ]}
            />
            <p className="text-[11px] text-tv-ink-3">
              {s.mode === 'ai'
                ? wb.aiReviewNeeded
                  ? `Run asks the AI to review each segment first (4 model calls, ${AI_MAX_PROFILES} profiles at most), then shows what it would change beside the rules-only result. Your idea’s text goes to OpenAI, with emails and phone numbers removed.`
                  : `Uses the AI review you already have (${s.aiReview?.calls ?? 0} calls). Change the idea text or used facts to get a new one.`
                : s.mode === 'customer_data'
                  ? 'Starts from your customer data. Runs in this browser, no AI calls.'
                  : 'Fixed rules, runs in this browser, no AI calls.'}
            </p>
            {!aiReady && <p className="text-[11px] text-tv-ink-3" data-testid="ai-off-note">{s.apiStatus?.offline ? 'AI-Assisted is unavailable: the API is not reachable. Run npm run dev, or deploy to Vercel.' : 'AI-Assisted is off: set OPENAI_API_KEY on the server to turn it on.'}</p>}
          </div>
          {s.mode === 'ai' && s.aiReview && (
            <details className="rounded-md border border-tv-border bg-white p-2 text-[11px] text-tv-ink-2">
              <summary className="cursor-pointer font-medium text-tv-ink">AI segment rationale</summary>
              <ul className="mt-1.5 grid gap-1">
                {Object.entries(s.aiReview.rationale).map(([seg, why]) => (
                  <li key={seg}>
                    <span className="font-semibold text-tv-ink">{seg}:</span> {why}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {/* Customer Data can't run without a file, so the upload sits in view. */}
          {s.mode === 'customer_data' && <Grounding wb={wb} />}
          <details className="group rounded-md border border-tv-border bg-white" open={advOpen} onToggle={(e) => setAdvOpen(e.currentTarget.open)}>
            <summary className="flex cursor-pointer items-center gap-1 px-2.5 py-2 text-[12px] font-semibold text-tv-ink">
              <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" /> Run settings
              <span className="ml-auto text-[11px] font-normal text-tv-ink-3">{`${s.seeds} repeats · ${s.profiles} customers`}</span>
            </summary>
            <div className="grid gap-3 border-t border-tv-border p-2.5">
              <div className="flex items-end gap-2">
                <NumberField label="Repeats" value={s.seeds} min={2} max={12} onChange={(v) => set('seeds', v)} />
                <NumberField label="Customers" value={s.profiles} min={10} max={400} step={10} onChange={(v) => set('profiles', v)} />
              </div>
              {s.mode === 'ai' && s.profiles > AI_MAX_PROFILES && (
                <p className="text-[11px] text-[#8A5300]">AI-Assisted runs use at most {AI_MAX_PROFILES} profiles. Baseline and Customer Data runs use all {s.profiles}.</p>
              )}
              <p className="text-[11px] text-tv-ink-3">Repeats: how many times the simulation runs with fresh random draws; more make the ranges steadier. Customers: simulated customers in each run.</p>
              {s.mode !== 'customer_data' && <Grounding wb={wb} />}
              {s.apiStatus?.tokenRequired && <ApiTokenField onSaved={() => void wb.refreshStatus()} />}
            </div>
          </details>
        </Step>
      </div>

      {/* The one Run button, always in view at the bottom of the panel. */}
      <div className="sticky bottom-0 z-10 grid gap-1.5 border-t border-tv-border bg-white/95 p-3 backdrop-blur">
        <p role="status" className={cn('text-[11px]', !ready || groundingMissing ? 'text-tv-down' : wb.inputsChanged ? 'font-medium text-[#8A5300]' : 'text-tv-ink-3')}>
          {!ready
            ? `Fill in the ${missing.map(([, l]) => l).join(', ')} to run.`
            : groundingMissing
              ? 'Customer Data mode needs a CSV or JSON file: choose one above.'
              : s.running || s.busy === 'ai'
                ? 'Working… the charts update when the run finishes.'
                : !s.result
                  ? 'Ready. Runs once with everything above.'
                  : baselineOnly
                    ? wb.marketChanged
                      ? 'You changed inputs. The charts show the previous baseline until you run again; Run adds the AI what-if (4 model calls).'
                      : 'The charts show the rules-only baseline. Run adds the AI what-if (4 model calls).'
                  : s.result.quick && !wb.inputsChanged
                    ? 'Quick slider preview: the checks and the plan update when you press Run.'
                  : wb.inputsChanged
                    ? 'You changed inputs. The charts show the previous run until you run again.'
                    : 'The charts match these inputs.'}
        </p>
        <Button type="submit" disabled={blocked} className="h-9 w-full bg-tv-blue text-[13px] font-semibold hover:bg-tv-blue-hover">
          {s.running || s.busy === 'ai' ? <Loader2 className="animate-spin" /> : <Play className="fill-current" />}
          {label}
        </Button>
        {/* role="alert" so screen readers announce failures, not just sighted users. */}
        {s.apiError && (
          <p role="alert" className="text-[11px] text-tv-down">
            {s.apiError}
            {s.mode === 'ai' && /AI|OpenAI|model|limit|reach|offline|long/i.test(s.apiError) && (
              <>
                {' '}
                <button type="button" className="font-medium underline" onClick={() => wb.runBaseline()}>
                  Run the baseline instead
                </button>
              </>
            )}
          </p>
        )}
        {s.error && (
          <p role="alert" className="text-[11px] text-tv-down">
            {s.error}
          </p>
        )}
      </div>
    </form>
  )
}

/** Jump links to the five steps, kept in view while the form scrolls. An optional step opens when you jump to it. */
const STEPS = [[1, 'Idea'], [2, 'Market'], [3, 'Answers'], [4, 'Check'], [5, 'Run']] as const
function StepNav() {
  return (
    <nav aria-label="Steps" data-testid="step-nav" className="@container sticky top-0 z-10 flex justify-between gap-0.5 border-b border-tv-border bg-white/95 px-2 py-1 backdrop-blur @[385px]:justify-start">
      {STEPS.map(([n, label]) => (
        <button
          key={n}
          type="button"
          onClick={() => {
            const el = document.getElementById(`step-${n}`)
            if (el instanceof HTMLDetailsElement) el.open = true
            el?.scrollIntoView({ block: 'start', behavior: 'smooth' })
          }}
          aria-label={`Step ${n}: ${label}`}
          title={label}
          className="flex min-h-7 min-w-7 shrink-0 items-center justify-center gap-1 rounded px-1.5 text-[11px] font-medium text-tv-ink-2 hover:bg-tv-blue-tint hover:text-tv-blue @[385px]:px-2"
        >
          <span className="num grid size-5 place-items-center rounded-full bg-tv-blue-tint text-[11px] font-semibold text-tv-blue">{n}</span>
          <span className="hidden @[385px]:inline">{label}</span>
        </button>
      ))}
    </nav>
  )
}

/**
 * The idea check, live: it reads only the answers on screen, so it moves as the founder answers and
 * needs no run. It says how many of the three key questions are still empty.
 */
function LiveCheck({ wb }: { wb: Workbench }) {
  const { s } = wb
  const { shown: c, judge } = ideaCheckFor(s.brief, s.judge)
  const answered = keyAnswered(s.brief.market ?? DEFAULT_MARKET)
  return (
    <div className="rounded-md border border-tv-border bg-white p-2.5 text-[12px] text-tv-ink-2" data-testid="live-check" aria-live="polite">
      <p className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-tv-ink-3">Idea check now</span>
        {answered === 0 ? (
          <span className="text-tv-ink-3">No verdict yet.</span>
        ) : (
          <>
            <Badge v={c.verdict} />
            <span>
              <span className="num font-semibold text-tv-ink">{c.good}</span> of <span className="num">{c.cases}</span> real launches like this scaled
            </span>
          </>
        )}
      </p>
      <p className="mt-1 text-[11px] text-tv-ink-3">
        {answered === 0
          ? '0 of 3 main questions answered (pain, margins, competition). Answer one and the check appears. With none answered it would only reflect the default answers, not your idea.'
          : answered === 3
            ? 'All 3 main questions answered.'
            : `${answered} of 3 main questions answered (pain, margins, competition): the check gets sharper with each.`}
        {judge ? ' The AI check filled some blanks.' : ''}
      </p>
    </div>
  )
}
/**
 * Shown only when the server sets CRUCIBLE_API_TOKEN. The token lives in sessionStorage,
 * so it is gone when the tab closes, and it is only ever sent as a Bearer header.
 */
function ApiTokenField({ onSaved }: { onSaved: () => void }) {
  const [value, setValue] = useState('')
  const [saved, setSaved] = useState(() => !!getApiToken())
  const save = (t: string) => {
    setApiToken(t.trim())
    setSaved(!!t.trim())
    setValue('')
    onSaved()
  }
  return (
    <div className="grid gap-1 border-t border-tv-border pt-2.5">
      <Label htmlFor="apiToken" className="text-[12px] font-semibold text-tv-ink">
        API access token
      </Label>
      <p className="text-[11px] text-tv-ink-3">
        This server needs a token for AI and web features. It stays in this browser tab only and is cleared when you close it.
      </p>
      <div className="flex gap-1.5">
        <Input
          id="apiToken"
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && value.trim()) {
              e.preventDefault()
              save(value)
            }
          }}
          placeholder={saved ? 'Token saved for this tab' : 'Paste token'}
          className="h-8 text-[12px]"
        />
        <Button type="button" size="sm" variant="outline" disabled={!value.trim()} onClick={() => save(value)}>
          Save
        </Button>
        {saved && (
          <Button type="button" size="sm" variant="ghost" onClick={() => save('')}>
            Clear
          </Button>
        )}
      </div>
    </div>
  )
}

function NumberField({ label, value, min, max, step = 1, onChange, suffix }: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; suffix?: string }) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = (raw: string) => {
    const n = Math.round(Number(raw) / step) * step
    onChange(Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : value)
    setDraft(null)
  }
  return (
    <label className="grid gap-1">
      <span className="whitespace-nowrap text-[11px] font-medium text-tv-ink-2">{label}</span>
      <span className="flex items-center gap-1">
      <Input
        type="number"
        inputMode="numeric"
        value={draft ?? value}
        min={min}
        max={max}
        step={step}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            commit(e.currentTarget.value)
          }
        }}
        className="num h-[30px] w-16 border-tv-border px-2 text-[12px] shadow-none focus-visible:ring-0 focus-visible:border-tv-blue"
      />
      {suffix && <span className="whitespace-nowrap text-[11px] text-tv-ink-3">{suffix}</span>}
      </span>
    </label>
  )
}

/** Fill empty brief fields from the founder's own product page. */
function Autofill({ wb }: { wb: Workbench }) {
  const { s } = wb
  const [url, setUrl] = useState(s.brief.websiteUrl ?? '')
  const ready = !!s.apiStatus?.firecrawl && !!s.apiStatus?.ai
  const af = s.autofilled
  // Without the server keys the box can only say it cannot work, and it would lead the form. Show it when it can.
  if (!ready) return null
  return (
    <section className="grid gap-1.5 rounded-md border border-tv-border bg-white p-2.5">
      <div className="flex items-center gap-1.5">
        <Globe className="size-3.5 text-tv-blue" />
        <label htmlFor="websiteUrl" className="text-[12px] font-semibold text-tv-ink">
          Fill from your website
        </label>
      </div>
      <div className="flex gap-1.5">
        <Input
          id="websiteUrl"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://yourproduct.com"
          inputMode="url"
          className="h-8 border-tv-border text-[12px] shadow-none focus-visible:border-tv-blue focus-visible:ring-0"
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!ready || !url.trim() || !!s.busy}
          onClick={() => void wb.autofill(url.trim())}
          className="h-8 border-tv-border text-[12px] text-tv-blue shadow-none"
        >
          {s.busy === 'autofill' ? <Loader2 className="animate-spin" /> : 'Fill'}
        </Button>
      </div>
      <p className="text-[11px] text-tv-ink-3">
        {af
          ? af.fields.length
            ? `Filled ${af.fields.length} empty field${af.fields.length === 1 ? '' : 's'} from ${new URL(af.url).hostname}. Check them; nothing you typed was replaced.`
            : 'Nothing new to fill: the page did not state anything for your empty fields.'
          : ready
            ? 'Reads your own page and fills only fields that are empty. Only facts the page states are used. Uses 1 web page read and 1 model call.'
            : 'Needs FIRECRAWL_API_KEY and OPENAI_API_KEY on the server. It reads your own page and fills only empty fields.'}
        {af?.injectionWarning && <span className="text-tv-down"> The page contained text that tried to instruct the AI; it was ignored, but check the fields.</span>}
      </p>
    </section>
  )
}

/**
 * Change the pass marks of the test plan. The plan already shows the marks it uses (break-even when
 * the founder gives a cost, else the model's); this is the optional way to set your own or add costs.
 */
function PassRuleField({ wb }: { wb: Workbench }) {
  const { s, set } = wb
  const r = s.result
  const own = s.brief.passRule
  const market = s.brief.market ?? DEFAULT_MARKET
  const cur = currencyOf(market)
  const econ = s.brief.economics
  // The test size: the founder's own marks keep theirs, otherwise it grows until the go mark is readable.
  const people = testSize(s.brief, r)
  const be = econ ? breakEvenRule(market, econ.costPerPerson, econ.monthsKept, people) : undefined
  const free = pricingOf(market).model === 'free'
  // With nothing set, the marks are break-even when the founder has given a cost (what the business
  // needs, not a guess), else the model's suggested marks.
  const base = be?.rule ?? (r ? modelPassRule(r, people) : { goAt: Math.min(8, people), stopBelow: Math.min(4, people) })
  const goAt = own?.goAt ?? base.goAt
  const stopBelow = own?.stopBelow ?? base.stopBelow
  const setRule = (g: number, st: number) => set('brief', { ...s.brief, passRule: { goAt: g, stopBelow: st, people } })
  const setEcon = (e: { costPerPerson: number; monthsKept?: number }) => set('brief', { ...s.brief, economics: e.costPerPerson > 0 ? e : undefined })
  const invalid = own && !validPassRule(own)
  const payWord = free ? 'be active' : 'pay'
  return (
    <details className="group rounded-md border border-tv-border bg-white" data-testid="pass-rule-editor" open={!!own || !!econ || undefined}>
      <summary className="flex min-h-7 cursor-pointer items-center gap-1 px-2.5 text-[12px] font-medium text-tv-blue">
        <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" />
        Change the marks or add your costs
        <span className="ml-auto text-[11px] font-normal text-tv-ink-3">{own ? 'your marks' : econ ? 'break-even' : 'optional'}</span>
      </summary>
      <div className="grid gap-2 border-t border-tv-border p-2.5">
        <p className="text-[11px] leading-snug text-tv-ink-3">Set the marks before you test, so the result can’t move the bar.</p>
        <div className="grid gap-1 rounded-sm bg-tv-panel p-2">
          <span className="text-[11px] font-medium text-tv-ink">Your numbers (optional, recommended)</span>
          <div className="flex flex-wrap items-end gap-2">
            <NumberField label={`Cost to reach one person (${cur})`} value={econ?.costPerPerson ?? 0} min={0} max={100_000} step={0.01} onChange={(v) => setEcon({ costPerPerson: v, monthsKept: econ?.monthsKept })} />
            <NumberField label="Months a customer stays" value={econ?.monthsKept ?? DEFAULT_MONTHS_KEPT} min={1} max={120} onChange={(v) => setEcon({ costPerPerson: econ?.costPerPerson ?? 0, monthsKept: v })} />
          </div>
          <p className="text-[11px] leading-snug text-tv-ink-2">
            {!econ ? (
              'Ads, outreach time or samples, per person you offer it to. With it, the pass mark comes from what the business needs instead of the model’s guess.'
            ) : !be ? (
              free ? 'Set a revenue per active user under Price to work out break-even.' : 'Set a price above zero to work out break-even.'
            ) : be.rule ? (
              <>
                Each customer brings about <span className="num font-semibold text-tv-ink">{money(be.lifetimeRevenue, cur)}</span>, so{' '}
                <span className="num font-semibold text-tv-ink">{pct(be.rate, 1)}</span> of people reached must {payWord} to cover the cost: <span className="num font-semibold text-tv-ink">{be.rule.goAt}</span> of {people}.
              </>
            ) : (
              <span className="text-tv-down">
                Each customer brings about {money(be.lifetimeRevenue, cur)}, less than reaching one person costs. Even all {people} paying wouldn’t cover it. Lower the cost or raise the price before testing.
              </span>
            )}
          </p>
        </div>
        {own && (
          <Button type="button" size="sm" variant="outline" className="h-7 justify-self-start px-2 text-[12px]" onClick={() => set('brief', { ...s.brief, passRule: undefined })}>
            {be?.rule ? 'Use break-even marks' : 'Use the suggested marks'}
          </Button>
        )}
        <div className="flex items-end gap-2">
          <NumberField label="Go at" suffix={`of ${people}`} value={goAt} min={1} max={people} onChange={(v) => setRule(v, Math.min(v, stopBelow))} />
          <NumberField label="Stop below" value={stopBelow} min={0} max={people} onChange={(v) => setRule(Math.max(v, goAt), v)} />
        </div>
        {invalid && <p className="text-[11px] text-tv-down">Stop must be at or below go.</p>}
        <p className="text-[11px] text-tv-ink-3">Suggestions for your own test. If you test more or fewer people, the marks scale to match.</p>
      </div>
    </details>
  )
}

/* ---------------------------------------------------------------- Assumptions */


export function AssumptionsTable({ config, compact = false }: { config: Parameters<typeof assumptionsFor>[0]; compact?: boolean }) {
  const rows = assumptionsFor(config)
  const groups = [...new Set(rows.map((r) => r.group))]
  const count = (p: Provenance) => rows.filter((r) => r.source === p).length
  return (
    <div className="grid gap-2 text-[11px]">
      <p className="text-tv-ink-2">
        Every number the simulation uses and where it comes from:{' '}
        {(['assumption', 'input', 'ai'] as Provenance[])
          .filter((p) => count(p))
          .map((p) => `${count(p)} ${PROVENANCE_LABEL[p].toLowerCase()}${count(p) === 1 || p === 'input' || p === 'ai' ? '' : 's'}`)
          .join(', ')}
        . Assumptions are hand-set to give plausible behaviour and have not been fitted to real launches.
      </p>
      {groups.map((g) => {
        const inGroup = rows.filter((r) => r.group === g)
        // When every row of a group has the same note, say it once under the group name instead of on each row.
        const shared = inGroup.length > 1 && inGroup.every((r) => r.note === inGroup[0].note) ? inGroup[0].note : undefined
        return (
        <table key={g} className="w-full" aria-label={g}>
          <caption className="pb-0.5 text-left text-[11px] font-semibold text-tv-ink">
            {g}
            {shared && !compact && <span className="block font-normal text-[11px] text-tv-ink-3">{shared}</span>}
          </caption>
          <tbody>
            {inGroup
              .map((r) => (
                <tr key={r.name} className="border-b border-[#F0F3FA] align-top">
                  <td className="w-[34%] py-1 pr-2 text-tv-ink">{r.name}</td>
                  <td className="num py-1 pr-2 text-tv-ink-2">
                    {r.value}
                    {!compact && !shared && <div className="font-sans text-[11px] text-tv-ink-3">{r.note}</div>}
                  </td>
                  <td className="w-[4.5rem] py-1 text-right">
                    <span className={cn('rounded-sm px-1 py-px text-[11px] font-medium', SOURCE_TAG[r.source])}>{PROVENANCE_LABEL[r.source]}</span>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
        )
      })}
    </div>
  )
}

const GENERIC_EVIDENCE = 'Hand-set, not fitted to real launches.'

const RISK_TAG: Record<Risk, string> = {
  high: 'bg-[#FDECEC] text-tv-down',
  medium: 'bg-[#FFF4E0] text-[#9A6200]',
  low: 'bg-[#F0F3FA] text-tv-ink-3',
}

/** The hand-set rates ranked by how much this run leans on them, each with its cheapest check. */
export function RiskRegister({ result, compact = false, collapseLow = false }: { result: Parameters<typeof riskRegister>[0]; compact?: boolean; collapseLow?: boolean }) {
  const rows = riskRegister(result)
  const [showLow, setShowLow] = useState(false)
  if (!rows) return null
  const pc = (v: number) => `${(v * 100).toFixed(1)}%`
  const hidden = compact || (collapseLow && !showLow)
  const first = testFirst(rows)
  const shown = hidden ? rows.filter((x) => x.risk !== 'low') : rows
  return (
    <section className="grid gap-1.5 text-[11px]" aria-label="Assumption risk register" data-testid="risk-register">
      <h3 className="text-[12px] font-semibold text-tv-ink">Which assumptions matter most</h3>
      <p className="text-tv-ink-2">
        Each daily rate moved on its own, down and then up by about ×1.5, on this run's seeds. Each row shows day-30 active with that rate down and with it up (now {pc(result.final.p50)}). A higher rate is not always better: more people stopping lowers the result. High risk: it moves day-30 active by 5 points or more, or by 2 or more and changes the action.
        {rows.every((x) => x.evidence === GENERIC_EVIDENCE) && ' All of these rates are hand-set, not fitted to real launches.'}
      </p>
      {first.length > 0 && (
        <div className="rounded-sm border border-tv-border bg-[#F8FAFD] p-1.5" data-testid="test-first">
          <h4 className="font-semibold text-tv-ink">What to test first</h4>
          <p className="text-tv-ink-3">Ranked by how much each guess moves the call for each day its test takes. A guess that can change the call counts double.</p>
          <ol className="mt-1 grid list-decimal gap-1 pl-4">
            {first.map((x) => (
              <li key={x.rate} data-rate={x.rate}>
                <span className="font-medium text-tv-ink">{x.name}.</span> <span className="text-tv-ink-2">{x.reason}</span> <span className="text-tv-ink-2">{x.test}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
      {shown.length === 0 && <p className="text-tv-ink-3">No single rate moves this result by 2 points or more.</p>}
      <ol className="grid gap-1.5">
        {shown.map((x) => (
          <li key={x.rate} className="rounded-sm border border-[#F0F3FA] p-1.5" data-risk={x.risk}>
            <div className="flex items-baseline gap-1.5">
              <span className={cn('rounded-sm px-1 py-px text-[11px] font-medium capitalize', RISK_TAG[x.risk])}>{x.risk}</span>
              <span className="font-medium text-tv-ink">{x.name}</span>
              <span className="num ml-auto text-tv-ink-2">
                rate down {pc(x.low)} · rate up {pc(x.high)}
                {x.flipsTo && <span className="text-tv-down"> · can give “{actionName(x.flipsTo)}”</span>}
              </span>
            </div>
            {!rows.every((r) => r.evidence === GENERIC_EVIDENCE) && <div className="mt-0.5 text-tv-ink-3">{x.evidence}</div>}
            <div className="mt-0.5 text-tv-ink-2">
              <span className="font-medium">Cheapest test:</span> {x.test}
            </div>
          </li>
        ))}
      </ol>
      {compact && rows.length > shown.length && <p className="text-tv-ink-3">{rows.length - shown.length} more rates move it by under 2 points.</p>}
      {!compact && collapseLow && rows.some((x) => x.risk === 'low') && (
        <button type="button" onClick={() => setShowLow((v) => !v)} aria-expanded={showLow} className="min-h-6 justify-self-start text-[11px] font-medium text-tv-blue hover:underline">
          {showLow ? 'Hide the low-risk rates' : `Show ${rows.filter((x) => x.risk === 'low').length} low-risk rates (move it by under 2 points)`}
        </button>
      )}
    </section>
  )
}

function Assumptions({ wb }: { wb: Workbench }) {
  const r = wb.s.result
  if (!r) return <Empty text="Run a simulation to see its assumptions." />
  return (
    <div className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto p-3">
      {r.quick ? (
        <p className="rounded-md border border-tv-border bg-[#F8FAFD] p-2 text-[11px] text-tv-ink-2" data-testid="quick-note">
          This is a quick slider preview, so the checks of each assumption haven’t run. Press Run to see which assumptions matter most.
        </p>
      ) : (
        <RiskRegister result={r} collapseLow />
      )}
      {/* The full list is reference material, so it starts closed below the ranked risks. */}
      <details className="group rounded-md border border-tv-border bg-white">
        <summary className="flex min-h-8 cursor-pointer items-center gap-1 px-2.5 text-[12px] font-semibold text-tv-ink">
          <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" /> Every number the simulation uses
        </summary>
        <div className="border-t border-tv-border p-2.5">
          <AssumptionsTable config={r.config} />
        </div>
      </details>
    </div>
  )
}

const SCHEMA = ['status', 'ageBand', 'region', 'activeDaysLast30', 'featuresUsed']

function Grounding({ wb }: { wb: Workbench }) {
  const { s, set } = wb
  const ref = useRef<HTMLInputElement>(null)
  const [err, setErr] = useState<string>()
  const [file, setFile] = useState<string>()
  const g = s.grounding

  const downloadTemplate = () => {
    const url = URL.createObjectURL(new Blob([customerCsvTemplate()], { type: 'text/csv' }))
    const a = Object.assign(document.createElement('a'), { href: url, download: 'cruciblefish-customers-template.csv' })
    a.click()
    URL.revokeObjectURL(url)
  }

  const onFile = async (f?: File) => {
    if (!f) return
    setErr(undefined)
    try {
      const report = reduceCustomerFile(await f.text(), f.name)
      setFile(f.name)
      set('grounding', report)
      set('mode', 'customer_data')
    } catch (e) {
      setErr(e instanceof GroundingError ? e.message : 'Could not read that file.')
    } finally {
      if (ref.current) ref.current.value = ''
    }
  }

  return (
    <section className={cn('rounded-md border bg-white p-2.5', g ? 'border-tv-blue' : 'border-tv-border')}>
      <div className="mb-1.5 flex items-center gap-1.5">
        <FileJson className="size-3.5 text-tv-blue" />
        <span className="text-[12px] font-semibold text-tv-ink">Customer data</span>
        {g && (
          <button
            type="button"
            className="ml-auto rounded p-0.5 text-tv-ink-3 hover:bg-tv-panel hover:text-tv-ink"
            aria-label="Remove customer data"
            onClick={() => {
              set('grounding', undefined)
              if (s.mode === 'customer_data') set('mode', 'rule')
              setFile(undefined)
            }}
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>
      {g ? (
        <div className="grid gap-1.5 text-[11px] text-tv-ink-2">
          <div className="flex items-center gap-1.5 font-medium text-tv-ink">
            <ShieldCheck className="size-3.5 text-tv-up" />
            3-way joint counts · PII stripped (n≥5)
          </div>
          <div className="num">
            {file} · {g.priors.rowCount.toLocaleString()} rows → {g.priors.joint3.length} cells
            {g.priors.suppressedRows > 0 && ` · ${g.priors.suppressedRows} rows in small groups rolled into Other`}
            {g.rejectedRows > 0 && ` · ${g.rejectedRows} rejected`}
          </div>
          {(g.piiFields.length > 0 || g.droppedFields.length > 0) && (
            <div>
              Removed before simulation:{' '}
              <span className="num text-tv-down">{[...g.piiFields, ...g.droppedFields].join(', ')}</span>
            </div>
          )}
        </div>
      ) : (
        <>
          <p className="mb-2 text-[11px] text-tv-ink-3">
            A CSV or JSON file of your current customers, 10–10,000 rows, under 1 MB. Reduced to grouped counts in your browser. Raw rows are never stored or sent.
          </p>
          <Button type="button" variant="outline" size="sm" className="h-7 w-full border-dashed border-tv-border text-[12px] text-tv-blue shadow-none" onClick={() => ref.current?.click()}>
            <Upload /> Choose CSV or JSON file
          </Button>
          <button type="button" className="mt-1 flex min-h-6 items-center gap-1 text-[11px] text-tv-blue hover:underline" onClick={downloadTemplate}>
            <Download className="size-3" /> Download the CSV template
          </button>
          <details className="mt-1.5 text-[11px] text-tv-ink-3">
            <summary className="flex min-h-6 cursor-pointer items-center">What each column means</summary>
            <ul className="mt-1 grid gap-0.5">
              <li><b className="text-tv-ink-2">status</b> (required): one of {Object.entries(STATUS_HELP).map(([k, v]) => `${k} (${v})`).join(', ')}.</li>
              <li><b className="text-tv-ink-2">activeDaysLast30</b>: days active in the last 30, from 0 to 30.</li>
              <li><b className="text-tv-ink-2">featuresUsed</b>: features they used, separated by semicolons.</li>
              <li><b className="text-tv-ink-2">ageBand</b>, <b className="text-tv-ink-2">region</b>: optional. Accepted, but they don't change the numbers yet.</li>
              <li>Any other column, such as names or emails, is removed before anything is counted.</li>
            </ul>
          </details>
        </>
      )}
      <div className="mt-2 flex flex-wrap gap-1">
        {SCHEMA.map((k) => (
          <span key={k} className={cn('num rounded-sm px-1.5 py-px text-[11px]', k === 'status' ? 'bg-tv-blue-tint text-tv-blue' : 'bg-tv-panel text-tv-ink-3')}>
            {k}
            {k === 'status' && '*'}
          </span>
        ))}
      </div>
      {err && <p className="mt-1.5 text-[11px] text-tv-down">{err}</p>}
      <input ref={ref} type="file" accept=".csv,text/csv,application/json,.json" aria-label="Customer data file" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
    </section>
  )
}

/* ----------------------------------------------------------------- Plan and Ask */

export type GuideView = 'plan' | 'try' | 'audit' | 'ask'

/**
 * Plan and Ask: the verdict on top, then one section at a time. Plan, Try a change, Audit and Ask
 * each did a different job, and stacked in one scroll the chat pushed the rest out of view.
 */
function Guide({ wb, part, onOpenCustomer, onOpenRecord, view, onView }: { wb: Workbench; part: 'plan' | 'ask'; onOpenCustomer: (id: string) => void; onOpenRecord: () => void; view: GuideView; onView: (v: GuideView) => void }) {
  const { s, askGuide } = wb
  const r = s.result
  const [q, setQ] = useState('')
  const endRef = useRef<HTMLDivElement>(null)
  const busy = s.busy === 'guide'
  const aiOn = !!s.apiStatus?.ai
  const cap = s.apiStatus?.guideCap ?? 20
  const left = Math.max(0, cap - s.guideUsed)

  // A question asked from anywhere (a customer card, the Customers ask box, a suggestion) opens Ask,
  // so the answer is in view.
  const prevAsked = useRef(s.guideThread.length)
  useEffect(() => {
    if (part === 'ask' && s.guideThread.length > prevAsked.current) onView('ask')
    prevAsked.current = s.guideThread.length
  }, [s.guideThread.length, onView, part])

  useEffect(() => {
    // Braces matter: newer browsers return a Promise from scrollIntoView, and an effect must not return one.
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [s.guideThread.length, busy, view])

  if (!r) return <Empty text={part === 'plan' ? 'Run the idea to see the plan: what to test, with how many people, and what the count means.' : 'Run a simulation, then ask anything about it.'} />

  const pl = plan(s.brief, r)
  // The audit belongs to one result; a new run hides the old one.
  const aud = s.audit?.forRun === r ? s.audit : undefined
  const worst = [...r.drivers].sort((a, b) => a.impact - b.impact)[0]
  // Same test as the Customers tab, so the two tabs never disagree about the weakest segment.
  const lowSeg = weakestSegment(r)
  const suggestions = aiOn
    ? [
        `Why “${pl.action}”?`,
        worst ? `How much is ${worst.label} holding it back?` : 'What holds adoption back most?',
        lowSeg ? `Why is ${lowSeg} the weakest segment?` : 'Which segment is weakest?',
        'What should I test first, and what result counts as a pass?',
        'How much should I trust this result?',
        `What happened to ${r.profiles.find((p) => p.log.length > 1)?.id ?? 'P-001'}?`,
      ]
    : ['Why this verdict?', `Day ${r.markers.find((m) => m.kind === 'W')?.day ?? 12}`, `What happened to ${r.profiles.find((p) => p.log.length > 1)?.id ?? 'P-001'}?`, 'Word of mouth']

  const send = (text: string) => {
    if (!text.trim() || busy) return
    void askGuide(text)
    setQ('')
    onView('ask')
  }

  const hasTry = !!(r.changes || r.config.market)
  // A section that doesn't exist for this run falls back to the plan.
  const shown: GuideView = part === 'ask' ? 'ask' : (view === 'try' && !hasTry) || (view === 'audit' && !aiOn) || view === 'ask' ? 'plan' : view

  return (
    <>
      {/* The section switch sits in the same place whichever section is open, like Explore's. */}
      {part === 'plan' && <div className={SECTION_BAR}>
        <Segmented<GuideView>
          label="Plan section"
          value={shown}
          onChange={onView}
          className="w-full"
          options={[
            { value: 'plan', label: 'Test plan', title: 'The test to run next and what counts as a pass' },
            ...(hasTry ? [{ value: 'try' as const, label: 'Make it a go', title: 'Which single change would help most: price, channel, easier switching, less trust worry or an urgent problem' }] : []),
            ...(aiOn ? [{ value: 'audit' as const, label: aud ? 'Audit ✓' : 'Audit', title: 'An AI review of this run: risks and what to check' }] : []),
          ]}
        />
      </div>}

      {/* Hidden instead of unmounted, so a half-set what-if keeps its choices when you switch away. */}
      {part === 'plan' && <div hidden={shown !== 'plan'} className="min-h-0 flex-1 overflow-y-auto p-3">
        {/* The forecast and the decision lead the plan. They scroll with it, so the switch above never moves. */}
        <div className="mb-3 border-b border-tv-border pb-3">
          <OutlookLine plan={pl} className="text-[13px] leading-snug text-tv-ink-2 text-balance" />
          <p className="mt-1.5 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-tv-blue">
            Suggested next step · {pl.action} <ActionHelp current={r.verdict.action} />
          </p>
          <p className="text-[13px] font-semibold leading-snug text-tv-ink text-balance" data-testid="next-step-headline">
            {pl.headline}
          </p>
          <p className="mt-0.5 text-[11px] leading-snug text-tv-ink-2">{pl.meaning} A suggestion from fixed rules, not a forecast.</p>
          <CopyPlanButton wb={wb} className="mt-2" />
        </div>
        <PlanBody plan={pl} compact />
        <div className="mt-3"><PassRuleField wb={wb} /></div>
        <div className="mt-3"><LogResult wb={wb} onOpenRecord={onOpenRecord} /></div>
        {s.brief.market && (
          <div className="mt-3">
            <ReferenceCard market={s.brief.market} compact judge={s.judge?.key === judgeKey(s.brief) ? s.judge : undefined} aiOn={aiOn} busy={s.busy === 'judge'} disabled={!!s.busy} onAsk={() => void wb.fetchJudge()} />
          </div>
        )}
      </div>}

      {part === 'plan' && hasTry && (
        <div hidden={shown !== 'try'} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
          <GoChanges changes={r.changes} current={r.verdict.action} p50={r.final.p50} band={bandWidth(r.final, r.config.profiles)} priority={pl.priority} compact />
          <details className="rounded-md border border-tv-border px-2.5 py-1.5" data-testid="try-details" open={!!s.whatIf || undefined}>
            <summary className="min-h-6 cursor-pointer text-[12px] font-medium text-tv-ink-2">Details: the exact thresholds, and a change partway through</summary>
            <div className="mt-2 space-y-3">
              {r.changes && <ActionChangesBody changes={r.changes} current={r.verdict.action} compact />}
              {r.config.market && (
                <div className={cn(r.changes && 'border-t border-tv-border pt-3')} id="what-if">
                  <WhatIf wb={wb} onOpenCustomer={onOpenCustomer} />
                </div>
              )}
            </div>
          </details>
        </div>
      )}

      {part === 'plan' && aiOn && (
        <div hidden={shown !== 'audit'} className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
          <AiAudit aiOn={aiOn} busy={s.busy === 'audit'} disabled={!!s.busy || wb.marketChanged || !!r.quick} audit={aud} onAsk={() => void wb.fetchAudit()} />
          {(wb.marketChanged || r.quick) && <p className="text-[11px] text-tv-ink-3" data-testid="audit-needs-run">{r.quick ? 'This is a live preview, which skips the checks the second opinion builds on. Press Run first.' : 'Run again to audit the current inputs.'}</p>}
        </div>
      )}

      {part === 'ask' && <div hidden={shown !== 'ask'} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        <div aria-live="polite" className="space-y-3">
        {s.guideThread.length === 0 && (
          <div className="grid gap-2">
            <p className="text-[12px] text-tv-ink-2">
              {aiOn
                ? 'Ask anything about this run: numbers, days, drivers, segments, the recommendation or what to test next. Answers use only this run’s data. Your question and this run go to OpenAI, with emails and phone numbers removed.'
                : 'AI is off, so answers come from fixed lookups of this run’s data. Ask about a day, a profile, a segment, word of mouth or the verdict.'}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {suggestions.map((x) => (
                <button
                  key={x}
                  type="button"
                  disabled={busy}
                  onClick={() => send(x)}
                  className="rounded-full border border-tv-border bg-white px-2.5 py-1 text-left text-[11px] text-tv-blue hover:border-tv-blue disabled:opacity-50"
                >
                  {x}
                </button>
              ))}
            </div>
          </div>
        )}
        {s.guideThread.map((m, i) => (
          <div key={i} className={cn('grid gap-1', m.stale && 'opacity-60')}>
            <p className="max-w-[85%] justify-self-end whitespace-pre-wrap rounded-md bg-tv-blue px-2.5 py-1.5 text-[12px] text-white">
              {m.q}
            </p>
            <div
              className={cn(
                'rounded-md border bg-white px-2.5 py-2 text-[12px] leading-relaxed',
                m.source === 'error' ? 'border-tv-down/40 text-tv-down' : 'border-tv-border text-tv-ink-2',
              )}
            >
              <p className="whitespace-pre-wrap">{m.a}</p>
              {m.refs && m.refs.length > 0 && (
                <p className="mt-1.5 flex flex-wrap gap-1" aria-label="Run data cited">
                  {m.refs.map((ref) => (
                    <span key={`${ref.kind}:${ref.value}`} className="num rounded-sm bg-tv-panel px-1.5 py-0.5 text-[11px] text-tv-ink-2">
                      {ref.kind === 'day' ? `Day ${ref.value}` : ref.value}
                    </span>
                  ))}
                </p>
              )}
              {m.unmatched && m.unmatched.length > 0 && (
                <p className="mt-1 text-[11px] text-tv-down">Not in this run’s data: {m.unmatched.join(', ')}. Check these numbers before using them.</p>
              )}
              <p className="mt-1 text-[11px] text-tv-ink-3">
                {m.source === 'ai' ? 'AI answer from this run’s data' : m.source === 'local' ? 'Exact lookup, no AI call' : 'Not answered'}
                {m.stale && ' · from an earlier run, numbers may have changed'}
              </p>
            </div>
          </div>
        ))}
        {busy && (
          <p className="flex items-center gap-1.5 text-[12px] text-tv-ink-3">
            <Loader2 className="size-3.5 animate-spin" /> Reading the run…
          </p>
        )}
        </div>
        <div ref={endRef} />
      </div>}

      {part === 'ask' && <form
        hidden={shown !== 'ask'}
        className="shrink-0 border-t border-tv-border bg-white p-2"
        onSubmit={(e) => {
          e.preventDefault()
          send(q)
        }}
      >
        <div className="flex items-end gap-1.5">
          <Textarea
            value={q}
            maxLength={GUIDE_QUESTION_CHARS}
            rows={1}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                send(q)
              }
            }}
            placeholder={aiOn ? 'Ask about this run…' : 'Ask about this run… e.g. day 12, P-014'}
            aria-label="Ask about this run"
            className="max-h-24 min-h-8 resize-none border-tv-border py-1.5 text-[12px] shadow-none focus-visible:border-tv-blue focus-visible:ring-0"
          />
          <Button type="submit" size="icon-sm" disabled={!q.trim() || busy} className="bg-tv-blue hover:bg-tv-blue-hover" aria-label="Ask">
            {busy ? <Loader2 className="animate-spin" /> : <SendHorizontal />}
          </Button>
        </div>
        <p className="num mt-1 flex justify-between text-[11px] text-tv-ink-3">
          <span>
            {aiOn
              ? left > 0
                ? `${left} of ${cap} AI questions left for this idea · profile lookups are free`
                : `AI limit reached for this idea · basic answers only`
              : 'No AI calls'}
          </span>
          {q.length > GUIDE_QUESTION_CHARS - 60 && <span>{q.length}/{GUIDE_QUESTION_CHARS}</span>}
        </p>
      </form>}
    </>
  )
}
function Empty({ text }: { text: string }) {
  return <p className="p-6 text-center text-[12px] text-tv-ink-3">{text}</p>
}
