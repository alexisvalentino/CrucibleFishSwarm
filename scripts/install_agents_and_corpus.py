"""Extract all 11 agent system prompts and all 40 skills verbatim from
CRUCIBLE_GROKBOT_WEB_BLUEPRINT.md into server/agents/prompts/ and server/agents/skills/,
plus emit server/agents/manifest.json.
Also copy the Crucible Fish knowledge docs & reference-model.json into server/rag/corpus/.
"""
from __future__ import annotations
import json
import os
import re
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BLUEPRINT = Path(os.environ.get("CRUCIBLE_BLUEPRINT_PATH", str(ROOT / "server" / "rag" / "corpus" / "02_crucible_grokbot_web_blueprint.md")))
CHAT_EXP = Path(os.environ.get("CRUCIBLE_CHAT_EXP_PATH", str(ROOT / "server" / "rag" / "corpus" / "01_crucible_chat_experiment.md")))
CRUCIBLE_SRC = Path(os.environ.get("CRUCIBLE_V4_SRC", "")) if os.environ.get("CRUCIBLE_V4_SRC") else None

PROMPTS_DIR = ROOT / "server" / "agents" / "prompts"
SKILLS_DIR = ROOT / "server" / "agents" / "skills"
CORPUS_DIR = ROOT / "server" / "rag" / "corpus"
ENGINE_DIR = ROOT / "server" / "engine"

for d in (PROMPTS_DIR, SKILLS_DIR, CORPUS_DIR, ENGINE_DIR):
    d.mkdir(parents=True, exist_ok=True)

AGENT_META = {
    "tin": {"animal": "Cat", "color": "#22c55e", "waves": [0, 1, 2, 3, 4, 5, 6], "tier": "orchestrator", "temperature": 0.3, "webGrounding": False},
    "quinn": {"animal": "Owl", "color": "#2563eb", "waves": [1], "tier": "specialist", "temperature": 0.2, "webGrounding": True},
    "milo": {"animal": "Fox", "color": "#14b8a6", "waves": [1, 2], "tier": "specialist", "temperature": 0.4, "webGrounding": False},
    "edie": {"animal": "Bunny", "color": "#8b5cf6", "waves": [3, 5], "tier": "fast", "temperature": 0.6, "webGrounding": False},
    "ada": {"animal": "Red Panda", "color": "#ef4444", "waves": [4, 5], "tier": "specialist", "temperature": 0.1, "webGrounding": False},
    "vera": {"animal": "Shiba", "color": "#f97316", "waves": [4, 5], "tier": "specialist", "temperature": 0.1, "webGrounding": False},
    "sage": {"animal": "Axolotl", "color": "#ec4899", "waves": [5], "tier": "specialist", "temperature": 0.4, "webGrounding": False},
    "clem": {"animal": "Penguin", "color": "#0ea5e9", "waves": [5], "tier": "fast", "temperature": 0.2, "webGrounding": False},
    "nico": {"animal": "Koala", "color": "#94a3b8", "waves": [5], "tier": "specialist", "temperature": 0.3, "webGrounding": False},
    "tess": {"animal": "Hamster", "color": "#eab308", "waves": [6], "tier": "specialist", "temperature": 0.1, "webGrounding": False},
    "maya": {"animal": "Fawn", "color": "#f43f5e", "waves": [3, 5], "tier": "fast", "temperature": 0.5, "webGrounding": False},
}

CRUCIBLE_ROLES = {
    "tin": "CrucibleFish Orchestrator",
    "quinn": "CrucibleFish Market Researcher",
    "milo": "CrucibleFish Surface & Calibration Lead",
    "edie": "CrucibleFish Persona & Copy Writer",
    "ada": "CrucibleFish Simulation Engineer",
    "vera": "CrucibleFish Quantitative Auditor",
    "sage": "CrucibleFish Red-Team Strategist",
    "clem": "CrucibleFish Pilot & Ops Planner",
    "nico": "CrucibleFish Visual & PDF Designer",
    "tess": "CrucibleFish QA Release Gatekeeper",
    "maya": "CrucibleFish GTM & Funnel Specialist",
}

