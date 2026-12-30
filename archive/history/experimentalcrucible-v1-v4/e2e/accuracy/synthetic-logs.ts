// Synthetic customer logs for the hidden-answer test.
//
// A "world" is a hidden customer process written independently of the simulator's rules: each
// customer joins a waitlist or signs up, may activate during a 7-day trial, may pay, logs in on
// some days, and may go quiet or cancel. From it we write the files a founder would really have:
// Stripe-style billing events, an app usage log and a waitlist CSV, with the usual mess
// (duplicate events, test accounts, mixed-case emails, mixed timestamp formats, refunds, rows with
// no email, and events after the export date that must not leak into the upload).
//
// `toStatusRows` is the founder's conversion script: it reads those files as of the export day and
// produces the rows the Customer Data upload expects. The hidden answer is the same conversion run
// on day 30 with every event, which is what the founder would measure later.
import { mulberry32 } from '../../src/engine/rng'
import type { State } from '../../src/engine/types'

export interface World {
  name: 'strong' | 'middling' | 'weak'
  /** Share of the export that is waitlist only. */
  waitlistShare: number
  /** Daily chance a waitlist lead signs up. */
  waitlistSignup: number
  /** Chance a signup activates at some point in the 7-day trial. */
  activate: number
  /** Chance an activated user pays when the trial ends. */
  pay: number
  /** Daily chance an active user logs in. */
  login: number
  /** Daily chance an active user goes quiet for good. */
  churn: number
  /** Daily chance a paying user cancels. */
  cancel: number
  /** Daily chance a lapsed user comes back. */
  winback: number
  /** In a 14-day pilot, chance an exposed person signs up at all. */
  pilotSignup: number
}

export const TRIAL_DAYS = 7
export const EXPORT_DAY = 14
export const HIDDEN_DAY = 30
const DAY_S = 86_400
const T0 = Date.UTC(2026, 10, 2) / 1000 // day 0, unix seconds

export interface Logs {
  stripe: Array<{ id: string; type: string; created: number | string; data: { object: Record<string, unknown> } }>
  usage: string // CSV: user_email,event,timestamp
  waitlist: string // CSV: email,joined_at,source
  /** Truth for checking the generator, not for the founder. */
  customers: number
}

