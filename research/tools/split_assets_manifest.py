#!/usr/bin/env python3
"""Split assets/manifest.json into parts small enough to publish.

The manifest lists the upstream source of every diagram; at 10,972 entries it
is a few megabytes, which is larger than a text-only publication channel
accepts.  It is therefore written as a list of parts plus a small index, and
scripts/materialize_assets.py reads the parts.

Run from /workspace/research/tools:  python3 split_assets_manifest.py
"""
import json
import os
import sys

ASSETS = '/workspace/repo/assets'
MAX_BYTES = 380 * 1024


def main():
    path = os.path.join(ASSETS, 'manifest.json')
    if not os.path.exists(path):
        print('no manifest to split')
        return 0
    manifest = json.load(open(path, encoding='utf-8'))
    files = manifest['files']
    parts = []
    cur = []
    for entry in files:
        cur.append(entry)
        if len(json.dumps(cur, ensure_ascii=False, separators=(',', ':')).encode('utf-8')) > MAX_BYTES:
            cur.pop()
            parts.append(cur)
            cur = [entry]
    if cur:
        parts.append(cur)

    names = []
    for i, part in enumerate(parts):
        pname = 'manifest.part%d.json' % i
        with open(os.path.join(ASSETS, pname), 'w', encoding='utf-8') as f:
            json.dump(part, f, ensure_ascii=False, separators=(',', ':'))
        names.append(pname)
    index = {'note': manifest['note'], 'maxDimension': manifest['maxDimension'],
             'quality': manifest['quality'], 'count': len(files), 'parts': names}
    with open(os.path.join(ASSETS, 'manifest.parts.json'), 'w', encoding='utf-8') as f:
        json.dump(index, f, ensure_ascii=False, separators=(',', ':'))
    os.remove(path)
    print('manifest: %d entries -> %d parts + manifest.parts.json' % (len(files), len(names)))
    for n in names:
        print('   %-26s %6.1f KB' % (n, os.path.getsize(os.path.join(ASSETS, n)) / 1024))
    return 0


if __name__ == '__main__':
    sys.exit(main())
