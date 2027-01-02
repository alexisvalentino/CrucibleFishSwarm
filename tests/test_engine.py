"""Automated Python regression suite for CrucibleFishSwarm engine fixes (T4, T7–T13, Crash #1 & #2)."""
from __future__ import annotations

import json
import sys
import tempfile
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ENGINE_DIR = ROOT / "server" / "engine"
if str(ENGINE_DIR) not in sys.path:
    sys.path.insert(0, str(ENGINE_DIR))

import crucible_audit as audit_mod
import crucible_bayesian as bayesian_mod
import crucible_charts as charts_mod
import crucible_common as common
import crucible_journey as journey
import crucible_pdf as pdf_mod
import crucible_simulate as sim


class TestFrictionAndWtp(unittest.TestCase):
    def test_word_boundary_friction_avoids_substring_false_positives(self) -> None:
        # Previously "rate" matched "strategy", "fee" matched "feedback", "app" matched "appliance"
        self.assertNotEqual(common.classify_friction_theme("Unclear onboarding strategy for enterprise teams"), "Pricing & Value vs. Alternatives")
        self.assertNotEqual(common.classify_friction_theme("No fast feedback loop on task completion"), "Pricing & Value vs. Alternatives")
        self.assertNotEqual(common.classify_friction_theme("Appliance warranty coverage was unclear"), "Onboarding, UX & Interface")
        self.assertEqual(common.classify_friction_theme("Monthly subscription fee feels overpriced for solo users"), "Pricing & Value vs. Alternatives")
        self.assertEqual(common.classify_friction_theme("Needs SOC2 compliance and SSO before IT approval"), "Access, Compliance & Setup")

    def test_fulfillment_delivery_live_support_friction_theme_domain_agnostic(self) -> None:
        # [D] Operational handoff, delivery, and live support complaints across domains
        self.assertEqual(
            common.classify_friction_theme("Preview mode lacks live booking handoff and human dispatcher"),
            "Fulfillment, Delivery & Live Support",
        )
        self.assertEqual(
            common.classify_friction_theme("No live human support escalation or onboarding handoff"),
            "Fulfillment, Delivery & Live Support",
        )
        self.assertEqual(
            common.classify_friction_theme("No order tracking or delivery handoff"),
            "Fulfillment, Delivery & Live Support",
        )
        # Ensure existing themes remain intact without false collisions
        self.assertEqual(
            common.classify_friction_theme("Unclear onboarding strategy for enterprise teams"),
            "Onboarding, UX & Interface",
        )
        self.assertEqual(
            common.classify_friction_theme("Booking fee is too expensive compared to rivals"),
            "Pricing & Value vs. Alternatives",
        )
        self.assertEqual(
            common.classify_friction_theme("Users bypass the app for direct booking with providers"),
            "Repeat Usage & Retention",
        )

    def test_wtp_summary_computes_distribution_and_price_coverage(self) -> None:
        personas = [
            {"archetype": "HAIR_ON_FIRE_POWER_USER", "willingnessToPayMonthlyUsdDay14": 30, "willingnessToPayMonthlyUsdDay30": 40},
            {"archetype": "PRAGMATIC_URBAN_MAINSTREAM", "willingnessToPayMonthlyUsdDay14": 15, "willingnessToPayMonthlyUsdDay30": 20},
            {"archetype": "PRICE_SENSITIVE_FREE_RIDER", "willingnessToPayMonthlyUsdDay14": 0, "willingnessToPayMonthlyUsdDay30": 0},
            {"archetype": "SKEPTICAL_INCUMBENT_LOYALIST", "willingnessToPayMonthlyUsdDay14": 10, "willingnessToPayMonthlyUsdDay30": 10},
        ]
        summary = common.compute_wtp_summary(personas, proposed_monthly_usd=20.0)
        self.assertEqual(summary["count"], 4)
        self.assertEqual(summary["zeroWtpCount"], 1)
        self.assertEqual(summary["willingAtOrAbovePriceCount"], 2)
        self.assertAlmostEqual(summary["willingAtOrAbovePriceShare"], 0.5, places=4)
        self.assertAlmostEqual(summary["day30P50"], 15.0, places=2)

    def test_bool_values_ignored_in_wtp_and_blueprint_calibration(self) -> None:
        personas = [
            {"archetype": "POWER", "willingnessToPayMonthlyUsdDay14": True, "willingnessToPayMonthlyUsdDay30": True},
            {"archetype": "POWER", "willingnessToPayMonthlyUsdDay14": 25, "willingnessToPayMonthlyUsdDay30": 30},
        ]
        summary = common.compute_wtp_summary(personas, proposed_monthly_usd=True)  # type: ignore[arg-type]
        self.assertEqual(summary["count"], 1)
        self.assertIsNone(summary["proposedMonthlyUsd"])
        self.assertAlmostEqual(summary["day30P50"], 30.0, places=2)

        brief = {"customSegmentWeights": {"Power User": True, "Core Urban": 0.5}}
        blueprint = {"transitionAdjustments": {"aware": True, "try": 0.3}}
        weights, adj, _ = sim._extract_blueprint_calibration(brief, blueprint)
        self.assertEqual(weights, {"Core Urban": 0.5})
        self.assertEqual(adj, {"try": 0.3})


