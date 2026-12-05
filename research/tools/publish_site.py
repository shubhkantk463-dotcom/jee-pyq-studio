#!/usr/bin/env python3
"""Prepare the built site for publication on a text-only GitHub connection.

The GitHub connection that writes files can only carry text, so the binary
WebP diagrams cannot be committed as they are.  Every diagram is therefore
wrapped in a tiny SVG document that embeds the WebP as a data URI:

    <svg xmlns="http://www.w3.org/2000/svg" width="W" height="H"
         viewBox="0 0 W H"><image href="data:image/webp;base64,..."
         width="W" height="H"/></svg>

The reference in the bank changes from ``img/<id>.webp`` to
``img/<id>.svg``; the browser renders the embedded image exactly as before,
so the application code does not change and the site still loads nothing from
any third party.  The diagrams that already are SVG (the MathJax formula
images) are copied as they are.

Usage:
    python3 publish_site.py --site /tmp/pyq_dist
"""
import base64
import glob
import os
import re
import shutil
import struct
import sys

from PIL import Image

SVG_HEAD = ('<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" '
            'width="{w}" height="{h}" viewBox="0 0 {w} {h}" '
            'style="max-width:100%;height:auto"><image width="{w}" height="{h}" '
            'href="data:image/webp;base64,{data}"/></svg>')


def wrap(src, dst):
    raw = open(src, 'rb').read()
    with Image.open(src) as im:
        w, h = im.size
    body = SVG_HEAD.format(w=w, h=h, data=base64.b64encode(raw).decode('ascii'))
    with open(dst, 'w', encoding='utf-8') as f:
        f.write(body)
    return len(raw), len(body)


def main():
    site = sys.argv[sys.argv.index('--site') + 1] if '--site' in sys.argv else '/tmp/pyq_dist'
    img_dir = os.path.join(site, 'img')
    if not os.path.isdir(img_dir):
        print('no img folder in %s' % site)
        return 0

    names = sorted(os.listdir(img_dir))
    webps = [n for n in names if n.lower().endswith('.webp')]
    svgs = [n for n in names if n.lower().endswith('.svg')]
    print('wrapping %d webp diagrams (%d svg diagrams copied as they are)'
          % (len(webps), len(svgs)))

    raw_total = 0
    text_total = 0
    for i, name in enumerate(webps, 1):
        src = os.path.join(img_dir, name)
        dst = src[:-5] + '.svg'
        a, b = wrap(src, dst)
        raw_total += a
        text_total += b
        os.remove(src)
        if i % 2000 == 0:
            print('  %d/%d' % (i, len(webps)), flush=True)
    print('diagrams: %.1f MB of webp -> %.1f MB of svg text'
          % (raw_total / 1048576, text_total / 1048576))

    # rewrite every reference in the published JSON
    ref_re = re.compile(r'img/([A-Za-z0-9_.-]+)\.webp')
    files = sorted(glob.glob(os.path.join(site, 'data', '*.json')) +
                   glob.glob(os.path.join(site, 'data', 'papers', '*.json')))
    changed = 0
    for path in files:
        text = open(path, encoding='utf-8').read()
        new = ref_re.sub(lambda m: 'img/%s.svg' % m.group(1), text)
        if new != text:
            with open(path, 'w', encoding='utf-8') as f:
                f.write(new)
            changed += 1
    print('rewrote %d/%d JSON files' % (changed, len(files)))

    total = 0
    for dp, _, fns in os.walk(site):
        for fn in fns:
            total += os.path.getsize(os.path.join(dp, fn))
    print('publishable site: %.1f MB in %d files'
          % (total / 1048576, sum(len(f) for _, _, f in os.walk(site))))
    return 0


if __name__ == '__main__':
    sys.exit(main())
