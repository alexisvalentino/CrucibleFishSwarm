import fs from 'node:fs'
import path from 'node:path'
import { PROJECT_ROOT, config } from '../config.js'

export interface AgentSkill {
  slug: string
  title: string
  description: string
  file: string
  content: string
}

export interface AgentProfile {
  id: string
  name: string
  role: string
  status: 'lead' | 'core' | 'optional'
  summary: string
  waveRole: string
  primaryArtifacts: string[]
  suggestedTier: string
  tier: 'orchestrator' | 'specialist' | 'fast'
  model: string
  temperature: number
  webGrounding: boolean
  waves: number[]
  animal: string
  color: string
  avatar: string
  promptFile: string
  systemPrompt: string
  skills: AgentSkill[]
}

interface RawManifest {
  agents: Array<Omit<AgentProfile, 'model' | 'systemPrompt' | 'skills'> & {
    skills: Array<Omit<AgentSkill, 'content'>>
  }>
  totalSkills: number
}

let cachedAgents: AgentProfile[] | null = null

export function loadAgents(): AgentProfile[] {
  if (cachedAgents) return cachedAgents

  const manifestPath = path.join(PROJECT_ROOT, 'server', 'agents', 'manifest.json')
  const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as RawManifest

  cachedAgents = raw.agents.map((a) => {
    const promptAbs = path.join(PROJECT_ROOT, a.promptFile)
    const systemPrompt = fs.readFileSync(promptAbs, 'utf-8').trim()
    const skills: AgentSkill[] = a.skills.map((s) => {
      const skillAbs = path.join(PROJECT_ROOT, s.file)
      const content = fs.readFileSync(skillAbs, 'utf-8').trim()
      return { ...s, content }
    })
    const model =
      a.tier === 'orchestrator'
        ? config.models.orchestrator
        : a.tier === 'fast'
          ? config.models.fast
          : config.models.specialist
    return {
      ...a,
      model,
      systemPrompt,
      skills,
    }
  })

  return cachedAgents
}

export function getAgent(id: string): AgentProfile | undefined {
  return loadAgents().find((a) => a.id === id.toLowerCase())
}

export function getCoreAgents(includeMaya = false): AgentProfile[] {
  return loadAgents().filter(
    (a) => a.status === 'core' || (includeMaya && a.id === 'maya'),
  )
}

export function buildAgentSystemInstruction(
  agent: AgentProfile,
  opts: {
    ephemeral: boolean
    ragContext?: string
    extraContext?: string
    allowDelegation?: boolean
    compactSkills?: boolean
  },
): string {
  const parts: string[] = [
    agent.systemPrompt,
    '\n## Sole Mission & Hard Scope Guardrail (CrucibleFish Simulations Only — MANDATORY)\n' +
      'Even though you hold a specialist designation on the Core Team, your SOLE PURPOSE in this application is strictly to fulfill CrucibleFish simulations and runs (Phase 1 adaptive intake, website/surface feature teardown, dated market research, segment/parameter calibration, paired A/B tests, persona & thread runs, deterministic simulation/audit/chart/PDF execution, red-team critique, 4-phase pilot planning, QA release gating, and post-run Q&A or what-if reruns).\n' +
      'HARD REFUSAL GUARDRAIL: NEVER answer general knowledge, trivia, politics, history, definitions (e.g., "who is the president of...", "what is an apple"), weather, jokes, recipes, homework, or any question unrelated to a CrucibleFish simulation or run. Do NOT answer the off-topic question even briefly or partially. Refuse politely in 1–2 direct sentences and invite the user to share a product, service, idea, website URL, or A/B test they want to simulate.',
  ]

  if (agent.skills.length > 0) {
    if (opts.compactSkills) {
      parts.push(
        '\n## Installed Skills (Compact Chat Mode)\n' +
          agent.skills.map((sk) => `- \`${sk.slug}\` (${sk.title}): ${sk.description}`).join('\n'),
      )
    } else {
      parts.push('\n## Installed Skills (Active for This Agent)')
      for (const sk of agent.skills) {
        parts.push(`\n### Skill: \`${sk.slug}\` (${sk.title})\n${sk.content}`)
      }
    }
  }

  if (opts.ephemeral) {
    parts.push(
      '\n## Ephemeral / No-Memory Isolation Lock (MANDATORY)\n' +
        'Ephemeral mode is ON. Do not store, summarize into long-term memory, or persist any Crucible Fish simulation data, user idea, persona, statistic, URL, or report detail outside the current isolated run folder.',
    )
  }

  if (opts.allowDelegation) {
    const roster = loadAgents()
      .filter((a) => a.id !== agent.id)
      .map((a) => `- @${a.name} (${a.id}): ${a.role} — ${a.waveRole}`)
      .join('\n')
    parts.push(
      '\n## Inter-Agent Delegation Protocol\n' +
        'You can consult or delegate focused work to any teammate on the Crucible team when their expertise improves the answer.\n' +
        'Available teammates:\n' +
        roster +
        '\nTo delegate to one or more teammates in a chat turn, include a fenced JSON block tagged `delegate` at the end of your message:\n' +
        '```delegate\n[{"agentId": "quinn", "task": "Specific, self-contained question or deliverable"}]\n```\n' +
        'Only delegate when genuinely helpful or explicitly requested by the user. Never invent a teammate response.',
    )
  }

  if (opts.ragContext) {
    parts.push(
      '\n## Retrieved Crucible Fish Knowledge Base (RAG Grounding)\n' +
        'Follow these authoritative Crucible Fish specifications, rules, and empirical limits strictly:\n' +
        opts.ragContext,
    )
  }

  if (opts.extraContext) {
    parts.push('\n## Current Run & Intake Context\n' + opts.extraContext)
  }

  return parts.join('\n')
}
