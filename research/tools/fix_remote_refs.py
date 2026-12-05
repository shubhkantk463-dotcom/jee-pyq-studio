#!/usr/bin/env python3
"""Remove every remaining remote image reference from the question bank.

``build_bank.localise_images`` repointed the ``src`` and ``data-orsrc``
attributes of every diagram at the copy we host, but the responsive
``srcset`` attribute of the same ``<img>`` tag and the ``<source>`` elements
of the surrounding ``<picture>`` still list the upstream CDN variants
(``app-content.cdn.examgoal.net`` / ``imagex.cdn.examgoal.net``).
A browser prefers ``srcset`` over ``src``, so the site was still hot-linking
ExamSIDE for every diagram it rendered.

This script

  1. keeps only the local candidates inside every ``srcset`` (the width
     descriptors are dropped as well, the local copy is a single 680 px file),
  2. removes the ``<source>`` elements, their diagram is the local ``<img>``
     inside the same ``<picture>``,
  3. downloads the handful of ``<img>`` tags that were never localised and
     stores them as WebP (680 px / q66, like the rest of the library),
  4. verifies that no HTML string in the bank references a remote resource.

Run from /workspace/research/tools:  python3 fix_remote_refs.py
"""
import os
import re
import json
import glob
import hashlib
import urllib.request
import sys
from concurrent.futures import ThreadPoolExecutor

from PIL import Image

APP = '/workspace/app'
IMG_DIR = os.path.join(APP, 'public', 'img')
DATA_DIR = os.path.join(APP, 'public', 'data')
PAPER_DIR = os.path.join(DATA_DIR, 'papers')
UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'
MAXDIM = 680
QUALITY = 66

REMOTE_RE = re.compile(r'https?://(?:app-content|imagex)\.cdn\.examgoal\.net[^"\\ )<]*')
SOURCE_RE = re.compile(r'<source\b[^>]*>', re.I)
IMG_RE = re.compile(r'<img\b[^>]*>', re.I)
SRCSET_RE = re.compile(r'\ssrcset\s*=\s*"([^"]*)"', re.I)
URL_ATTR_RE = re.compile(r'\s(?:src|data-orsrc|data-src|data-original|orsrc)\s*=\s*"([^"]*)"', re.I)


def local_name(url):
    return hashlib.sha1(url.encode()).hexdigest()[:16] + '.webp'


def fetch(url):
    """Download ``url`` and store it as a 680 px WebP; returns the local path."""
    ext = '.png'
    m = re.search(r'\.(png|jpe?g|gif|webp|svg)(?:\?|$)', url, re.I)
    if m:
        ext = '.' + m.group(1).lower()
    raw_name = hashlib.sha1(url.encode()).hexdigest()[:16] + ext
    raw_path = os.path.join(IMG_DIR, raw_name)
    out_name = local_name(url)
    out_path = os.path.join(IMG_DIR, out_name)
    if os.path.exists(out_path) and os.path.getsize(out_path) > 200:
        return 'img/' + out_name
    try:
        if not os.path.exists(raw_path):
            req = urllib.request.Request(url, headers={'User-Agent': UA,
                                                       'Referer': 'https://questions.examside.com/'})
            with urllib.request.urlopen(req, timeout=45) as r:
                data = r.read()
            if len(data) < 200 or not data.startswith((b'\x89PNG', b'\xff\xd8', b'GIF', b'RIFF')):
                return None
            with open(raw_path, 'wb') as f:
                f.write(data)
        im = Image.open(raw_path)
        im.load()
        if im.mode not in ('RGB', 'RGBA'):
            im = im.convert('RGB')
        w, h = im.size
        sc = MAXDIM / max(w, h)
        if sc < 1:
            im = im.resize((max(1, int(round(w * sc))), max(1, int(round(h * sc)))), Image.LANCZOS)
        im.save(out_path, 'WEBP', quality=QUALITY, method=4)
        os.remove(raw_path)
        return 'img/' + out_name
    except Exception as exc:  # noqa: BLE001
        print('  download failed: %s (%r)' % (url[:110], exc))
        return None


def fix_srcset(value):
    """Keep only the local candidates of a srcset, without width descriptors."""
    kept = []
    for cand in value.split(','):
        cand = cand.strip()
        if not cand or REMOTE_RE.search(cand):
            continue
        kept.append(cand.split()[0])          # drop the "1000w" descriptor
    if not kept:
        return None
    return ', '.join(kept)


def fix_tag(m, mapping):
    tag = m.group(0)
    # 1. srcset -> local candidates only
    def repl_srcset(mm):
        kept = fix_srcset(mm.group(1))
        return '' if kept is None else ' srcset="%s"' % kept
    tag = SRCSET_RE.sub(repl_srcset, tag)
    # 2. src / data-* -> the local copy
    urls = [u for u in URL_ATTR_RE.findall(tag) if REMOTE_RE.search(u)]
    if urls:
        local = None
        for u in urls:
            if mapping.get(u):
                local = mapping[u]
                break
        if local:
            for u in urls:
                tag = tag.replace(u, local)
    return tag


def transform_text(text, mapping):
    if not text or ('<img' not in text and '<source' not in text):
        return text
    text = IMG_RE.sub(lambda m: fix_tag(m, mapping), text)
    text = SOURCE_RE.sub('', text)          # the local <img> carries the diagram
    return text


def walk(obj, mapping):
    if isinstance(obj, dict):
        return {k: walk(v, mapping) for k, v in obj.items()}
    if isinstance(obj, list):
        return [walk(v, mapping) for v in obj]
    if isinstance(obj, str):
        return transform_text(obj, mapping)
    return obj


def main():
    files = sorted(glob.glob(os.path.join(PAPER_DIR, '*.json')))
    targets = set()
    for path in files:
        blob = json.dumps(json.load(open(path, encoding='utf-8')), ensure_ascii=False).replace('\\"', '"')
        for tag in IMG_RE.findall(blob):
            for u in URL_ATTR_RE.findall(tag):
                if REMOTE_RE.search(u):
                    targets.add(u)
    print('images to fetch: %d' % len(targets), flush=True)

    mapping = {}
    with ThreadPoolExecutor(max_workers=6) as ex:
        for url, local in zip(sorted(targets), ex.map(fetch, sorted(targets))):
            mapping[url] = local
    ok = {u: v for u, v in mapping.items() if v}
    print('fetched %d/%d' % (len(ok), len(targets)), flush=True)

    changed = 0
    for path in files:
        body = json.load(open(path, encoding='utf-8'))
        new = walk(body, ok)
        if json.dumps(new, ensure_ascii=False) != json.dumps(body, ensure_ascii=False):
            with open(path, 'w', encoding='utf-8') as f:
                json.dump(new, f, ensure_ascii=False, separators=(',', ':'))
            changed += 1
    print('rewrote %d papers' % changed, flush=True)

    # ---- verification ----------------------------------------------------
    left = 0
    for path in files + sorted(glob.glob(os.path.join(DATA_DIR, '*.json'))):
        blob = open(path, encoding='utf-8').read()
        left += len(REMOTE_RE.findall(blob))
    print('remaining remote image URLs in data/: %d' % left)
    return 0 if left == 0 else 1


if __name__ == '__main__':
    sys.exit(main())
