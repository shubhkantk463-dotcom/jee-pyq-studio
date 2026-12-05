#!/usr/bin/env python3
"""Optimise the diagram set and rewrite every reference in the bank.

Why
---
The raw diagram set is ~2.5 GB (10 870 raster + 91 SVG).  Most of it is 2430 px
wide page-fragment scans carrying a tiled watermark, shown in the app inside a
~700 px column, so the extra pixels are wasted and the upload is absurd.

What it does
------------
1. Copies every diagram to local disk (the workspace filesystem is network
   storage and is slow for many small files; local disk is ~1000x faster).
2. Flattens each raster onto white, downsizes the longest edge to <= MAXDIM
   and re-encodes it as WebP.
3. Copies the WebP set back and swaps it in.
4. Rewrites every image reference in the generated bank JSON.
5. Re-reads the rewritten JSON and asserts every referenced file exists.

Run from /workspace/app:  python3 ../research/tools/optimize_images.py [--purge]
"""
import os
import re
import sys
import json
import glob
import shutil
import threading
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor, as_completed

from PIL import Image

APP = '/workspace/app'
IMG_DIR = os.path.join(APP, 'public', 'img')
DATA_DIR = os.path.join(APP, 'public', 'data')
STAGE = '/tmp/pyq_stage'
MAXDIM = 1100
QUALITY = 85
RASTER_EXT = ('.png', '.jpg', '.jpeg', '.webp')