class TestSimulationEngine(unittest.TestCase):
    def test_blueprint_calibration_wiring_and_bounds(self) -> None:
        brief = {"coding": {"buyer": "consumer", "frequency": "weekly", "pricing": {"model": "subscription", "amount": 15}}}
        blueprint = {
            "prioritySegments": [
                {"name": "High-Urgency Power Users", "share": 0.7, "painTrigger": "daily workflow", "switchingBarrier": "low"},
                {"name": "Budget Explorers", "share": 0.3, "painTrigger": "cost", "switchingBarrier": "price"},
            ],
            "transitionAdjustments": {"aware": 2.5, "try": -1.5, "adopt": 0.4, "churn": -0.2},
        }
        weights, adj, meta = sim._extract_blueprint_calibration(brief, blueprint)
        self.assertTrue(meta["applied"])
        self.assertIsNotNone(weights)
        self.assertEqual(len(adj), 3)  # capped at max 3 transitions
        self.assertLessEqual(adj["aware"], 0.75)
        self.assertGreaterEqual(adj["try"], -0.75)

        r_base = sim.simulate_once(brief["coding"], 42, n_profiles=200, days=30)
        r_cal = sim.simulate_once(brief["coding"], 42, n_profiles=200, days=30, custom_weights=weights, blueprint_adjust=adj)
        self.assertNotEqual(r_base["day30"], r_cal["day30"])
        self.assertNotIn("finalActiveMask", r_cal)

    def test_blueprint_segment_mapping_avoids_pro_substring_collision(self) -> None:
        # [A] Words containing "pro" ("Property", "properties", "protocol", "Professionals")
        # must NOT collapse segments into Power User (68%); they map to Core Urban instead.
        brief = {"coding": {"buyer": "consumer", "frequency": "weekly", "pricing": {"model": "subscription", "amount": 15}}}
        blueprint_generic = {
            "prioritySegments": [
                {"name": "Property Management Office", "share": 0.35, "painTrigger": "multi-unit properties coordination", "switchingBarrier": "existing protocol"},
                {"name": "Busy Professionals", "share": 0.40, "painTrigger": "daily schedule", "switchingBarrier": "value comparison"},
                {"name": "Routine Buyers", "share": 0.25, "painTrigger": "cost tracking", "switchingBarrier": "protocol review"},
            ]
        }
        w_gen, _, meta_gen = sim._extract_blueprint_calibration(brief, blueprint_generic)
        self.assertTrue(meta_gen["applied"])
        self.assertIsNotNone(w_gen)
        # Power User gets 0% of mapped segments -> 40% baseline blend = 0.08 (nowhere near 0.68)
        self.assertAlmostEqual(w_gen["Power User"], 0.08, places=4)
        self.assertAlmostEqual(w_gen["Core Urban"], 0.72, places=4)

        # Explicit Power User phrase OR explicit archetype field DOES weight Power User
        blueprint_explicit = {
            "prioritySegments": [
                {"name": "High-Urgency Power Users", "share": 0.50, "painTrigger": "acute pain", "switchingBarrier": "low"},
                {"name": "Property Ops Leads", "archetype": "Power User", "share": 0.30, "painTrigger": "workflow", "switchingBarrier": "protocol"},
                {"name": "Price-Sensitive Explorers", "share": 0.20, "painTrigger": "budget-conscious", "switchingBarrier": "price"},
            ]
        }
        w_exp, _, _ = sim._extract_blueprint_calibration(brief, blueprint_explicit)
        self.assertIsNotNone(w_exp)
        self.assertAlmostEqual(w_exp["Power User"], round(0.60 * 0.80 + 0.40 * 0.20, 4), places=4)
        self.assertAlmostEqual(w_exp["Budget"], round(0.60 * 0.20 + 0.40 * 0.25, 4), places=4)

    def test_defaulted_zero_pricing_exclusion_and_fractional_price_sweep_labels(self) -> None:
        # [C] Fractional price sweep formatting: 2.5 and 7.5 must format as "USD 2.50" / "USD 7.50", never "USD 2" / "USD 8"
        coding_paid = {
            "buyer": "consumer",
            "frequency": "weekly",
            "currency": "USD",
            "pricing": {"model": "subscription", "amount": 10},
        }
        sweep = sim.compute_price_sweep(coding_paid, 42, 100, 14, False)
        by_val = {r["value"]: r["label"] for r in sweep}
        self.assertEqual(by_val.get(2.5), "USD 2.50")
        self.assertEqual(by_val.get(7.5), "USD 7.50")
        self.assertEqual(by_val.get(10.0), "USD 10")
        self.assertNotIn("USD 2", by_val.values())
        self.assertNotIn("USD 8", by_val.values())

        # [C] Subscription amount=0 + disclosedDefaults("Market & Pricing (explicit NA/default)")
        # sets excludePricing=True, yields paying==0, returns empty priceSweep, omits "Free Entry Tier"
        old_sim_dir = sim.RUN_DIR
        old_audit_dir = audit_mod.RUN_DIR
        try:
            with tempfile.TemporaryDirectory() as td:
                td_path = Path(td)
                brief = {
                    "ideaName": "DefaultedPricingCheck",
                    "region": "United States",
                    "days": 30,
                    "rulesProfiles": 120,
                    "profileSize": 200,
                    "seed": 4242,
                    "disclosedDefaults": ["Market & Pricing (explicit NA/default)"],
                    "coding": {
                        "buyer": "consumer",
                        "frequency": "daily",
                        "pain": "high",
                        "currency": "USD",
                        "pricing": {"model": "subscription", "amount": 0},
                    },
                }
                (td_path / "brief.json").write_text(json.dumps(brief), encoding="utf-8")
                personas = [
                    {
                        "id": 1,
                        "name": "Alex Rivera",
                        "age": 31,
                        "occupation": "Ops Manager",
                        "locationCity": "Austin",
                        "archetype": "HAIR_ON_FIRE_POWER_USER",
                        "round1Day1Action": "ADOPT_AND_EVANGELIZE",
                        "round2Day14Action": "ADOPT_AND_EVANGELIZE",
                        "round3Day30Action": "ADOPT_AND_EVANGELIZE",
                        "finalLifecycleStatus": "FREE_ACTIVE_DATA_CONTRIBUTOR",
                        "mostHatedFeature": "Preview mode lacks live booking handoff and human dispatcher",
                        "willingnessToPayMonthlyUsdDay14": 10,
                        "willingnessToPayMonthlyUsdDay30": 15,
                    },
                    {
                        "id": 2,
                        "name": "Sam Patel",
                        "age": 28,
                        "occupation": "Analyst",
                        "locationCity": "Chicago",
                        "archetype": "PRICE_SENSITIVE_FREE_RIDER",
                        "round1Day1Action": "BOUNCE_IMMEDIATELY",
                        "round2Day14Action": "BOUNCE_IMMEDIATELY",
                        "round3Day30Action": "BOUNCE_IMMEDIATELY",
                        "finalLifecycleStatus": "CHURNED_PERMANENTLY",
                        "mostHatedFeature": "No order tracking or delivery handoff",
                        "willingnessToPayMonthlyUsdDay14": 0,
                        "willingnessToPayMonthlyUsdDay30": 0,
                    },
                ]
                (td_path / "personas.json").write_text(json.dumps(personas), encoding="utf-8")

                sim.RUN_DIR = td_path
                audit_mod.RUN_DIR = td_path
                sim.main()
                sim_out = json.loads((td_path / "sim_results.json").read_text(encoding="utf-8"))
                self.assertTrue(sim_out["excludePricing"])
                self.assertIsNone(sim_out["proposedMonthlyUsd"])
                self.assertEqual(sim_out["priceSweep"], [])
                self.assertEqual(sim_out["modelA"]["funnelReach"]["paying"], 0.0)
                self.assertEqual(sim_out["modelA"]["behaviorSummary"]["payingPct"], 0.0)
                self.assertTrue(all(d["counts"]["paying"] == 0.0 for d in sim_out["modelA"]["daily"]))
                lever_names = [lv["lever"] for lv in sim_out["modelA"]["leverSweep"]]
                self.assertNotIn("Free Entry Tier", lever_names)

                # Audit SIM-02B enforces is_free=True when pricing is excluded/defaulted, and frictionThemes picks up [D]
                audit_mod.main()
                audit_out = json.loads((td_path / "data_audit.json").read_text(encoding="utf-8"))
                sim02b = next(c for c in audit_out["checks"] if c["id"] == "SIM-02B")
                self.assertTrue(sim02b["passed"])
                self.assertIn("is_free=True", sim02b["detail"])
                themes = {t["theme"]: t["count"] for t in audit_out["writtenSummary"]["frictionThemes"]}
                self.assertEqual(themes.get("Fulfillment, Delivery & Live Support"), 2)

                # Explicit $0 without disclosedDefaults also yields paying == 0 cleanly
                res_explicit_zero = sim.simulate_once(brief["coding"], 4242, n_profiles=200, days=30, exclude_pricing=False)
                self.assertEqual(res_explicit_zero["finalCounts"]["paying"], 0)
                self.assertEqual(res_explicit_zero["reach"]["paying"], 0.0)
        finally:
            sim.RUN_DIR = old_sim_dir
            audit_mod.RUN_DIR = old_audit_dir

    def test_calibrated_monte_carlo_and_price_sweep_follow_blueprint(self) -> None:
        coding = {
            "buyer": "consumer",
            "frequency": "weekly",
            "pain": "medium",
            "currency": "USD",
            "pricing": {"model": "subscription", "amount": 10},
        }
        weights = {"Power User": 0.85, "Core Urban": 0.05, "Budget": 0.05, "Late Majority": 0.05}
        adj = {"aware": 0.65, "try": 0.65, "adopt": 0.65}

        mc_base = sim.run_monte_carlo_40(coding, 30)
        mc_cal = sim.run_monte_carlo_40(coding, 30, custom_weights=weights, blueprint_adjust=adj)
        self.assertGreater(mc_cal["p50"], mc_base["p50"] + 0.05)

        ps_base = sim.compute_price_sweep(coding, 42, 200, 30, False)
        ps_cal = sim.compute_price_sweep(coding, 42, 200, 30, False, custom_weights=weights, blueprint_adjust=adj)
        cur_base = next(r for r in ps_base if r["isCurrent"])
        cur_cal = next(r for r in ps_cal if r["isCurrent"])
        self.assertGreater(cur_cal["activeShare"], cur_base["activeShare"] + 0.05)

        # Verify calibrated 12-seed median aligns closely with calibrated Monte Carlo and priceSweep[current]
        runs_cal = [
            sim.simulate_once(coding, (42 + i * 0x9E3779B9) & 0xFFFFFFFF, n_profiles=200, days=30, custom_weights=weights, blueprint_adjust=adj)["day30"]
            for i in range(12)
        ]
        model_a_p50 = sorted(runs_cal)[5]
        self.assertLess(abs(mc_cal["p50"] - model_a_p50), 0.06)
        self.assertLess(abs(cur_cal["activeShare"] - model_a_p50), 0.06)

    def test_partial_custom_segment_weights_share_consistency(self) -> None:
        partial = {"Power User": 0.80}
        shares = sim._resolve_segment_shares(partial)
        expected_total = 0.30 + 0.80 + 0.25 + 0.25
        self.assertAlmostEqual(sum(shares.values()), 1.0, places=6)
        self.assertAlmostEqual(shares["Power User"], 0.80 / expected_total, places=6)
        self.assertAlmostEqual(shares["Core Urban"], 0.30 / expected_total, places=6)

        profs, _ = sim.generate_profiles(4000, sim.mulberry32(99), custom_weights=partial)
        emp_pu = sum(1 for p in profs if p["segment"] == "Power User") / len(profs)
        self.assertLess(abs(emp_pu - shares["Power User"]), 0.03)

    def test_partial_surface_id_fallback_preserves_unmapped_items(self) -> None:
        brief = {
            "ideaName": "PartialSurfaceApp",
            "region": "United Kingdom",
            "days": 30,
            "coding": {"buyer": "consumer", "frequency": "weekly", "pricing": {"model": "subscription", "amount": 10}},
        }
        blueprint = {
            "journeyPlan": {
                "entry": "n0",
                "stages": {"landed": "n1", "engaged": "n2", "submitted": "n3", "returned": "n4"},
                "nodes": [
                    {"id": "n0", "edges": [{"to": "n1", "probability": 0.8}]},
                    {"id": "n1", "surfaceId": "S01", "edges": [{"to": "n2", "probability": 0.6}]},
                    {"id": "n2", "surfaceId": "C01", "edges": [{"to": "n3", "probability": 0.5}]},
                    {"id": "n3", "surfaceId": "F01", "edges": [{"to": "n4", "probability": 0.4}]},
                    {"id": "n4", "edges": []},
                ],
            }
        }
        surface_map = {
            "segments": [
                {"id": "S01", "title": "Hero"},
                {"id": "S02", "title": "Trust Proof"},
                {"id": "S03", "title": "Pricing"},
            ],
            "clickableElements": [
                {"id": "C01", "label": "Start Now", "segmentId": "S01", "type": "cta"},
                {"id": "C02", "label": "See Reviews", "segmentId": "S02", "type": "secondary_cta"},
            ],
            "features": [
                {"id": "F01", "name": "Instant Quote", "segmentId": "S01", "category": "core"},
                {"id": "F02", "name": "Verified Badge", "segmentId": "S02", "category": "trust"},
            ],
        }
        res, _ = sim.run_model_b_adaptive_journey(brief, surface_map, 42, 400, blueprint)
        self.assertEqual({x["id"] for x in res["surfaceSegmentReads"]}, {"S01", "S02", "S03"})
        self.assertEqual({x["id"] for x in res["surfaceClicks"]}, {"C01", "C02"})
        self.assertEqual({x["id"] for x in res["featureUsage"]}, {"F01", "F02"})

    def test_competing_risks_under_extreme_logits(self) -> None:
        coding = {"buyer": "consumer", "frequency": "daily", "pain": "high", "pricing": {"model": "free", "amount": 0}}
        res = sim.simulate_once(coding, 7, n_profiles=200, days=10, rate_shift={"adopt": 8.0, "dropTrial": 8.0})
        # With competing-risks normalization, dropTrial should still occur instead of being clipped to 0
        self.assertGreater(res["finalCounts"]["stopped"] + res["finalCounts"]["left"], 0)

    def test_custom_horizon_7_days_omits_day14(self) -> None:
        coding = {"buyer": "consumer", "frequency": "weekly", "pricing": {"model": "subscription", "amount": 10}}
        res = sim.simulate_once(coding, 123, n_profiles=100, days=7)
        self.assertIsNone(res["day14"])
        self.assertEqual(len(res["daily"]), 7)

    def test_journey_dag_validation_and_location_allocation(self) -> None:
        import numpy as np

        locs = journey.allocate_locations(["London", "Manchester", "Bristol"], {"London": 5, "Manchester": 3, "Bristol": 2}, 400, np.random.default_rng(1))
        self.assertEqual(len(locs), 400)
        self.assertEqual(int((locs == "London").sum()), 200)
        self.assertEqual(int((locs == "Manchester").sum()), 120)
        self.assertEqual(int((locs == "Bristol").sum()), 80)

        cyclic_plan = {
            "entry": "a",
            "stages": {"landed": "a", "engaged": "b", "submitted": "c", "returned": "d"},
            "nodes": [
                {"id": "a", "edges": [{"to": "b", "probability": 0.8}]},
                {"id": "b", "edges": [{"to": "c", "probability": 0.5}]},
                {"id": "c", "edges": [{"to": "d", "probability": 0.5}]},
                {"id": "d", "edges": [{"to": "a", "probability": 0.2}]},
            ],
        }
        with self.assertRaises(ValueError):
            journey.plan_order(cyclic_plan)

    def test_journey_validation_guards_and_float_delay(self) -> None:
        import numpy as np

        def valid_plan():
            return {
                "entry": "e",
                "stages": {"landed": "a", "engaged": "b", "submitted": "c", "returned": "d"},
                "nodes": [
                    {"id": "e", "edges": [{"to": "a", "probability": 1.0, "delayDays": 0}]},
                    {"id": "a", "edges": [{"to": "b", "probability": 1.0, "delayDays": 1.5}]},
                    {"id": "b", "edges": [{"to": "c", "probability": 1.0, "delayDays": 1.5}]},
                    {"id": "c", "edges": [{"to": "d", "probability": 1.0, "delayDays": 0}]},
                    {"id": "d", "edges": []},
                ],
            }

        # 1. Invalid traitModifier key raises ValueError
        bad_trait = valid_plan()
        bad_trait["nodes"][1]["edges"][0]["traitModifiers"] = {"unknownTrait": 0.5}
        with self.assertRaises(ValueError):
            journey.plan_order(bad_trait)

        # 2. Non-positive attribute weights raise ValueError
        bad_attr = valid_plan()
        bad_attr["attributes"] = {"tier": {"free": 0.0, "pro": 1.0}}
        with self.assertRaises(ValueError):
            journey.plan_order(bad_attr)
        bad_attr["attributes"] = {"tier": {"free": -1.0, "pro": 2.0}}
        with self.assertRaises(ValueError):
            journey.plan_order(bad_attr)

        # 3. Non-monotonic stage ordering raises ValueError
        bad_order = valid_plan()
        bad_order["stages"] = {"landed": "b", "engaged": "a", "submitted": "c", "returned": "d"}
        with self.assertRaises(ValueError):
            journey.plan_order(bad_order)

        # 4. All-zero / negative locationWeights falls back cleanly to uniform allocation
        locs_zero = journey.allocate_locations(["A", "B"], {"A": 0, "B": -5}, 200, np.random.default_rng(7))
        self.assertEqual(int((locs_zero == "A").sum()), 100)
        self.assertEqual(int((locs_zero == "B").sum()), 100)

        # 5. Missing multiplier in modifier raises ValueError
        plan = valid_plan()
        order = journey.plan_order(plan)
        with self.assertRaises(ValueError):
            journey.execute(plan, order, 1, 50, 10, ["A"], {"A": 1}, {}, modifier={"stage": "engaged"})

        # 6. Float delayDays preserved (1.5 + 1.5 = 3.0 exceeds days=2, whereas int truncation 1 + 1 = 2 would falsely pass)
        visits_2, _, _ = journey.execute(plan, order, 1, 50, 2, ["A"], {"A": 1}, {})
        visits_3, _, _ = journey.execute(plan, order, 1, 50, 3, ["A"], {"A": 1}, {})
        self.assertEqual(int(visits_2["c"].sum()), 0)
        self.assertEqual(int(visits_3["c"].sum()), 50)

    def test_model_b_fallback_populates_surface_and_feature_telemetry(self) -> None:
        brief = {
            "ideaName": "TestApp",
            "region": "United Kingdom",
            "customLocations": ["London", "Manchester"],
            "days": 30,
            "coding": {"buyer": "consumer", "frequency": "weekly", "pricing": {"model": "subscription", "amount": 12}},
        }
        result, _ = sim.run_model_b_adaptive_journey(brief, {}, 42, 400, {})
        self.assertGreaterEqual(len(result["featureUsage"]), 3)
        self.assertGreaterEqual(len(result["surfaceSegmentReads"]), 3)
        self.assertGreaterEqual(len(result["surfaceClicks"]), 3)
        self.assertEqual(sum(r["population"] for r in result["locationBreakdowns"]), 400)