/** `pilot`: a founder's 14-day test, where everyone is offered the product on day 0 and nobody is waitlist only. */
export function generateLogs(world: World, customers: number, seed: number, features: string[], pilot = false): Logs {
  const rand = mulberry32(seed)
  const stripe: Logs['stripe'] = []
  const usage: string[] = ['user_email,event,timestamp']
  const waitlist: string[] = ['email,joined_at,source']
  let evt = 0
  const ts = (day: number) => {
    const t = T0 + day * DAY_S + Math.floor(rand() * DAY_S)
    // Mixed formats, as in real exports: unix seconds, ISO strings, and ISO with an offset.
    const f = rand()
    return f < 0.6 ? t : f < 0.85 ? new Date(t * 1000).toISOString() : new Date(t * 1000).toISOString().replace('Z', '+00:00')
  }
  const push = (type: string, day: number, obj: Record<string, unknown>) => {
    const e = { id: `evt_${seed}_${evt++}`, type, created: ts(day), data: { object: obj } }
    stripe.push(e)
    if (rand() < 0.03) stripe.push(structuredClone(e)) // webhook retried: same event id twice
  }
  const messyEmail = (e: string) => (rand() < 0.15 ? ` ${e.toUpperCase()} ` : e)

  for (let i = 0; i < customers; i++) {
    const email = `user${i}.${seed}@mail.test`
    const cus = `cus_${seed}_${i}`
    let signup: number | undefined
    if (pilot) {
      // Exposed people who never sign up are counted, as "heard", in the 40.
      if (rand() < world.pilotSignup) signup = 0
      else {
        waitlist.push(`${email},${new Date(T0 * 1000).toISOString().slice(0, 10)},pilot`)
        continue
      }
    } else if (rand() < world.waitlistShare) {
      const joined = Math.floor(rand() * (EXPORT_DAY + 1))
      waitlist.push(`${messyEmail(email)},${new Date((T0 + joined * DAY_S) * 1000).toISOString().slice(0, 10)},${rand() < 0.5 ? 'landing' : 'referral'}`)
      for (let d = joined + 1; d <= HIDDEN_DAY; d++) if (rand() < world.waitlistSignup) { signup = d; break }
    } else signup = Math.floor(rand() * (EXPORT_DAY + 1))
    if (signup === undefined) continue

    push('customer.created', signup, { id: cus, email: messyEmail(email), name: `Customer ${i}` })
    push('customer.subscription.created', signup, { customer: cus, status: 'trialing', trial_end: T0 + (signup + TRIAL_DAYS) * DAY_S })
    // State machine for one customer, one step per day.
    const activatesOn = rand() < world.activate ? signup + Math.floor(rand() * TRIAL_DAYS) : undefined
    let active = false
    let quiet = false
    let paying = false
    let cancelled = false
    for (let d = signup; d <= HIDDEN_DAY; d++) {
      if (d === activatesOn) active = true
      if (d === signup + TRIAL_DAYS && !cancelled) {
        if (active && rand() < world.pay) {
          paying = true
          push('invoice.paid', d, { customer: cus, amount_paid: 1, billing_reason: 'subscription_cycle' })
          if (rand() < 0.04) {
            push('charge.refunded', d, { customer: cus, amount_refunded: 1 })
            push('customer.subscription.deleted', d, { customer: cus })
            paying = false
            cancelled = true
          }
        } else if (!active) {
          push('customer.subscription.deleted', d, { customer: cus, cancellation_details: { reason: 'trial_ended' } })
          cancelled = true
        }
      }
      if (paying && rand() < world.cancel) {
        push('customer.subscription.deleted', d, { customer: cus })
        paying = false
        cancelled = true
      }
      if (active && !quiet && rand() < world.churn) quiet = true
      if (quiet && !cancelled && rand() < world.winback) quiet = false
      // The trial counts as using the product a little; activated users log in more.
      const p = active && !quiet && !cancelled ? world.login : d < signup + TRIAL_DAYS && !cancelled ? world.login * 0.25 : 0
      if (rand() < p) {
        const row = (e: string) => usage.push(`${rand() < 0.02 ? '' : messyEmail(email)},${e},${new Date((T0 + d * DAY_S + Math.floor(rand() * DAY_S)) * 1000).toISOString()}`)
        row('login')
        if (active && rand() < 0.5) row(`feature:${features[Math.floor(rand() * features.length)]}`)
      }
    }
  }
  // Staff test accounts, which a founder should drop.
  for (let k = 0; k < 4; k++) {
    push('customer.created', 2, { id: `cus_test_${seed}_${k}`, email: `founder+test${k}@ourstartup.com`, name: 'Test' })
    push('invoice.paid', 3, { customer: `cus_test_${seed}_${k}`, amount_paid: 1 })
    usage.push(`founder+test${k}@ourstartup.com,login,${new Date((T0 + 10 * DAY_S) * 1000).toISOString()}`)
  }
  return { stripe, usage: usage.join('\n'), waitlist: waitlist.join('\n'), customers }
}

/* ------------------------------------------------------------ The founder's conversion script */

export interface ConvertReport {
  rows: Array<{ email: string; status: State; activeDaysLast30: number; featuresUsed: string; plan: string; notes: string }>
  /** What the script cleaned up, for the test log. */
  cleaned: { duplicateEvents: number; testAccounts: number; futureEvents: number; usageWithoutEmail: number; refunds: number }
}

const toUnix = (v: number | string) => (typeof v === 'number' ? v : Math.floor(Date.parse(v) / 1000))
const normEmail = (e: unknown) => String(e ?? '').trim().toLowerCase()
const isTest = (e: string) => /\+test|@ourstartup\.com$/.test(e)

/**
 * Status of each person as of `day`, using only events up to the end of that day.
 * paying: paid, not refunded or cancelled. left: subscription cancelled. using: logged in on
 * 2+ of the last 7 days. trying: signed up under 7 days ago. stopped: signed up earlier, not
 * using. heard: on the waitlist only.
 */
