#!/usr/bin/env python3
"""Inline every diagram into the built site as a data URI.

The site is published to a GitHub user-site repository, and the GitHub
connection that writes files is text-only: binary blobs cannot be committed,
so the diagrams have to travel as text.  This script rewrites every
``img/<name>`` reference inside the published JSON into an inline
``data:image/webp;base64,...`` URI and removes the image folder afterwards.

The result is a completely self-contained site - it still loads zero bytes
from any third party - at the price of a larger repository.

Usage:
    python3 inline_images.py --site /tmp/pyq_dist
"""
import base64
import glob
import json
import os
import re
import shutil
import sys

REF_RE = re.compile(r'img/([A-Za-z0-9_.-]+\.[A-Za-z0-9]+)')
MIME = {'.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.gif': 'image/gif'}


def main():
    site = sys.argv[sys.argv.index('--site') + 1] if '--site' in sys.argv else '/tmp/pyq_dist'
    img_dir = os.path.join(site, 'img')
    if not os.path.isdir(img_dir):
        print('no img folder in %s - nothing to inline' % site)
        return 0

    files = sorted(os.listdir(img_dir))
    uris = {}
    for name in files:
        raw = open(os.path.join(img_dir, name), 'rb').read()
        mime = MIME.get(os.path.splitext(name)[1].lower(), 'application/octet-stream')
        uris[name] = 'data:%s;base64,%s' % (mime, base64.b64encode(raw).decode('ascii'))
    print('prepared %d data URIs (%.1f MB of binary -> %.1f MB of base64)'
          % (len(uris), sum(os.path.getsize(os.path.join(img_dir, f)) for f in files) / 1048576,
             sum(len(v) for v in uris.values()) / 1048576))

    total = 0
    biggest = (0, '')
    for path in sorted(glob.glob(os.path.join(site, 'data', '*.json')) +
                       glob.glob(os.path.join(site, 'data', 'papers', '*.json'))):
        text = open(path, encoding='utf-8').read()
        missing = [n for n in set(REF_RE.findall(text)) if n not in uris]
        if missing:
            print('  WARNING %s references %d unknown image(s)' % (os.path.basename(path), len(missing)))
        for name, uri in uris.items():
            if 'img/' + name in text:
                text = text.replace('img/' + name, uri)
        with open(path, 'w', encoding='utf-8') as f:
            f.write(text)
        size = os.path.getsize(path)
        total += size
        if size > biggest[0]:
            biggest = (size, os.path.basename(path))
    print('rewrote %d JSON files, %.1f MB total; largest file: %s (%.2f MB)'
          % (len(glob.glob(os.path.join(site, 'data', '*.json')) +
                 glob.glob(os.path.join(site, 'data', 'papers', '*.json'))),
             total / 1048576, biggest[1], biggest[0] / 1048576))

    shutil.rmtree(img_dir, ignore_errors=True)
    print('removed the image folder - the site is now self contained')
    return 0


if __name__ == '__main__':
    sys.exit(main())
