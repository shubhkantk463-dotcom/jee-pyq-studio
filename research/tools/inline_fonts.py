#!/usr/bin/env python3
"""Embed the KaTeX web fonts into the stylesheet as data URIs.

The fonts are binary files, and the GitHub connection that publishes the
site can only carry text.  Every KaTeX face is therefore inlined into the
stylesheet as a ``data:font/woff2`` URI and the original font files are
removed.  The woff/ttf fallbacks are dropped as well - every current
browser takes the woff2.

Usage:
    python3 inline_fonts.py --site /tmp/pyq_dist
"""
import base64
import glob
import os
import re
import sys


def main():
    site = sys.argv[sys.argv.index('--site') + 1] if '--site' in sys.argv else '/tmp/pyq_dist'
    assets = os.path.join(site, 'assets')
    css_files = glob.glob(os.path.join(assets, '*.css'))
    if not css_files:
        print('no stylesheet found')
        return 0

    fonts = {}
    for path in glob.glob(os.path.join(assets, '*.woff2')):
        fonts[os.path.basename(path)] = base64.b64encode(open(path, 'rb').read()).decode('ascii')
    print('embedded %d woff2 faces (%.1f MB of font data)'
          % (len(fonts), sum(len(v) for v in fonts.values()) / 1048576))

    for css_path in css_files:
        css = open(css_path, encoding='utf-8').read()
        before = len(css)
        css = re.sub(r',url\(\./[^)]+\.(?:woff|ttf)\) format\("(?:woff|truetype)"\)', '', css)
        css = re.sub(r'url\(\./([^)"\']+\.woff2)\)',
                     lambda m: 'url(data:font/woff2;base64,%s)' % fonts.get(m.group(1), ''), css)
        with open(css_path, 'w', encoding='utf-8') as f:
            f.write(css)
        print('%s: %.1f KB -> %.1f KB' % (os.path.basename(css_path), before / 1024, len(css) / 1024))

    removed = 0
    for path in glob.glob(os.path.join(assets, '*.woff2')) + glob.glob(os.path.join(assets, '*.woff')) \
            + glob.glob(os.path.join(assets, '*.ttf')):
        os.remove(path)
        removed += 1
    print('removed %d font files' % removed)
    return 0


if __name__ == '__main__':
    sys.exit(main())