export function toStatusRows(logs: Logs, day: number): ConvertReport {
  const cutoff = T0 + (day + 1) * DAY_S
  const cleaned = { duplicateEvents: 0, testAccounts: 0, futureEvents: 0, usageWithoutEmail: 0, refunds: 0 }
  const seen = new Set<string>()
  const byCus = new Map<string, { email: string; signup: number; paid: boolean; deleted: boolean }>()
  const events = [...logs.stripe].sort((a, b) => toUnix(a.created) - toUnix(b.created))
  for (const e of events) {
    if (seen.has(e.id)) { cleaned.duplicateEvents++; continue }
    seen.add(e.id)
    const t = toUnix(e.created)
    if (t >= cutoff) { cleaned.futureEvents++; continue }
    const o = e.data.object
    if (e.type === 'customer.created') {
      const email = normEmail(o.email)
      if (isTest(email)) { cleaned.testAccounts++; continue }
      byCus.set(String(o.id), { email, signup: t, paid: false, deleted: false })
      continue
    }
    const c = byCus.get(String(o.customer))
    if (!c) continue
    if (e.type === 'invoice.paid') c.paid = true
    if (e.type === 'charge.refunded') { c.paid = false; cleaned.refunds++ }
    if (e.type === 'customer.subscription.deleted') c.deleted = true
  }
  const logins = new Map<string, Set<number>>()
  const feats = new Map<string, Set<string>>()
  for (const line of logs.usage.split('\n').slice(1)) {
    const [rawEmail, ev, stamp] = line.split(',')
    const email = normEmail(rawEmail)
    if (!email) { cleaned.usageWithoutEmail++; continue }
    if (isTest(email)) continue
    const t = toUnix(stamp)
    if (t >= cutoff) continue
    const d = Math.floor((t - T0) / DAY_S)
    if (!logins.has(email)) logins.set(email, new Set())
    logins.get(email)!.add(d)
    if (ev.startsWith('feature:')) {
      if (!feats.has(email)) feats.set(email, new Set())
      feats.get(email)!.add(ev.slice(8))
    }
  }
  const rows: ConvertReport['rows'] = []
  const signedUp = new Set<string>()
  for (const c of byCus.values()) {
    signedUp.add(c.email)
    const days = logins.get(c.email) ?? new Set<number>()
    const last7 = [...days].filter((d) => d > day - 7 && d <= day).length
    const last30 = [...days].filter((d) => d > day - 30 && d <= day).length
    const age = day - Math.floor((c.signup - T0) / DAY_S)
    const status: State = c.deleted ? 'left' : c.paid ? 'paying' : last7 >= 2 ? 'using' : age < TRIAL_DAYS ? 'trying' : 'stopped'
    rows.push({ email: c.email, status, activeDaysLast30: last30, featuresUsed: [...(feats.get(c.email) ?? [])].join(';'), plan: c.paid ? 'pro' : 'trial', notes: 'exported from Stripe' })
  }
  for (const line of logs.waitlist.split('\n').slice(1)) {
    const [rawEmail, joined] = line.split(',')
    const email = normEmail(rawEmail)
    if (!email || signedUp.has(email) || Date.parse(joined) / 1000 >= cutoff) continue
    signedUp.add(email)
    rows.push({ email, status: 'heard', activeDaysLast30: 0, featuresUsed: '', plan: 'waitlist', notes: 'waitlist' })
  }
  return { rows, cleaned }
}

export const toCsv = (rows: ConvertReport['rows']) =>
  ['email,status,activeDaysLast30,featuresUsed,plan,notes', ...rows.map((r) => [r.email, r.status, r.activeDaysLast30, `"${r.featuresUsed}"`, r.plan, r.notes].join(','))].join('\n')

/** Active (using or paying) share of the rows. */
export const activeShareOf = (rows: ConvertReport['rows']) => rows.filter((r) => r.status === 'using' || r.status === 'paying').length / rows.length
