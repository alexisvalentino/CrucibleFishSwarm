"""Release regressions: exercise the real engine with isolated run data."""
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ENGINE = Path(__file__).resolve().parents[1] / 'server' / 'engine'
sys.path.insert(0, str(ENGINE))
import crucible_simulate as sim
import crucible_bayesian as pilot
import crucible_audit as audit
import crucible_pdf as pdf


class ReleaseNumbers(unittest.TestCase):
    def test_headline_rounding_matches_browser(self):
        notes = sim.compute_threshold_and_agreement('TEST FIRST', .0325, 0, 0, None, {}, days=14)['thresholdNotes']
        self.assertIn('3.3%', notes[0])

    def test_pdf_stem_long_word(self):
        self.assertEqual(pdf.adaptive_pdf_filename('Quick Supercalifragilisticexpialidocious App'),
                         'Quick_Supercalifragilisticexpialidocious_Full_Simulation_Report.pdf')

    def test_pilot_counts_require_integers(self):
        for observed in (1.5, -0.1, 10.1):
            with self.assertRaises(ValueError):
                pilot.update_pilot_posterior({'days': 30}, {'submitted': {'k': observed, 'n': 10}})

    def test_legacy_null_fields_never_become_synthetic_measured_activity(self):
        with self.assertRaisesRegex(ValueError, 'Day-30'):
            pilot.update_pilot_posterior({'days': 30, 'modelA': {'day30P50': None}}, {'activeDay30': {'k': 1, 'n': 10}})

    def test_currency_conversion_and_unknown_codes(self):
        for code in ('TWD', 'CHF', 'SEK', 'SAR', 'NGN', 'KES', 'ZAR'):
            with self.subTest(code=code):
                usd, _ = sim.compute_monthly_usd({'currency': code, 'pricing': {'amount': 100}})
                self.assertGreater(usd, 0)
                self.assertNotEqual(usd, 100)
        with self.assertRaisesRegex(ValueError, 'XYZ'):
            sim.compute_monthly_usd({'currency': 'XYZ', 'pricing': {'amount': 100}})

    def test_monthly_run_rate_per_1000(self):
        cases = [({'model': 'subscription', 'amount': 120, 'period': 'year'}, 10),
                 ({'model': 'per_seat', 'amount': 25, 'seats': 10}, 250),
                 ({'model': 'per_seat', 'amount': 25, 'seats': 10, 'period': 'month',
                   'freeKind': 'trial', 'trialDays': 14}, 250),
                 ({'model': 'per_use', 'amount': 5}, 100),
                 ({'model': 'one_time', 'amount': 120}, 10),
                 ({'model': 'commission', 'orderValue': 50, 'takeRate': 10}, 100),
                 ({'model': 'subscription', 'amount': 19.99}, 19.99)]
        with patch.object(sim, 'simulate_once', return_value={'finalCounts': {'paying': 10, 'using': 5}}):
            for terms, monthly in cases:
                with self.subTest(terms=terms):
                    rows = sim.compute_price_sweep({'frequency': 'daily', 'pricing': terms}, 0, 100, 60, False)
                    current = [r for r in rows if r['isCurrent']]
                    self.assertEqual(len(current), 1)
                    self.assertAlmostEqual(current[0]['revenuePer1000'], monthly * 100)

    def test_custom_horizon_does_not_manufacture_agreement_or_gap(self):
        with tempfile.TemporaryDirectory() as td, patch.object(sim, 'RUN_DIR', Path(td)), patch.object(audit, 'RUN_DIR', Path(td)):
            run = Path(td)
            brief = {'days': 7, 'seed': 0, 'rulesProfiles': 100, 'profileSize': 100,
                     'excludePricing': True, 'coding': {'pricing': {'model': 'subscription', 'amount': 0}}}
            (run / 'brief.json').write_text(json.dumps(brief))
            (run / 'personas.json').write_text(json.dumps([{'id': 1, 'name': 'Test', 'round3Day30Action': 'ADOPT_PASSIVELY',
                                                            'willingnessToPayMonthlyUsdDay30': 90}]))
            sim.main()
            audit.main()
            result = json.loads((run / 'sim_results.json').read_text(encoding='utf8'))
            written = json.loads((run / 'data_audit.json').read_text(encoding='utf8'))['writtenSummary']
            with self.subTest('seed'):
                self.assertEqual(result['seed'], 0)
            with self.subTest('stability'):
                self.assertIsNone(result['workbenchChecks'].get('redrawStability'))
            with self.subTest('gap'):
                self.assertIsNone(written['gapVsRulesPts'])
                self.assertFalse(written['gapFlagged'])
            with self.subTest('WTP'):
                self.assertIsNone(written.get('wtpSummary'))
                self.assertNotIn('Monthly WTP', (run / 'verified_tables.md').read_text(encoding='utf8'))
            (run / 'brief.json').write_text(json.dumps({**brief, 'seed': -1}))
            with self.assertRaisesRegex(ValueError, 'seed'):
                sim.main()

    def test_stop_rationale_matches_interval(self):
        result = pilot.update_pilot_posterior({'days': 30, 'modelA': {'day30P50': 0.1}}, {'activeDay30': {'k': 8, 'n': 100}})
        self.assertEqual(result['updatedVerdict'], 'STOP')
        self.assertGreater(result['stages']['activeDay30']['posteriorCI90'][1], .10)
        self.assertNotIn('below the 10% viability floor even at the upper bound', result['decisionRationale'])

    def test_report_does_not_rewrite_location_counts_or_qa_failure(self):
        with tempfile.TemporaryDirectory() as td, patch.object(sim, 'RUN_DIR', Path(td)), patch.object(audit, 'RUN_DIR', Path(td)), patch.object(pdf, 'RUN_DIR', Path(td)):
            run = Path(td)
            (run / 'brief.json').write_text(json.dumps({'days': 7, 'profileSize': 100, 'rulesProfiles': 100,
                                                       'excludePricing': True, 'coding': {'pricing': {'model': 'free'}}}))
            sim.main()
            result = json.loads((run / 'sim_results.json').read_text(encoding='utf8'))
            result['modelB']['primaryCounts'].update(population=100, submitted=14, engaged=60)
            result['modelB']['locationBreakdowns'] = [dict(location=loc, population=n, engaged=int(n*.6), engagedRate=.6,
                                                             activated=k, activatedRate=k/n) for loc, n, k in [('First', 90, 9), ('Second', 10, 5)]]
            (run / 'sim_results.json').write_text(json.dumps(result))
            audit.main()
            checks = json.loads((run / 'data_audit.json').read_text(encoding='utf8'))['checks']
            self.assertTrue(next(c for c in checks if c['id'] == 'SIM-06')['passed'])
            result['modelB']['locationBreakdowns'][1]['activated'] = 4
            (run / 'sim_results.json').write_text(json.dumps(result))
            audit.main()
            checks = json.loads((run / 'data_audit.json').read_text(encoding='utf8'))['checks']
            self.assertFalse(next(c for c in checks if c['id'] == 'SIM-06')['passed'])
            (run / 'qa_report.json').write_text(json.dumps({'verdict': 'REWORK REQUIRED', 'checks': [
                dict(id='SIM-02B', name='Free guard', passed=False, detail='is_free=True, violations=3')]}))
            tables = []
            original = pdf.wrapped_table
            def capture(headers, rows, *args, **kwargs):
                tables.extend(rows)
                return original(headers, rows, *args, **kwargs)
            with patch.object(pdf, 'wrapped_table', capture):
                pdf.main()
            self.assertIn(['First', '90', '54 (60.0%)', '9 (10.0%)'], tables)
            self.assertIn('violations=3', next(r[-1] for r in tables if r[0] == 'SIM-02B'))