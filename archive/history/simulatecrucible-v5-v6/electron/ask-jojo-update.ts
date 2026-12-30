import { RunService } from '../src/core/service'
import { askJojoStudyPlan } from '../src/core/ask-jojo-study'
import type { RunRecord } from '../src/core/types'
import { askJojoActionPlan } from './ask-jojo-action-plan'

/** Update and rerun the saved Ask Jojo study in place. */
export function updateAskJojoRun(svc: RunService, runId?: string) {
  const candidates = (runId ? [svc.get(runId)] : svc.list().map(r => svc.get(r.id)))
    .filter((r): r is RunRecord => r !== null && r.brief.ideaName === 'Ask Jojo' && !r.parent)
  if (candidates.length !== 1 || candidates[0].brief.ideaName !== 'Ask Jojo' || candidates[0].parent)
    throw new Error('Select one saved original Ask Jojo run to update')
  const source = candidates[0]
  const plan = askJojoStudyPlan({ target: source.brief.targetUsers, region: source.brief.region, scope: source.brief.geographyScope, days: source.settings.days, profiles: source.settings.profiles })
  const current = source.adaptiveStudy
  const firstUse = (source.syntheticComparisons ?? []).filter(c => c.spec.label === 'First-use comparison'
    && c.spec.variantLabel === 'More visible entry point' && c.spec.nodeId === 'eligibleOpportunity'
    && c.spec.edgeIndex === 0 && c.spec.multiplier === 1.5 && c.spec.primaryMetric === 'openedShare')
  const staleComparisons = firstUse.filter(c => JSON.stringify(c.spec.plan) !== JSON.stringify(plan))
  if (current?.status !== 'complete' || current.seed !== 20261219 || JSON.stringify(current.plan) !== JSON.stringify(plan)) {
    svc.snapshotBeforeStudyUpdate(source.id)
    if (!current) svc.snapshotBeforeStudy(source.id)
    svc.updateStudyInPlace(source.id, plan, 20261219, staleComparisons.map(c => c.id))
  } else if (staleComparisons.length) {
    svc.snapshotBeforeStudyUpdate(source.id)
    svc.updateStudyInPlace(source.id, plan, 20261219, staleComparisons.map(c => c.id))
  }
  if (!source.result.behavior) {
    svc.snapshotBeforeStudyUpdate(source.id)
    svc.refreshRulesBehavior(source.id)
  }
  if (!source.operationalContext) svc.recordLiveStudyUpdate(source.id)
  const latest = svc.get(source.id)!
  const actionPlan = askJojoActionPlan(latest)
  if (JSON.stringify(latest.founderPlan?.sections) !== JSON.stringify(actionPlan)) {
    svc.snapshotBeforeStudyUpdate(source.id)
    svc.setFounderPlan(source.id, actionPlan)
  }
  return svc.get(source.id)!
}
