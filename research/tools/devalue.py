"""Parser for SvelteKit `__data.json` (devalue flattened format)."""
import json, datetime

def _val(flat, idx, cache):
    """Resolve reference `idx` in flattened array `flat`."""
    if idx in cache:
        return cache[idx]
    val = flat[idx]
    if isinstance(val, list):
        out = []
        cache[idx] = out
        for v in val:
            out.append(_val(flat, v, cache) if _is_ref(v) else v)
        return out
    if isinstance(val, dict):
        out = {}
        cache[idx] = out
        for k, v in val.items():
            out[k] = _val(flat, v, cache) if _is_ref(v) else v
        return out
    if isinstance(val, str) and val.startswith('Date'):
        try: return datetime.datetime.fromisoformat(val[4:-1])
        except Exception: return val
    return val

def _is_ref(v):
    return isinstance(v, int) and not isinstance(v, bool)

def unflatten(flat):
    return _val(flat, 0, {})

def load(path):
    with open(path, encoding='utf-8') as f:
        raw = json.load(f)
    if isinstance(raw, dict) and 'nodes' in raw:
        out = []
        for n in raw['nodes']:
            if n.get('type') == 'data':
                out.append(unflatten(n['data']))
        return out
    return unflatten(raw)