class TestModelCAndPdfRegression(unittest.TestCase):
    def test_reference_cases_clean_and_validation_suite_no_index_error(self) -> None:
        cases = json.loads((ENGINE_DIR / "reference-cases.json").read_text(encoding="utf-8-sig"))
        blind = [c for c in cases if c.get("codingBasis") == "blind_curated"]
        vertex = [c for c in cases if "vertexaisearch.cloud.google.com" in str((c.get("outcomeSource") or {}).get("url", ""))]
        self.assertEqual(len(cases), 711)
        self.assertEqual(len(blind), 158)
        self.assertEqual(len(vertex), 0)

        # Geo alias check (T12)
        self.assertEqual(sim._geo_similarity("Metro Manila", "Philippines"), 1.0)
        self.assertEqual(sim._geo_similarity("NYC", "United States"), 1.0)

        # Crash #1 regression: compute_validation_suite must succeed cleanly on blind_curated subset
        old_run_dir = sim.RUN_DIR
        try:
            with tempfile.TemporaryDirectory() as td:
                td_path = Path(td)
                (td_path / "reference-model.json").write_text((ENGINE_DIR / "reference-model.json").read_text(encoding="utf-8"), encoding="utf-8")
                (td_path / "reference-cases.json").write_text((ENGINE_DIR / "reference-cases.json").read_text(encoding="utf-8"), encoding="utf-8")
                sim.RUN_DIR = td_path
                coding = {"buyer": "consumer", "frequency": "weekly", "pain": "high", "pricing": {"model": "subscription", "amount": 15}}
                vs = sim.compute_validation_suite(coding)
                self.assertIsNotNone(vs)
                self.assertEqual(len(vs["pcaMap"]["points"]), 158)
                mc = sim.run_model_c_reference_check(coding, "Metro Manila", {"ideaName": "FixHome", "coreOffer": "home repair cleaning plumber"})
                self.assertIsNotNone(mc)
                self.assertEqual(mc["fittedCases"], 158)
                self.assertEqual(mc["analogCases"], 711)
                self.assertEqual(mc["cases"], 711)
                self.assertGreaterEqual(mc["validationScope"]["eligible"], 2)
                mc_us = sim.run_model_c_reference_check(coding, "NYC", {"ideaName": "FixHome", "coreOffer": "home repair cleaning plumber"})
                self.assertGreaterEqual(mc_us["validationScope"]["eligible"], 50)
        finally:
            sim.RUN_DIR = old_run_dir

    def test_model_c_sparse_regularization_and_fallbacks(self) -> None:
        md = json.loads((ENGINE_DIR / "reference-model.json").read_text(encoding="utf-8"))
        feats = md["features"]
        raw = {f: md["w"][i] / md["sd"][i] for i, f in enumerate(feats)}
        self.assertLess(abs(raw["channel=paid"]), 1.0)
        self.assertLess(abs(raw["subsidy"]), 1.0)
        self.assertGreater(raw["unitEconomics"], raw["channel=paid"])
        self.assertGreater(raw["pain"], raw["channel=paid"])
        self.assertGreaterEqual(md["heldOutAuc"], 0.69)
        self.assertLess(md["heldOutBrier"], 0.225)
        band_rates = [b["good"] / b["cases"] for b in md["bands"]]
        self.assertTrue(band_rates[0] < band_rates[1] < band_rates[2])

        # Missing reference-cases.json still returns a valid modelC dict instead of None
        old_run_dir = sim.RUN_DIR
        try:
            with tempfile.TemporaryDirectory() as td:
                td_path = Path(td)
                (td_path / "reference-model.json").write_text((ENGINE_DIR / "reference-model.json").read_text(encoding="utf-8"), encoding="utf-8")
                sim.RUN_DIR = td_path
                coding = {"buyer": "consumer", "frequency": "weekly", "pain": "high", "pricing": {"model": "subscription", "amount": 15}}
                # Missing reference-cases.json still returns a valid modelC dict instead of None
                mc = sim.run_model_c_reference_check(coding, "Global", {"ideaName": "NoCases"})
                self.assertIsNotNone(mc)
                self.assertEqual(mc["analogs"], [])
                self.assertEqual(len(mc["bootstrap90"]), 2)

                # Fewer than 20 blind_curated cases falls back to all loaded cases (matching compute_validation_suite)
                cases_all = json.loads((ENGINE_DIR / "reference-cases.json").read_text(encoding="utf-8-sig"))
                small_subset = [{**c, "codingBasis": "expanded_analog"} for c in cases_all[:40]]
                (td_path / "reference-cases.json").write_text(json.dumps(small_subset), encoding="utf-8")
                mc_fb = sim.run_model_c_reference_check(coding, "Global", {"ideaName": "FallbackCases"})
                self.assertIsNotNone(mc_fb)
                self.assertEqual(mc_fb["fittedCases"], 40)
                self.assertEqual(mc_fb["analogCases"], 40)
        finally:
            sim.RUN_DIR = old_run_dir

    def test_empty_personas_audit_and_days_14_no_duplicate_and_158_labeling(self) -> None:
        old_sim_dir = sim.RUN_DIR
        old_audit_dir = audit_mod.RUN_DIR
        old_charts_dir = charts_mod.RUN_DIR
        old_charts_out = charts_mod.CHARTS_DIR
        old_pdf_dir = pdf_mod.RUN_DIR
        try:
            with tempfile.TemporaryDirectory() as td:
                td_path = Path(td)
                (td_path / "reference-model.json").write_text((ENGINE_DIR / "reference-model.json").read_text(encoding="utf-8"), encoding="utf-8")
                (td_path / "reference-cases.json").write_text((ENGINE_DIR / "reference-cases.json").read_text(encoding="utf-8"), encoding="utf-8")
                brief = {
                    "ideaName": "Day14Smoke",
                    "region": "United States",
                    "days": 14,
                    "rulesProfiles": 100,
                    "profileSize": 200,
                    "seed": 12345,
                    "coding": {"buyer": "consumer", "frequency": "weekly", "pain": "high", "pricing": {"model": "subscription", "amount": 15}},
                    "abTest": {
                        "enabled": True,
                        "name": "Warm Channel Test",
                        "variantALabel": "Baseline",
                        "variantBLabel": "Warm",
                        "variantBOverrides": {"channel": "warm"},
                    },
                }
                (td_path / "brief.json").write_text(json.dumps(brief), encoding="utf-8")
                (td_path / "personas.json").write_text("[]", encoding="utf-8")

                sim.RUN_DIR = td_path
                audit_mod.RUN_DIR = td_path
                charts_mod.RUN_DIR = td_path
                charts_mod.CHARTS_DIR = td_path / "charts"
                charts_mod.CHARTS_DIR.mkdir(parents=True, exist_ok=True)
                pdf_mod.RUN_DIR = td_path

                sim.main()
                sim_out = json.loads((td_path / "sim_results.json").read_text(encoding="utf-8"))
                self.assertEqual(sim_out["modelC"]["cases"], 711)
                self.assertEqual(sim_out["modelC"]["analogCases"], 711)
                self.assertEqual(sim_out["modelC"]["fittedCases"], 158)
                self.assertIsNotNone(sim_out["modelA"]["day14P90"])

                # Audit must succeed on empty personas.json without TypeError
                audit_mod.main()
                tables_md = (td_path / "verified_tables.md").read_text(encoding="utf-8")
                self.assertIn("Gap vs Rules: N/A", tables_md)
                # No duplicate Rules Day-14 row when horizon == 14
                self.assertEqual(tables_md.count("Rules Day-14 Active (P50)"), 1)
                # No duplicate Day-14 column in A/B table when horizon == 14
                self.assertNotIn("| Variant | Day-14 P50 | Day-14 P50 |", tables_md)
                # 158 blind-coded fitted count vs 711 analog corpus clearly labeled
                self.assertIn("158-Case Blind-Coded Historical Check", tables_md)
                self.assertIn("711-launch analog corpus", tables_md)

                # Charts & PDFs must render cleanly on days=14 + empty personas
                charts_mod.main()
                self.assertTrue((charts_mod.CHARTS_DIR / "case_map.png").exists())
                self.assertTrue((charts_mod.CHARTS_DIR / "ab_comparison.png").exists())
                pdf_mod.main()
                self.assertTrue((td_path / "Day14Smoke_Brief_Report.pdf").exists())
                self.assertTrue((td_path / "Day14Smoke_Full_Simulation_Report.pdf").exists())

                # Also verify days < 14 sets day14P10/P50/P90 all to None
                brief_7 = {**brief, "days": 7, "abTest": {"enabled": False}}
                (td_path / "brief.json").write_text(json.dumps(brief_7), encoding="utf-8")
                sim.main()
                sim_7 = json.loads((td_path / "sim_results.json").read_text(encoding="utf-8"))
                self.assertIsNone(sim_7["modelA"]["day14P10"])
                self.assertIsNone(sim_7["modelA"]["day14P50"])
                self.assertIsNone(sim_7["modelA"]["day14P90"])
                self.assertTrue(all(r["day14"] is None for r in sim_7["modelA"]["perSeed"]))
        finally:
            sim.RUN_DIR = old_sim_dir
            audit_mod.RUN_DIR = old_audit_dir
            charts_mod.RUN_DIR = old_charts_dir
            charts_mod.CHARTS_DIR = old_charts_out
            pdf_mod.RUN_DIR = old_pdf_dir

    def test_pdf_two_views_behavior_card_no_name_error(self) -> None:
        # Crash #2 regression: two_views_behavior_card must not reference undefined `sim`
        f_reg, f_bold, f_mono = pdf_mod.register_unicode_fonts()
        st = pdf_mod.make_styles(f_reg, f_bold, f_mono)
        ma = {
            "horizonDays": 7,
            "day14P50": None,
            "day30P50": 0.18,
            "assumptionRange": [0.10, 0.28],
            "behaviorSummary": {"reachedShare": 0.65, "triedAmongReached": 0.40, "stoppedAmongTried": 0.30},
        }
        mb = {"primaryCounts": {"population": 400, "landed": 250, "engaged": 140, "submitted": 60, "returned": 25}}
        tbl = pdf_mod.two_views_behavior_card(ma, mb, False, st, f_bold)
        self.assertIsNotNone(tbl)

    def test_curated_analogs_match_true_niche_not_generic_ai_collision(self) -> None:
        # Regression: an AI Home-Care Concierge must match home-services peers (e.g. Kaodim, Homejoy),
        # NOT unrelated AI hardware cameras, pet apps, medical clinics, or B2B Zoom.
        old_run_dir = sim.RUN_DIR
        try:
            sim.RUN_DIR = ENGINE_DIR
            coding = {
                "buyer": "consumer",
                "frequency": "weekly",
                "pain": "medium",
                "unitEconomics": "thin",
                "competition": "weak",
                "regulation": "none",
                "trustKinds": ["home"],
                "pricing": {"model": "subscription", "amount": 0},
            }
            brief = {
                "ideaName": "Ask Jojo",
                "coreOffer": "Customer support bot proposed product (Concepcion Home-Care AI Concierge) for existing home appliance customers in Metro Manila, test it",
                "region": "metro manila",
                "websiteSnapshot": {
                    "title": "ASK JOJO — Home Care Concierge",
                    "headings": ["Something in your home needs fixing"],
                    "extractedText": "Carrier, Condura, Kelvinator, and Toshiba home appliances, weigh fixes and quotes, choose vetted technicians and service providers.",
                },
            }
            mc = sim.run_model_c_reference_check(coding, "metro manila", brief)
            self.assertIsNotNone(mc)
            top5 = mc["analogs"]
            self.assertEqual(len(top5), 5)
            bad_domains = {"hardware-iot", "pet-care", "health", "saas", "ai-tools"}
            for a in top5:
                self.assertNotIn(a["domain"], bad_domains, f"Cross-domain analog leaked into top 5: {a}")
            self.assertTrue(
                any(a["caseId"] == "kaodim" or "home" in a["name"].lower() for a in top5),
                f"Expected home-services analogs in top 5, got {[a['name'] for a in top5]}",
            )
        finally:
            sim.RUN_DIR = old_run_dir

    def test_pdf_renders_wtp_summary_and_insufficient_validation_scope_cleanly(self) -> None:
        # [H] PDF builds cleanly when both wtpSummary (count > 0) and validationScope.status == "insufficient" are present
        old_sim_dir = sim.RUN_DIR
        old_audit_dir = audit_mod.RUN_DIR
        old_pdf_dir = pdf_mod.RUN_DIR
        try:
            with tempfile.TemporaryDirectory() as td:
                td_path = Path(td)
                (td_path / "reference-model.json").write_text((ENGINE_DIR / "reference-model.json").read_text(encoding="utf-8"), encoding="utf-8")
                (td_path / "reference-cases.json").write_text((ENGINE_DIR / "reference-cases.json").read_text(encoding="utf-8"), encoding="utf-8")
                brief = {
                    "ideaName": "RegionalScopeWtpApp",
                    "region": "Reykjavik, Iceland",
                    "days": 30,
                    "rulesProfiles": 100,
                    "profileSize": 200,
                    "seed": 7777,
                    "coding": {"buyer": "smb", "frequency": "weekly", "pain": "high", "pricing": {"model": "subscription", "amount": 25}},
                }
                personas = [
                    {
                        "id": 1,
                        "name": "Katrin Jonsdottir",
                        "age": 36,
                        "occupation": "Operations Director",
                        "locationCity": "Reykjavik",
                        "archetype": "HAIR_ON_FIRE_POWER_USER",
                        "round1Day1Action": "ADOPT_AND_EVANGELIZE",
                        "round2Day14Action": "CONVERT_TO_PAID",
                        "round3Day30Action": "CONVERT_TO_PAID",
                        "finalLifecycleStatus": "PAYING_CHAMPION",
                        "mostHatedFeature": "No live human support escalation or onboarding handoff",
                        "willingnessToPayMonthlyUsdDay14": 35,
                        "willingnessToPayMonthlyUsdDay30": 45,
                        "surfaceInteraction": {"firstQuestionOrAction": "Can we book a live onboarding handoff?"},
                    },
                    {
                        "id": 2,
                        "name": "Jon Sigurdsson",
                        "age": 42,
                        "occupation": "Shop Owner",
                        "locationCity": "Reykjavik",
                        "archetype": "PRAGMATIC_URBAN_MAINSTREAM",
                        "round1Day1Action": "ADOPT_PASSIVELY",
                        "round2Day14Action": "ADOPT_PASSIVELY",
                        "round3Day30Action": "ADOPT_PASSIVELY",
                        "finalLifecycleStatus": "FREE_ACTIVE_DATA_CONTRIBUTOR",
                        "mostHatedFeature": "No order tracking or delivery handoff",
                        "willingnessToPayMonthlyUsdDay14": 15,
                        "willingnessToPayMonthlyUsdDay30": 20,
                        "surfaceInteraction": {"firstQuestionOrAction": "Does it support order tracking?"},
                    },
                    {
                        "id": 3,
                        "name": "Einar Olafsson",
                        "age": 29,
                        "occupation": "Freelancer",
                        "locationCity": "Reykjavik",
                        "archetype": "PRICE_SENSITIVE_FREE_RIDER",
                        "round1Day1Action": "BOUNCE_IMMEDIATELY",
                        "round2Day14Action": "BOUNCE_IMMEDIATELY",
                        "round3Day30Action": "BOUNCE_IMMEDIATELY",
                        "finalLifecycleStatus": "CHURNED_PERMANENTLY",
                        "mostHatedFeature": "Monthly subscription fee feels overpriced",
                        "willingnessToPayMonthlyUsdDay14": 0,
                        "willingnessToPayMonthlyUsdDay30": 0,
                        "surfaceInteraction": {"firstQuestionOrAction": "Is there a free plan?"},
                    },
                ]
                (td_path / "brief.json").write_text(json.dumps(brief), encoding="utf-8")
                (td_path / "personas.json").write_text(json.dumps(personas), encoding="utf-8")

                sim.RUN_DIR = td_path
                audit_mod.RUN_DIR = td_path
                pdf_mod.RUN_DIR = td_path

                sim.main()
                sim_out = json.loads((td_path / "sim_results.json").read_text(encoding="utf-8"))
                self.assertEqual(sim_out["modelC"]["validationScope"]["status"], "insufficient")

                audit_mod.main()
                audit_out = json.loads((td_path / "data_audit.json").read_text(encoding="utf-8"))
                self.assertEqual(audit_out["writtenSummary"]["wtpSummary"]["count"], 3)

                pdf_mod.main()
                brief_pdf = td_path / "RegionalScopeWtpApp_Brief_Report.pdf"
                full_pdf = td_path / "RegionalScopeWtpApp_Full_Simulation_Report.pdf"
                self.assertTrue(brief_pdf.exists() and brief_pdf.stat().st_size > 10_000)
                self.assertTrue(full_pdf.exists() and full_pdf.stat().st_size > 10_000)
                self.assertTrue(brief_pdf.read_bytes().startswith(b"%PDF-"))
                self.assertTrue(full_pdf.read_bytes().startswith(b"%PDF-"))
        finally:
            sim.RUN_DIR = old_sim_dir
            audit_mod.RUN_DIR = old_audit_dir
            pdf_mod.RUN_DIR = old_pdf_dir