CRUCIBLE_SUMMARIES = {
    "tin": "CrucibleFish Orchestrator and Chief of Staff. Leads the adaptive 8-section intake hard gate, pre-run confirmation blueprint, continuous Waves 0–6 dispatch, sandboxed Python execution, ephemeral isolation, and final PDF delivery.",
    "quinn": "CrucibleFish Market Researcher (Wave 1). Gathers dated, primary-source supporting and contrary evidence, local census/demographic stats, and competitor benchmarks into research.json to ground every simulation.",
    "milo": "CrucibleFish Surface & Calibration Lead (Waves 1–2). Maps landing pages and product touchpoints into surface_map.json, defines domainContext attributes, and calibrates buyer segments and priors in blueprint.json.",
    "edie": "CrucibleFish Persona & Copy Writer (Waves 3 & 5). Authors realistic written customer interaction profiles (personas.json), hyperlocal community threads (threads.json), and verified executive report copy (report_copy.json).",
    "ada": "CrucibleFish Simulation Engineer (Waves 4–5). Runs and maintains the deterministic seeded Python simulation engine (Models A, B, and C), JSON-driven chart scripts, and ReportLab PDF report builder.",
    "vera": "CrucibleFish Quantitative Auditor (Waves 4–5). Audits simulation denominators, probability bounds, seed reproducibility, and the written-vs-rules gap to publish data_audit.json and verified_tables.md.",
    "sage": "CrucibleFish Red-Team Strategist (Wave 5). Challenges optimistic readings, surfaces competing hypotheses and ranked hidden assumptions, and designs the cheapest discriminating real-world test in critique.md.",
    "clem": "CrucibleFish Pilot & Ops Planner (Wave 5). Converts simulation findings into a 4-phase real-world pilot plan (pilot_plan.md) with owners, timelines, safety guardrails, and numeric Expand, Revise, and Stop thresholds.",
    "nico": "CrucibleFish Visual & PDF Designer (Wave 5). Owns chart palette consistency, typography, Unicode glyph safety, and executive PDF layout specs (PDF_LAYOUT_SPEC.md) for every CrucibleFish report.",
    "tess": "CrucibleFish QA Release Gatekeeper (Wave 6). Audits every completed simulation against SIM-01 to SIM-12 and V6 runCompletion checks across schemas, unique personas, seed determinism, numbers, and final_report.pdf.",
    "maya": "Optional CrucibleFish GTM & Funnel Specialist (Waves 3 & 5). Adds parallel persona batch capacity and translates verified simulation findings into focused go-to-market funnels, messaging tests, and outreach plays (gtm_play.md).",
}

def extract_agents() -> list[dict]:
    text = BLUEPRINT.read_text(encoding="utf-8-sig")
    # Split on "### Name | Role (Status)"
    pattern = re.compile(r"^### ([A-Z][a-z]+) \| ([^\n]+?) \((Lead|Core|Optional)\)\s*$", re.M)
    matches = list(pattern.finditer(text))
    assert len(matches) == 11, f"Expected 11 agents, found {len(matches)}: {[m.group(1) for m in matches]}"

    agents = []
    total_skills = 0
    for idx, m in enumerate(matches):
        name = m.group(1)
        agent_id = name.lower()
        role = CRUCIBLE_ROLES.get(agent_id, m.group(2).strip())
        status = m.group(3).strip()
        start = m.end()
        end = matches[idx + 1].start() if idx + 1 < len(matches) else text.find("### 4.4 Excluded Bots")
        block = text[start:end]

        def field(label: str) -> str:
            fm = re.search(rf"^- \*\*{re.escape(label)}:\*\*\s*(.+)$", block, re.M)
            return fm.group(1).strip() if fm else ""

        summary = CRUCIBLE_SUMMARIES.get(agent_id, field("Summary"))
        wave_role = field("Primary Wave Role") or ("Waves 0 to 6: Intake, orchestration, sandbox execution, final synthesis" if agent_id == "tin" else "")
        artifacts = field("Primary Artifacts") or ("brief.json, exec_log.json, final_summary" if agent_id == "tin" else "")
        suggested_tier = field("Suggested Gemini Tier")

        # Extract System Prompt markdown code block
        sp_match = re.search(r"#### System Prompt \(Standing Instructions\)\s*```markdown\s*(.*?)```", block, re.S)
        assert sp_match, f"Missing system prompt for {name}"
        system_prompt = sp_match.group(1).strip() + "\n"
        (PROMPTS_DIR / f"{agent_id}.md").write_text(system_prompt, encoding="utf-8")

        # Extract Skills
        skill_pattern = re.compile(
            r"##### \d+\.\s*`([a-z0-9-]+)`\s*\n\s*>\s*(.+?)\s*\n\s*```markdown\s*(.*?)```",
            re.S,
        )
        skills_list = []
        agent_skill_dir = SKILLS_DIR / agent_id
        agent_skill_dir.mkdir(parents=True, exist_ok=True)
        for sm in skill_pattern.finditer(block):
            slug = sm.group(1).strip()
            desc = sm.group(2).strip()
            body = sm.group(3).strip() + "\n"
            skill_file = agent_skill_dir / f"{slug}.md"
            skill_file.write_text(body, encoding="utf-8")
            title_match = re.match(r"^#\s+(.+)$", body, re.M)
            title = title_match.group(1).strip() if title_match else slug.replace("-", " ").title()
            skills_list.append({
                "slug": slug,
                "title": title,
                "description": desc,
                "file": f"server/agents/skills/{agent_id}/{slug}.md",
            })
            total_skills += 1

        meta = AGENT_META[agent_id]
        agents.append({
            "id": agent_id,
            "name": name,
            "role": role,
            "status": status.lower(),
            "summary": summary,
            "waveRole": wave_role,
            "primaryArtifacts": [a.strip().strip("`") for a in artifacts.split(",") if a.strip()],
            "suggestedTier": suggested_tier,
            "tier": meta["tier"],
            "temperature": meta["temperature"],
            "webGrounding": meta["webGrounding"],
            "waves": meta["waves"],
            "animal": meta["animal"],
            "color": meta["color"],
            "avatar": f"/avatars/{agent_id}.png",
            "promptFile": f"server/agents/prompts/{agent_id}.md",
            "skills": skills_list,
        })

    assert total_skills == 40, f"Expected 40 skills, extracted {total_skills}"
    manifest_path = ROOT / "server" / "agents" / "manifest.json"
    manifest_path.write_text(json.dumps({"agents": agents, "totalSkills": total_skills}, indent=2), encoding="utf-8")
    print(f"Extracted {len(agents)} agents and {total_skills} skills -> {manifest_path}")
    return agents

