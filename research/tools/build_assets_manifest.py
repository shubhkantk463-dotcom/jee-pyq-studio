#!/usr/bin/env python3
"""Build assets/manifest.json: the upstream source of every diagram.

The bank references each diagram by a local file name that is the first 16
hex characters of the SHA-1 of the upstream URL, so the mapping can be
rebuilt from the scrape cache.  The manifest lets a runner recreate every
diagram from its source and verifies the result against the SHA-256 of the
optimised file that ships with the app.

Run from /workspace/research/tools:  python3 build_assets_manifest.py
"""
import glob
import hashlib
import json
import os
import re
import sys

REPO = '/workspace/repo'
IMG_DIR = '/workspace/app/public/img'
CACHE = '/workspace/research/data'
URL_RE = re.compile(r'https?://(?:app-content|imagex)\.cdn\.examgoal\.net[^"\\\s)<>]+')


def main():
    urls = set()
    for path in glob.glob(os.path.join(CACHE, '**', '*'), recursive=True):
        if not os.path.isfile(path):
            continue
        if os.path.getsize(path) > 60 * 1024 * 1024:
            continue
        try:
            blob = open(path, encoding='utf-8', errors='ignore').read()
        except Exception:
            continue
        for u in URL_RE.findall(blob):
            urls.add(u)
    print('upstream URLs in the scrape cache: %d' % len(urls))

    by_prefix = {}
    for u in urls:
        by_prefix.setdefault(hashlib.sha1(u.encode()).hexdigest()[:16], u)
        # the cache stores HTML-escaped URLs, the downloader unescaped them
        plain = u.replace('&amp;', '&')
        if plain != u:
            by_prefix.setdefault(hashlib.sha1(plain.encode()).hexdigest()[:16], plain)

    files = []
    unmatched = []
    for name in sorted(os.listdir(IMG_DIR)):
        full = os.path.join(IMG_DIR, name)
        digest = hashlib.sha256(open(full, 'rb').read()).hexdigest()
        source = by_prefix.get(name[:16])
        if source is None:
            unmatched.append(name)
            continue
        files.append({'path': 'app/public/img/' + name,
                      'source': source,
                      'sha256': digest,
                      'bytes': os.path.getsize(full)})
    print('mapped %d/%d diagrams (%d without a source in the cache)'
          % (len(files), len(os.listdir(IMG_DIR)), len(unmatched)))
    if unmatched:
        print('  ', unmatched[:10])

    manifest = {
        'note': ('Upstream source of every diagram. scripts/materialize_assets.py '
                 're-downloads them, re-encodes them as 680 px WebP (quality 66) and '
                 'compares the SHA-256 with the value below.'),
        'maxDimension': 680,
        'quality': 66,
        'files': files,
    }
    os.makedirs(os.path.join(REPO, 'assets'), exist_ok=True)
    out = os.path.join(REPO, 'assets', 'manifest.json')
    with open(out, 'w', encoding='utf-8') as f:
        json.dump(manifest, f, ensure_ascii=False, separators=(',', ':'))
    print('wrote %s (%.1f MB)' % (out, os.path.getsize(out) / 1048576))
    return 0


if __name__ == '__main__':
    sys.exit(main())