class TestPhysicsUpgrades(unittest.TestCase):
    def test_upgrade1_and_2_multi_seed_crn_all15_drivers_speed_and_audit(self) -> None:
        """#1 Multi-seed CRN lever CIs/tornado/drivers/redraws, #2 all 15 drivers, #5 bundles/scenarios, #6 unit econ, #7 topology + audit + <12s runtime."""
        old_sim_dir = sim.RUN_DIR
        old_audit_dir = audit_mod.RUN_DIR
        try:
            with tempfile.TemporaryDirectory() as td:
                td_path = Path(td)
                (td_path / "reference-model.json").write_text((ENGINE_DIR / "reference-model.json").read_text(encoding="utf-8"), encoding="utf-8")
                (td_path / "reference-cases.json").write_text((ENGINE_DIR / "reference-cases.json").read_text(encoding="utf-8"), encoding="utf-8")
                brief = {
                    "ideaName": "PhysicsUpgradeSmoke",
                    "region": "Global",
                    "customLocations": ["Zone A", "Zone B", "Zone C"],
                    "locationWeights": {"Zone A": 5, "Zone B": 3, "Zone C": 2},
                    "days": 30,
                    "rulesProfiles": 400,
                    "profileSize": 400,
                    "seed": 20261204,
                    "coding": {
                        "buyer": "smb",
                        "frequency": "weekly",
                        "pain": "medium",
                        "channel": "paid",
                        "switching": "hard",
                        "trustKinds": ["data", "money"],
                        "unitEconomics": "good",
                        "pricing": {"model": "subscription", "amount": 49, "trialDays": 7},
                        "supply": {"needed": 25, "atStart": 10, "readiness": "some"},
                    },
                }
                (td_path / "brief.json").write_text(json.dumps(brief), encoding="utf-8")
                (td_path / "personas.json").write_text("[]", encoding="utf-8")

                sim.RUN_DIR = td_path
                audit_mod.RUN_DIR = td_path

                t0 = time.perf_counter()
                sim.main()
                elapsed = time.perf_counter() - t0
                self.assertLess(elapsed, 12.0, f"Standard 400-profile 30-day run took {elapsed:.2f}s (limit < 12s)")

                out1 = json.loads((td_path / "sim_results.json").read_text(encoding="utf-8"))
                # Re-run to verify strict determinism
                sim.main()
                out2 = json.loads((td_path / "sim_results.json").read_text(encoding="utf-8"))
                self.assertEqual(out1["modelA"]["day30P50"], out2["modelA"]["day30P50"])
                self.assertEqual(out1["modelA"]["leverSweep"], out2["modelA"]["leverSweep"])
                self.assertEqual(out1["modelA"]["drivers"], out2["modelA"]["drivers"])
                self.assertEqual(out1["modelA"]["tacticalScenarios"], out2["modelA"]["tacticalScenarios"])
                self.assertEqual(out1["modelA"]["strategyBundles"], out2["modelA"]["strategyBundles"])

                ma = out1["modelA"]
                # #1: leverSweep has 12-seed paired CRN fields
                self.assertGreaterEqual(len(ma["leverSweep"]), 5)
                for lv in ma["leverSweep"]:
                    self.assertIn("ci95", lv)
                    self.assertEqual(len(lv["ci95"]), 2)
                    self.assertLessEqual(lv["ci95"][0], lv["ci95"][1])
                    self.assertIn("winsOutOf12", lv)
                    self.assertTrue(0 <= lv["winsOutOf12"] <= 12)

                # #2: All 15 drivers evaluated & sorted by -abs(impact) with ci95
                self.assertEqual(len(ma["drivers"]), 15)
                driver_ids = {d["id"] for d in ma["drivers"]}
                for new_d in ("competitor_pressure", "support_load", "feature_depth", "referral_incentive", "segment_fit_gap"):
                    self.assertIn(new_d, driver_ids)
                for d in ma["drivers"]:
                    self.assertEqual(len(d["ci95"]), 2)
                abs_impacts = [abs(d["impact"]) for d in ma["drivers"]]
                self.assertEqual(abs_impacts, sorted(abs_impacts, reverse=True))

                # #3: payingOnlyDay30P50 present
                self.assertIn("payingOnlyDay30P50", ma)
                self.assertGreaterEqual(ma["payingOnlyDay30P50"], 0.0)
                self.assertLessEqual(ma["payingOnlyDay30P50"], ma["day30P50"] + 0.05)

                # #5: 4 Tactical Scenarios + Strategy Bundles
                scen_ids = [sc["id"] for sc in ma["tacticalScenarios"]]
                self.assertEqual(
                    scen_ids,
                    ["incumbent_retaliation", "channel_cac_shock", "demand_surge_capacity", "trust_incident"],
                )
                for sc in ma["tacticalScenarios"]:
                    self.assertEqual(len(sc["ci95"]), 2)
                    self.assertGreaterEqual(sc["triggerDay"], 2)
                    self.assertIn("peakUtilization", sc)
                    self.assertIn("slaCongestionDays", sc)
                # Negative shocks reduce day30 relative to baseline
                by_scen = {sc["id"]: sc for sc in ma["tacticalScenarios"]}
                self.assertLess(by_scen["incumbent_retaliation"]["delta"], 0.0)
                self.assertLess(by_scen["trust_incident"]["delta"], 0.0)

                self.assertGreaterEqual(len(ma["strategyBundles"]), 1)
                for bnd in ma["strategyBundles"]:
                    self.assertEqual(len(bnd["levers"]), 2)
                    self.assertNotEqual(bnd["levers"][0], bnd["levers"][1])
                    self.assertEqual(len(bnd["ci95"]), 2)
                    self.assertIn("synergyPts", bnd)

                # #6: capacitySummary & unitEconomicsSim
                self.assertTrue(ma["capacitySummary"]["supplyEnabled"])
                ue = out1["unitEconomicsSim"]
                self.assertIsNotNone(ue)
                self.assertEqual(ue["provenance"], "SIMULATED")
                self.assertLessEqual(ue["ltvP10Usd"], ue["ltvP50Usd"])
                self.assertLessEqual(ue["ltvP50Usd"], ue["ltvP90Usd"])
                self.assertGreater(ue["cacUsd"], 0.0)
                self.assertGreater(ue["paybackMonths"], 0.0)
                self.assertEqual(len(ue["cashflow12m"]), 12)
                self.assertIn(ue["viability"], {"Healthy (>=3x LTV:CAC)", "Marginal (1.5-3x)", "Unsustainable (<1.5x)"})

                # #7: Location-clustered scale-free hub topology
                topo = ma["networkTopology"]
                self.assertEqual(topo["topologyType"], "location_clustered_scale_free_hubs")
                self.assertEqual(topo["locationsCount"], 3)
                self.assertTrue(5.2 <= topo["meanDegree"] <= 6.8)
                self.assertTrue(12 <= topo["maxDegree"] <= 16)
                self.assertTrue(0.60 <= topo["localEdgeShare"] <= 0.85)

                # Audit surfacing in data_audit.json, facts.json, verified_tables.md
                audit_mod.main()
                audit_out = json.loads((td_path / "data_audit.json").read_text(encoding="utf-8"))
                facts_out = json.loads((td_path / "facts.json").read_text(encoding="utf-8"))
                tables_md = (td_path / "verified_tables.md").read_text(encoding="utf-8")

                self.assertEqual(len(audit_out["tacticalScenarios"]), 4)
                self.assertIsNotNone(audit_out["unitEconomicsSim"])
                self.assertEqual(audit_out["networkTopology"]["locationsCount"], 3)
                self.assertIn("unitEconomics.summary", facts_out)
                self.assertIn("sim.topology", facts_out)
                self.assertIn("tactical.incumbent_retaliation", facts_out)
                self.assertIn("Paired 95% CI", tables_md)
                self.assertIn("Multi-Lever Strategy Bundles", tables_md)
                self.assertIn("Tactical Wargaming Stress-Test Suite", tables_md)
                self.assertIn("Deterministic Unit Economics", tables_md)
                self.assertIn("Contact Network Topology", tables_md)
        finally:
            sim.RUN_DIR = old_sim_dir
            audit_mod.RUN_DIR = old_audit_dir

    def test_upgrade3_paywall_and_trial_expiration_cliff(self) -> None:
        """#3 Strictly paid subscriptions convert or lapse instead of parking forever in unpaid 'using', and trials fire cliff on expiry."""
        base_coding = {
            "buyer": "consumer",
            "frequency": "daily",
            "pain": "high",
            "channel": "warm",
            "switching": "easy",
            "currency": "USD",
        }
        paid_no_trial = {**base_coding, "pricing": {"model": "subscription", "amount": 10, "trialDays": 0}}
        paid_trial_7 = {**base_coding, "pricing": {"model": "subscription", "amount": 10, "trialDays": 7}}
        freemium_coding = {**base_coding, "pricing": {"model": "freemium", "amount": 10, "trialDays": 0}}

        r_paid = sim.simulate_once(paid_no_trial, 101, n_profiles=400, days=30)
        r_trial = sim.simulate_once(paid_trial_7, 101, n_profiles=400, days=30)
        r_freemium = sim.simulate_once(freemium_coding, 101, n_profiles=400, days=30)

        # Strictly paid should have far fewer unpaid "using" profiles at day 30 than freemium
        self.assertLess(r_paid["finalCounts"]["using"], r_freemium["finalCounts"]["using"])
        self.assertGreater(r_paid["finalCounts"]["paying"], 0)

        # With trialDays=7, no one pays before day 7, then paying users emerge after trial expiration
        for d_idx in range(6):
            self.assertEqual(r_trial["daily"][d_idx]["counts"]["paying"], 0)
        self.assertGreater(r_trial["finalCounts"]["paying"], 0)
        self.assertLess(r_trial["finalCounts"]["using"], r_freemium["finalCounts"]["using"])

    def test_upgrade4_model_b_segment_coupling_parallel_edges_and_calibration(self) -> None:
        """#4 Coupled segment traits, parallel side-event edges, and blueprint/supply offset propagation into Model B."""
        import numpy as np

        plan = {
            "entry": "e",
            "stages": {"landed": "n_land", "engaged": "n_eng", "submitted": "n_sub", "returned": "n_ret"},
            "nodes": [
                {"id": "e", "edges": [{"to": "n_land", "probability": 1.0}]},
                {
                    "id": "n_land",
                    "edges": [
                        {"to": "n_faq", "probability": 0.85, "parallel": True},
                        {"to": "n_eng", "probability": 0.80, "marketDriver": "try", "traitModifiers": {"need": 1.2}},
                    ],
                },
                {"id": "n_faq", "edges": []},
                {"id": "n_eng", "edges": [{"to": "n_sub", "probability": 0.50, "marketDriver": "adopt"}]},
                {"id": "n_sub", "edges": [{"to": "n_ret", "probability": 0.40, "delayDays": 3}]},
                {"id": "n_ret", "edges": []},
            ],
        }
        order = journey.plan_order(plan)

        # Segment coupling: Power User vs Budget trait distributions match Model A centers
        v_pu, _, t_pu = journey.execute(plan, order, 42, 2000, 30, ["A"], {"A": 1}, {}, segment_shares={"Power User": 1.0})
        _, _, t_bg = journey.execute(plan, order, 42, 2000, 30, ["A"], {"A": 1}, {}, segment_shares={"Budget": 1.0})
        self.assertGreater(float(np.mean(t_pu["need"])), float(np.mean(t_bg["need"])) + 0.15)
        self.assertLess(float(np.mean(t_pu["priceSensitivity"])), float(np.mean(t_bg["priceSensitivity"])) - 0.35)
        self.assertGreater(float(np.mean(t_pu["trust"])), float(np.mean(t_bg["trust"])) + 0.10)
        for arr in (*t_pu.values(), *t_bg.values()):
            self.assertGreaterEqual(float(np.min(arr)), 0.05)
            self.assertLessEqual(float(np.max(arr)), 0.95)

        # Parallel edge: users visit BOTH n_faq (parallel) AND n_eng (exclusive) in the same visit
        both = int((v_pu["n_faq"] & v_pu["n_eng"]).sum())
        self.assertGreater(both, 1000)

        # Model B folds blueprint_adjust and supply_log_odds into offsets
        brief = {
            "ideaName": "CoupledApp",
            "region": "Global",
            "days": 30,
            "coding": {"buyer": "consumer", "frequency": "weekly", "pricing": {"model": "subscription", "amount": 15}},
        }
        bp = {"journeyPlan": plan}
        mb_base, _ = sim.run_model_b_adaptive_journey(brief, {}, 42, 600, bp)
        mb_boost, _ = sim.run_model_b_adaptive_journey(brief, {}, 42, 600, bp, blueprint_adjust={"try": 0.6, "adopt": 0.6})
        mb_starved, _ = sim.run_model_b_adaptive_journey(brief, {}, 42, 600, bp, supply_log_odds={"try": -0.7, "adopt": -0.7})
        self.assertGreater(mb_boost["repeatability"]["submittedRate"]["p50"], mb_base["repeatability"]["submittedRate"]["p50"])
        self.assertLess(mb_starved["repeatability"]["submittedRate"]["p50"], mb_base["repeatability"]["submittedRate"]["p50"])

    def test_upgrade5_timed_shocks_and_reactive_competitor(self) -> None:
        """#5 Timed shocks leave pre-shock days identical and depress post-shock days; reactive competitor triggers at >=12% active."""
        coding = {
            "buyer": "consumer",
            "frequency": "daily",
            "pain": "high",
            "channel": "warm",
            "switching": "easy",
            "pricing": {"model": "subscription", "amount": 12},
        }
        base = sim.simulate_once(coding, 77, n_profiles=400, days=30)
        shocked = sim.simulate_once(
            coding, 77, n_profiles=400, days=30,
            shocks=[{"day": 15, "offsets": {"try": -1.2, "churn": 1.2, "lapse": 0.8}}],
        )
        # Days 1..14 must be strictly identical under paired CRN
        for d_idx in range(14):
            self.assertEqual(base["daily"][d_idx]["active"], shocked["daily"][d_idx]["active"])
        # Day 30 drops substantially after the Day 15 shock
        self.assertLess(shocked["day30"], base["day30"] - 0.05)

        # Reactive competitor triggers once active_now >= 0.12 and drags Day 30 down
        self.assertGreater(base["day30"], 0.20)
        reactive = sim.simulate_once(coding, 77, n_profiles=400, days=30, reactive_competitor=True)
        self.assertLess(reactive["day30"], base["day30"])

    def test_upgrade6_capacity_congestion_and_free_unit_economics_guard(self) -> None:
        """#6 Undersupplied surge triggers SLA congestion penalties; free/excluded pricing returns unitEconomicsSim=None."""
        coding_base = {
            "buyer": "consumer",
            "frequency": "daily",
            "pain": "high",
            "channel": "warm",
            "switching": "easy",
            "pricing": {"model": "subscription", "amount": 15},
        }
        starved = {**coding_base, "supply": {"needed": 15, "atStart": 4, "readiness": "hard", "dailyDemandAtFullAdoption": 400}}
        ample = {**coding_base, "supply": {"needed": 15, "atStart": 80, "readiness": "keen", "dailyDemandAtFullAdoption": 400}}
        surge = [{"day": 5, "offsets": {"aware": 0.9, "try": 0.5}}]
        r_starved = sim.simulate_once(starved, 55, n_profiles=400, days=30, shocks=surge)
        r_ample = sim.simulate_once(ample, 55, n_profiles=400, days=30, shocks=surge)
        self.assertIsNone(sim.simulate_once(coding_base, 55, n_profiles=400, days=30)["peakUtilization"])
        self.assertGreater(r_starved["peakUtilization"], 0.85)
        self.assertGreater(r_starved["slaCongestionDays"], 0)
        self.assertLess(r_starved["day30"], r_ample["day30"])

        # Free or exclude_pricing must return None for unitEconomicsSim
        self.assertIsNone(sim.compute_unit_economics(coding_base, 15.0, True, False, 0.1, 0.1, 0.2, 0.5, 0.2, [r_ample]))
        self.assertIsNone(sim.compute_unit_economics(coding_base, 0.0, False, True, 0.0, 0.0, 0.2, 0.5, 0.2, [r_ample]))

    def test_upgrade7_bayesian_pilot_posterior_updater_and_cli(self) -> None:
        """#7 Closed-loop Beta-Binomial Bayesian pilot updater narrows uncertainty, computes deltaLogit, updates verdict, and runs via CLI."""
        mock_sim = {
            "days": 30,
            "seed": 4242,
            "modelA": {
                "action": "HOLD",
                "day14P10": 0.10, "day14P50": 0.16, "day14P90": 0.24,
                "day30P10": 0.10, "day30P50": 0.15, "day30P90": 0.22,
                "payingOnlyDay30P50": 0.06,
                "assumptionRange": [0.06, 0.28],
                "funnelReach": {"heard": 0.70, "trying": 0.35, "using": 0.20, "paying": 0.08},
            },
            "modelB": {
                "repeatability": {
                    "landedRate": {"p10": 0.58, "p50": 0.64, "p90": 0.70},
                    "engagedRate": {"p10": 0.30, "p50": 0.36, "p90": 0.42},
                    "submittedRate": {"p10": 0.12, "p50": 0.16, "p90": 0.20},
                }
            },
        }
        # Strong live pilot -> GO with narrowed CI and positive deltaLogit
        strong_obs = {
            "landed": {"k": 175, "n": 250},
            "submitted": {"k": 70, "n": 250},
            "activeDay30": {"k": 72, "n": 200},
            "paid": {"k": 32, "n": 200},
        }
        post_go = bayesian_mod.update_pilot_posterior(mock_sim, strong_obs)
        self.assertEqual(post_go["updatedVerdict"], "GO")
        self.assertEqual(post_go["updatedAction"], "PROTOTYPE")
        self.assertEqual(post_go["decisionStage"], "activeDay30")
        d30_st = post_go["stages"]["activeDay30"]
        self.assertGreater(d30_st["posteriorMean"], d30_st["priorP50"] + 0.10)
        self.assertGreater(d30_st["deltaLogit"], 0.5)
        self.assertGreater(d30_st["uncertaintyReductionPct"], 30.0)
        self.assertTrue(10.0 <= d30_st["priorStrengthN0"] <= 40.0)

        # Weak live pilot -> STOP with negative deltaLogit
        weak_obs = {"activeDay30": {"k": 6, "n": 200}}
        post_stop = bayesian_mod.update_pilot_posterior(mock_sim, weak_obs)
        self.assertEqual(post_stop["updatedVerdict"], "STOP")
        self.assertEqual(post_stop["updatedAction"], "TRIM")
        self.assertLess(post_stop["stages"]["activeDay30"]["deltaLogit"], -0.5)

        # CLI test writes pilot_posterior.json deterministically
        old_bayes_dir = bayesian_mod.RUN_DIR
        try:
            with tempfile.TemporaryDirectory() as td:
                td_path = Path(td)
                (td_path / "sim_results.json").write_text(json.dumps(mock_sim), encoding="utf-8")
                (td_path / "pilot_input.json").write_text(json.dumps(strong_obs), encoding="utf-8")
                bayesian_mod.RUN_DIR = td_path
                cli_res = bayesian_mod.main(["pilot_input.json"])
                written = json.loads((td_path / "pilot_posterior.json").read_text(encoding="utf-8"))
                self.assertEqual(cli_res, written)
                self.assertEqual(written["updatedVerdict"], "GO")
        finally:
            bayesian_mod.RUN_DIR = old_bayes_dir


if __name__ == "__main__":
    unittest.main()
