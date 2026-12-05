#!/usr/bin/env python3
"""Shrink the site to fit the deployment size limit.

The static host accepts an archive of at most 200 MB.  The first build was
476 MB, so:

  * every diagram is re-encoded (max edge 680 px, WebP quality 66).  The
    diagrams are line art and text, so this is visually indistinguishable from
    the 1100 px / q85 originals at the size they are actually displayed, and
    the file names are unchanged so no reference has to be rewritten.
  * the per-question ``images`` array is dropped from the paper files - the
    app renders the ``<img>`` tags inside the HTML and never reads that array.

Run from /workspace/app:  python3 ../research/tools/shrink_for_deploy.py
"""
import os
import io
import json
import glob
import shutil
import sys
from concurrent.futures import ProcessPoolExecutor, as_completed

from PIL import Image

APP = '/workspace/app'
IMG_DIR = os.path.join(APP, 'public', 'img')
PAPER_DIR = os.path.join(APP, 'public', 'data', 'papers')
STAGE = '/tmp/pyq_shrink'
MAXDIM = 680
QUALITY = 66


def convert_one(args):
    src, dst = args
    try:
        im = Image.open(src)
        im.load()
        im = im.convert('RGB')
        w, h = im.size
        sc = MAXDIM / max(w, h)
        if sc < 1:
            im = im.resize((max(1, int(round(w * sc))), max(1, int(round(h * sc)))), Image.LANCZOS)
        im.save(dst, 'WEBP', quality=QUALITY, method=4)
        return (src, dst, os.path.getsize(src), os.path.getsize(dst), None)
    except Exception as e:
        return (src, dst, 0, 0, repr(e))


def main():
    # ---- 1. drop the unused per-question images array ---------------------
    files = sorted(glob.glob(os.path.join(PAPER_DIR, '*.json')))
    stripped = 0
    for path in files:
        body = json.load(open(path, encoding='utf-8'))
        dirty = False
        for q in body.values():
            if q.get('images'):
                del q['images']
                dirty = True
        if dirty:
            with open(path, 'w', encoding='utf-8') as f:
                json.dump(body, f, ensure_ascii=False, separators=(',', ':'))
            stripped += 1
    print('dropped the unused images array from %d papers' % stripped)

    # ---- 2. re-encode the diagrams ----------------------------------------
    if os.path.isdir(STAGE):
        shutil.rmtree(STAGE)
    os.makedirs(STAGE, exist_ok=True)
    srcs = sorted(f for f in os.listdir(IMG_DIR) if f.endswith('.webp'))
    svgs = sorted(f for f in os.listdir(IMG_DIR) if f.endswith('.svg'))
    before = sum(os.path.getsize(os.path.join(IMG_DIR, f)) for f in srcs)
    jobs = [(os.path.join(IMG_DIR, f), os.path.join(STAGE, f)) for f in srcs]

    errors = []
    done = 0
    workers = max(2, min(4, os.cpu_count() or 2))
    print('re-encoding %d diagrams with %d workers...' % (len(jobs), workers), flush=True)
    with ProcessPoolExecutor(max_workers=workers) as ex:
        futs = [ex.submit(convert_one, j) for j in jobs]
        for fut in as_completed(futs):
            s, d, o, n, err = fut.result()
            done += 1
            if err:
                errors.append((s, err))
            if done % 1500 == 0:
                print('  %d/%d' % (done, len(jobs)), flush=True)
    after = sum(os.path.getsize(os.path.join(STAGE, f)) for f in os.listdir(STAGE))
    print('re-encoded %d diagrams  %.1f MB -> %.1f MB  (errors=%d)'
          % (len(jobs), before / 1048576, after / 1048576, len(errors)))
    for e in errors[:10]:
        print('  ERROR', e)
    if errors:
        print('aborting: leaving the current images in place')
        return 1

    # ---- 3. swap them in ---------------------------------------------------
    for f in srcs:
        shutil.move(os.path.join(STAGE, f), os.path.join(IMG_DIR, f))
    shutil.rmtree(STAGE, ignore_errors=True)
    final = sum(os.path.getsize(os.path.join(IMG_DIR, f))
                for f in os.listdir(IMG_DIR) if f.endswith('.webp'))
    print('image dir now %.1f MB (%d webp + %d svg)'
          % (final / 1048576, len(srcs), len(svgs)))

    # ---- 4. every reference must still resolve ----------------------------
    ref_re = __import__('re').compile(r'img/([A-Za-z0-9_-]+\.[A-Za-z0-9]+)')
    on_disk = set(os.listdir(IMG_DIR))
    missing = set()
    n = 0
    for path in files:
        s = open(path, encoding='utf-8').read()
        for m in ref_re.finditer(s):
            n += 1
            if m.group(1) not in on_disk:
                missing.add(m.group(1))
    print('verification: %d references, %d missing' % (n, len(missing)))
    if missing:
        print('  MISSING:', sorted(missing)[:20])
        return 1
    print('OK: every referenced image exists.')
    return 0


if __name__ == '__main__':
    sys.exit(main())