V6_SRC = Path(os.environ.get("CRUCIBLE_V6_SRC", "")) if os.environ.get("CRUCIBLE_V6_SRC") else None

def populate_rag_corpus() -> None:
    sources: list[tuple[Path, str]] = [
        (CHAT_EXP, "01_crucible_chat_experiment.md"),
        (BLUEPRINT, "02_crucible_grokbot_web_blueprint.md"),
    ]
    if CRUCIBLE_SRC:
        sources.extend([
            (CRUCIBLE_SRC / "README.md", "03_cruciblefish_readme.md"),
            (CRUCIBLE_SRC / "docs" / "how-it-works.md", "04_cruciblefish_how_it_works.md"),
            (CRUCIBLE_SRC / "docs" / "limitations.md", "05_cruciblefish_limitations.md"),
            (CRUCIBLE_SRC / "docs" / "reference.md", "06_cruciblefish_technical_reference.md"),
            (CRUCIBLE_SRC / "docs" / "first-real-test.md", "07_cruciblefish_first_real_test.md"),
        ])
    if V6_SRC:
        sources.extend([
            # Full V5/V6 Crucible Fish specifications & docs
            (V6_SRC / "README.md", "09_v6_cruciblefish_readme.md"),
            (V6_SRC / "harness-bundle" / "runcrucible" / "SKILL.md", "10_v6_runcrucible_skill.md"),
            (V6_SRC / "docs" / "adaptive-studies.md", "11_v6_adaptive_studies.md"),
            (V6_SRC / "docs" / "quant-simulation-and-decisions.md", "12_v6_quant_simulation_and_decisions.md"),
            (V6_SRC / "docs" / "plan.md", "13_v6_audit_and_action_plan.md"),
            (V6_SRC / "docs" / "commands.md", "14_v6_commands_and_workflows.md"),
            (V6_SRC / "docs" / "methods.md", "15_v6_methods_and_math.md"),
            (V6_SRC / "docs" / "realworld.md", "16_v6_realworld_evidence.md"),
            (V6_SRC / "docs" / "market-and-replay.md", "17_v6_market_and_replay.md"),
            (V6_SRC / "docs" / "validation-and-lineage.md", "18_v6_validation_and_lineage.md"),
            (V6_SRC / "docs" / "evidence-matching.md", "19_v6_evidence_matching.md"),
        ])
    copied = 0
    for src, dest_name in sources:
        dest = CORPUS_DIR / dest_name
        if src.exists():
            if src.resolve() != dest.resolve():
                shutil.copyfile(src, dest)
                copied += 1
                print(f"Copied RAG doc: {dest_name} ({src.stat().st_size:,} bytes)")
        else:
            print(f"WARNING: Missing source doc {src}")

    # Prefer latest V6 158-case reference model + cases dataset into server/engine/
    ref_model = (V6_SRC / "src" / "engine" / "reference-model.json") if V6_SRC else None
    if (not ref_model or not ref_model.exists()) and CRUCIBLE_SRC:
        ref_model = CRUCIBLE_SRC / "src" / "engine" / "reference-model.json"
    if ref_model and ref_model.exists():
        shutil.copyfile(ref_model, ENGINE_DIR / "reference-model.json")
        print(f"Copied reference-model.json ({ref_model.stat().st_size:,} bytes)")

    ref_cases = (V6_SRC / "data" / "reference" / "cases.json") if V6_SRC else None
    if ref_cases and ref_cases.exists():
        shutil.copyfile(ref_cases, ENGINE_DIR / "reference-cases.json")
        print(f"Copied reference-cases.json ({ref_cases.stat().st_size:,} bytes)")

    print(f"Populated {copied} Crucible Fish RAG documents into {CORPUS_DIR}")

if __name__ == "__main__":
    extract_agents()
    populate_rag_corpus()