def convert_one(args):
    """Flatten, downsize and re-encode one raster. Runs in a worker process."""
    src, dst = args
    try:
        im = Image.open(src)
        im.load()
        if im.mode in ('RGBA', 'LA', 'P'):
            im = im.convert('RGBA')
            bg = Image.new('RGBA', im.size, (255, 255, 255, 255))
            im = Image.alpha_composite(bg, im).convert('RGB')
        else:
            im = im.convert('RGB')
        w, h = im.size
        m = max(w, h)
        if m > MAXDIM:
            factor = int(m // MAXDIM)
            if factor >= 2:
                im = im.reduce(factor)
            w, h = im.size
            m = max(w, h)
            if m > MAXDIM:
                sc = MAXDIM / m
                im = im.resize((max(1, int(round(w * sc))), max(1, int(round(h * sc)))), Image.LANCZOS)
        im.save(dst, 'WEBP', quality=QUALITY, method=2)
        return (src, dst, os.path.getsize(src), os.path.getsize(dst), None)
    except Exception as e:  # pragma: no cover - defensive
        return (src, dst, 0, 0, repr(e))


def copy_many(pairs, workers=16):
    """Copy (src, dst) pairs with a thread pool - the storage is latency bound."""
    done = [0]
    lock = threading.Lock()
    total = len(pairs)

    def one(pair):
        s, d = pair
        os.makedirs(os.path.dirname(d), exist_ok=True)
        shutil.copyfile(s, d)
        with lock:
            done[0] += 1
            if done[0] % 2000 == 0:
                print('  copied %d/%d' % (done[0], total), flush=True)

    with ThreadPoolExecutor(max_workers=workers) as ex:
        list(ex.map(one, pairs))
    print('  copied %d/%d' % (done[0], total), flush=True)


def main():
    purge = '--purge' in sys.argv
    files = sorted(os.listdir(IMG_DIR))
    raster = [f for f in files if f.lower().endswith(RASTER_EXT)]
    svg = [f for f in files if f.lower().endswith('.svg')]
    other = [f for f in files if f not in raster and f not in svg]
    print('raster=%d svg=%d other=%d' % (len(raster), len(svg), len(other)))

    src_dir = os.path.join(STAGE, 'src')
    out_dir = os.path.join(STAGE, 'out')
    for d in (src_dir, out_dir):
        os.makedirs(d, exist_ok=True)

    # ---- 1. stage the sources on local disk -----------------------------
    # Sources that are already staged are kept: the conversion results are
    # reused, which makes an interrupted run cheap to resume.
    to_stage = [f for f in raster if not os.path.exists(os.path.join(src_dir, f))]
    if to_stage:
        print('staging %d sources on local disk...' % len(to_stage), flush=True)
        copy_many([(os.path.join(IMG_DIR, f), os.path.join(src_dir, f)) for f in to_stage], workers=24)
    svg_missing = [f for f in svg if not os.path.exists(os.path.join(out_dir, f))]
    if svg_missing:
        copy_many([(os.path.join(IMG_DIR, f), os.path.join(out_dir, f)) for f in svg_missing], workers=8)

    # ---- 2. convert ------------------------------------------------------
    jobs = []
    reused = 0
    for f in raster:
        stem = os.path.splitext(f)[0]
        dst = os.path.join(out_dir, stem + '.webp')
        if os.path.exists(dst) and os.path.getsize(dst) > 200:
            reused += 1
            continue
        jobs.append((os.path.join(src_dir, f), dst))
    if reused:
        print('reusing %d already-converted images' % reused)
    before = sum(os.path.getsize(j[0]) for j in jobs)

    errors = []
    done = 0
    workers = max(2, min(4, (os.cpu_count() or 2)))
    print('converting with %d workers...' % workers, flush=True)
    with ProcessPoolExecutor(max_workers=workers) as ex:
        futs = [ex.submit(convert_one, j) for j in jobs]
        for fut in as_completed(futs):
            src, dst, o, n, err = fut.result()
            done += 1
            if err:
                errors.append((src, err))
            if done % 1000 == 0:
                print('  converted %d/%d' % (done, len(jobs)), flush=True)
    after = sum(os.path.getsize(os.path.join(out_dir, f)) for f in os.listdir(out_dir))
    print('converted %d files  %.1f MB -> %.1f MB  (errors=%d)'
          % (len(jobs), before / 1048576, after / 1048576, len(errors)))
    for e in errors[:20]:
        print('  ERROR', e)
    if errors:
        print('aborting: conversion errors, leaving the original set in place')
        return 1

    # ---- 3. copy back and swap ------------------------------------------
    print('copying the optimised set back...', flush=True)
    new_dir = os.path.join(APP, 'public', 'img_new')
    if os.path.isdir(new_dir):
        shutil.rmtree(new_dir)
    os.makedirs(new_dir, exist_ok=True)
    out_files = sorted(os.listdir(out_dir))
    copy_many([(os.path.join(out_dir, f), os.path.join(new_dir, f)) for f in out_files], workers=24)
    # the svg files were staged into out_dir already and copied along

    old_dir = os.path.join(APP, 'public', 'img_old')
    if os.path.isdir(old_dir):
        shutil.rmtree(old_dir)
    os.rename(IMG_DIR, old_dir)
    os.rename(new_dir, IMG_DIR)
    print('new img dir: %d files' % len(os.listdir(IMG_DIR)))

    # ---- 4. rewrite references ------------------------------------------
    renamed = {}
    for f in raster:
        stem = os.path.splitext(f)[0]
        renamed[stem] = stem + '.webp'
    ext_re = re.compile(r'(img/)([A-Za-z0-9_-]+)\.(?:png|jpg|jpeg|webp)')

    def fix(text):
        return ext_re.sub(lambda m: m.group(1) + renamed.get(m.group(2), m.group(2) + '.webp'), text)

    targets = sorted(glob.glob(os.path.join(DATA_DIR, 'papers', '*.json'))) \
        + sorted(glob.glob(os.path.join(DATA_DIR, 'qindex-*.json'))) \
        + [os.path.join(DATA_DIR, 'meta.json')]
    changed = 0
    for t in targets:
        if not os.path.exists(t):
            continue
        s = open(t, encoding='utf-8').read()
        n = fix(s)
        if n != s:
            open(t, 'w', encoding='utf-8').write(n)
            changed += 1
    print('rewrote references in %d/%d json files' % (changed, len(targets)))

    # ---- 5. verify -------------------------------------------------------
    ref_re = re.compile(r'img/([A-Za-z0-9_-]+\.[A-Za-z0-9]+)')
    missing = set()
    referenced = set()
    total_refs = 0
    for t in targets:
        if not os.path.exists(t):
            continue
        s = open(t, encoding='utf-8').read()
        for m in ref_re.finditer(s):
            total_refs += 1
            referenced.add(m.group(1))
            if not os.path.exists(os.path.join(IMG_DIR, m.group(1))):
                missing.add(m.group(1))
    on_disk = set(os.listdir(IMG_DIR))
    orphans = on_disk - referenced
    print('verification: %d references, %d distinct images, %d missing, %d unreferenced'
          % (total_refs, len(referenced), len(missing), len(orphans)))
    if missing:
        print('  MISSING (first 20):', sorted(missing)[:20])
        return 1
    if orphans:
        print('  ORPHANS (first 20):', sorted(orphans)[:20])
    print('OK: every referenced image exists on disk.')

    if purge:
        shutil.rmtree(old_dir)
        print('purged originals')
    else:
        print('originals kept at', old_dir)
    return 0


if __name__ == '__main__':
    sys.exit(main())