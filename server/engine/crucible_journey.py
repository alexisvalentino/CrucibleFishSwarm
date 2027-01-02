"""Synthetic journey DAG. Probabilities are assumptions, not measured traffic."""
from __future__ import annotations

import math
import zlib

import numpy as np

STAGES = ('landed', 'engaged', 'submitted', 'returned')
TRAITS = {'need': (2.5, 2.5), 'trust': (2.2, 2.8), 'priceSensitivity': (2.5, 2.5)}
DEFAULT_SEGMENT_TRAITS = {
    'Core Urban': {'need': 0.60, 'priceSensitivity': 0.50, 'trustNeed': 0.40},
    'Power User': {'need': 0.75, 'priceSensitivity': 0.30, 'trustNeed': 0.30},
    'Budget': {'need': 0.50, 'priceSensitivity': 0.80, 'trustNeed': 0.50},
    'Late Majority': {'need': 0.40, 'priceSensitivity': 0.55, 'trustNeed': 0.75},
}


def _is_finite_number(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def plan_order(plan):
    nodes = plan['nodes']
    by_id = {n['id']: n for n in nodes}
    if not 4 <= len(nodes) <= 30 or len(by_id) != len(nodes):
        raise ValueError('Expected 4–30 unique journey nodes')
    if set(plan['stages']) != set(STAGES) or any(v not in by_id for v in plan['stages'].values()):
        raise ValueError('Missing journey stage mapping')
    attrs = plan.get('attributes') or {}
    if not isinstance(attrs, dict):
        raise ValueError('Invalid journey attributes mapping')
    for attr_key, mix in attrs.items():
        if attr_key == '@location' or not isinstance(mix, dict) or not mix:
            raise ValueError(f'Invalid attribute mix for {attr_key}')
        for val in mix.values():
            if not _is_finite_number(val) or float(val) <= 0:
                raise ValueError(f'Attribute weights must be positive finite numbers for {attr_key}')
    pending, complete = set(), set()
    order = []

    def visit(key):
        if key in pending or key not in by_id:
            raise ValueError('Journey contains a cycle or unknown edge target')
        if key in complete:
            return
        pending.add(key)
        for edge in by_id[key].get('edges', []):
            prob = edge['probability']
            delay = edge.get('delayDays', 0)
            if not _is_finite_number(prob) or not 0 <= float(prob) <= 1:
                raise ValueError('Invalid edge probability')
            if not _is_finite_number(delay) or not 0 <= float(delay) <= 180:
                raise ValueError('Invalid edge delay')
            if 'parallel' in edge and not isinstance(edge['parallel'], bool):
                raise ValueError('Invalid edge parallel flag')
            t_mods = edge.get('traitModifiers') or {}
            if not isinstance(t_mods, dict):
                raise ValueError('Invalid traitModifiers mapping')
            for trait, coef in t_mods.items():
                if trait not in TRAITS:
                    raise ValueError(f'Unknown journey traitModifier: {trait}')
                if not _is_finite_number(coef):
                    raise ValueError(f'Invalid traitModifier coefficient for {trait}')
            visit(edge['to'])
        pending.remove(key)
        complete.add(key)
        order.append(by_id[key])

    visit(plan['entry'])
    if complete != set(by_id):
        raise ValueError('Unreachable journey nodes')
    topo = list(reversed(order))
    topo_pos = {node['id']: idx for idx, node in enumerate(topo)}
    stage_ids = [plan['stages'][stage] for stage in STAGES]
    if len(set(stage_ids)) != len(STAGES):
        raise ValueError('Journey stages must map to distinct nodes')
    if not all(topo_pos[stage_ids[i]] < topo_pos[stage_ids[i + 1]] for i in range(len(stage_ids) - 1)):
        raise ValueError('Journey stages must follow topological order: landed < engaged < submitted < returned')
    for metric in plan.get('metrics', []):
        if metric['event'] not in by_id or metric.get('among', plan['entry']) not in by_id:
            raise ValueError('Unknown journey metric event')
    return topo


def allocate_locations(names, weights, size, rng):
    if not names:
        raise ValueError('At least one location name is required')
    raw_vals = []
    for name in names:
        w = weights.get(name, 1.0) if isinstance(weights, dict) else 1.0
        raw_vals.append(float(w) if (_is_finite_number(w) and float(w) > 0) else 0.0)
    values = np.array(raw_vals, dtype=float)
    if values.sum() <= 0:
        values = np.ones(len(names), dtype=float)
    quotas = size * (values / values.sum())
    counts = np.floor(quotas).astype(int)
    rest = size - int(counts.sum())
    counts[np.argsort(-(quotas - counts), kind='stable')[:rest]] += 1
    return rng.permutation(np.repeat(names, counts))


def _draw_coupled_traits(size, stream, segment_shares, segment_traits=None):
    """Draw Model B traits from Model A's segment mixture with +/-0.15 jitter clamped to [0.05, 0.95]."""
    trait_table = segment_traits if isinstance(segment_traits, dict) and segment_traits else DEFAULT_SEGMENT_TRAITS
    seg_names = []
    seg_weights = []
    for seg_name, raw_w in segment_shares.items():
        if seg_name in trait_table and _is_finite_number(raw_w) and float(raw_w) > 0:
            seg_names.append(seg_name)
            seg_weights.append(float(raw_w))
    if not seg_names:
        return None
    probs = np.array(seg_weights, dtype=float)
    probs = probs / probs.sum()
    seg_idx = stream('segment:mix').choice(len(seg_names), size=size, p=probs)

    centers = {'need': np.empty(len(seg_names)), 'trust': np.empty(len(seg_names)), 'priceSensitivity': np.empty(len(seg_names))}
    for idx, seg_name in enumerate(seg_names):
        spec = trait_table[seg_name]
        # Support either raw dict or (share, dict) tuple matching SEGMENT_MIX
        t_map = spec[1] if isinstance(spec, (tuple, list)) and len(spec) >= 2 and isinstance(spec[1], dict) else spec
        centers['need'][idx] = float(t_map.get('need', 0.5))
        if 'trust' in t_map and _is_finite_number(t_map['trust']):
            centers['trust'][idx] = float(t_map['trust'])
        else:
            centers['trust'][idx] = 1.0 - float(t_map.get('trustNeed', 0.5))
        centers['priceSensitivity'][idx] = float(t_map.get('priceSensitivity', 0.5))

    traits = {}
    for key in TRAITS:
        jitter = (stream(f'trait:{key}').random(size) - 0.5) * 0.30
        traits[key] = np.clip(centers[key][seg_idx] + jitter, 0.05, 0.95)
    return traits


def execute(plan, order, seed, size, days, names, weights, offsets, modifier=None,
            segment_shares=None, segment_traits=None):
    def stream(key):
        return np.random.default_rng([seed, zlib.crc32(key.encode('utf-8'))])

    location = allocate_locations(names, weights, size, stream('@location'))
    attributes = {'@location': location}
    for key, mix in (plan.get('attributes') or {}).items():
        values = np.array(list(mix.values()), dtype=float)
        if values.size == 0 or np.any(values <= 0) or not np.all(np.isfinite(values)):
            raise ValueError(f'Attribute weights must be positive finite numbers for {key}')
        attributes[key] = stream(f'attribute:{key}').choice(list(mix), size, p=values / values.sum())
    traits = None
    if isinstance(segment_shares, dict) and segment_shares:
        traits = _draw_coupled_traits(size, stream, segment_shares, segment_traits=segment_traits)
    if traits is None:
        traits = {key: stream(f'trait:{key}').beta(*shape, size=size) for key, shape in TRAITS.items()}
    arrival = {node['id']: np.full(size, float(days + 1), dtype=np.float64) for node in order}
    arrival[plan['entry']][:] = 0.0
    target = None
    mult = None
    if modifier:
        if not isinstance(modifier, dict):
            raise ValueError('Journey A/B modifier must be a mapping')
        target = modifier.get('nodeId') or plan['stages'].get(modifier.get('stage'))
        if target not in arrival or target == plan['entry']:
            raise ValueError('Journey A/B target must name a reachable non-entry node')
        raw_mult = modifier.get('multiplier')
        if not _is_finite_number(raw_mult) or float(raw_mult) < 0:
            raise ValueError('Journey A/B modifier requires a non-negative finite multiplier')
        mult = float(raw_mult)

    def _edge_probability(edge):
        p = float(edge['probability'])
        if 0 < p < 1:
            logit_v = np.full(size, math.log(p / (1 - p)) + offsets.get(edge.get('marketDriver'), 0.0))
            for trait, coefficient in (edge.get('traitModifiers') or {}).items():
                if trait not in TRAITS:
                    raise ValueError(f'Unknown journey traitModifier: {trait}')
                logit_v += float(coefficient) * (traits[trait] - 0.5)
            p = 1.0 / (1.0 + np.exp(-logit_v))
        probability = np.broadcast_to(p, (size,))
        for attr, value in (edge.get('when') or {}).items():
            probability = probability * (attributes.get(attr, '') == value)
        if edge['to'] == target:
            probability = np.clip(probability * mult, 0, 1)
        return probability

    for node in order:
        key = node['id']
        edges = sorted(node.get('edges', []), key=lambda edge: edge['to'])
        if not edges:
            continue
        exclusive_edges = [edge for edge in edges if not edge.get('parallel')]
        parallel_edges = [edge for edge in edges if edge.get('parallel')]

        if exclusive_edges:
            probabilities = [_edge_probability(edge) for edge in exclusive_edges]
            scale = np.maximum(1.0, np.sum(probabilities, axis=0))
            draw = stream(f'node:{key}').random(size)
            lower = np.zeros(size)
            for edge, probability in zip(exclusive_edges, probabilities):
                upper = lower + probability / scale
                delay = float(edge.get('delayDays', 0))
                day = arrival[key] + delay
                selected = (day <= days + 1e-9) & (draw >= lower) & (draw < upper)
                dest = arrival[edge['to']]
                dest[selected] = np.minimum(dest[selected], day[selected])
                lower = upper

        for edge in parallel_edges:
            probability = _edge_probability(edge)
            p_draw = stream(f'edge:{key}->{edge["to"]}').random(size)
            delay = float(edge.get('delayDays', 0))
            day = arrival[key] + delay
            selected = (day <= days + 1e-9) & (p_draw < probability)
            dest = arrival[edge['to']]
            dest[selected] = np.minimum(dest[selected], day[selected])

    return {key: value <= days + 1e-9 for key, value in arrival.items()}, location, traits


def paired_interval(delta, seed):
    """Resample paired outcome differences, using counts to bound memory."""
    if type(seed) is not int or seed < 0 or seed > 0xFFFFFFFF:
        raise ValueError('paired_interval seed must be an integer between 0 and 4294967295')
    values, counts = np.unique(np.asarray(delta, dtype=float), return_counts=True)
    n = int(counts.sum())
    draws = np.random.default_rng(seed).multinomial(n, counts / n, size=1000)
    return [round(float(x), 3) for x in np.quantile(100 * (draws @ values) / n, (0.025, 0.975))]