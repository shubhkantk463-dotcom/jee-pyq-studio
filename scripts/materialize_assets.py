#!/usr/bin/env python3
"""Materialise the self-hosted diagrams into app/public/img.

The bank references every diagram by a local path (img/<id>.webp).  The
files themselves are binary, so they are not part of the text-only source
tree; this script rebuilds them on a machine that has network access.

Two sources are supported:

  --tarball-url URL      a tarball holding the already-optimised WebP files
                         (used for the one-off bootstrap of the repository)
  assets/manifest.json   the upstream URL of every diagram plus the SHA-256 of
                         the optimised file - used to rebuild them from scratch

Usage:
    python3 scripts/materialize_assets.py --tarball-url <url> [--tarball-sha256 <hex>]
    python3 scripts/materialize_assets.py
"""

import argparse
import concurrent.futures
import hashlib
import io
import json
import os
import sys
import tarfile
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IMG_DIR = os.path.join(ROOT, "app", "public", "img")
MANIFEST = os.path.join(ROOT, "assets", "manifest.parts.json")
UA = ("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) "
      "Chrome/124.0 Safari/537.36")
MAXDIM = 680
QUALITY = 66


def fetch(url, referer="https://questions.examside.com/"):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Referer": referer})
    with urllib.request.urlopen(req, timeout=60) as resp:
        return resp.read()


def from_tarball(url, sha256):
    print("downloading tarball %s" % url[:120])
    blob = fetch(url)
    if sha256:
        digest = hashlib.sha256(blob).hexdigest()
        if digest.lower() != sha256.lower():
            raise SystemExit("tarball sha256 mismatch: %s != %s" % (digest, sha256))
        print("sha256 verified")
    os.makedirs(IMG_DIR, exist_ok=True)
    count = 0
    with tarfile.open(fileobj=io.BytesIO(blob), mode="r:gz") as tf:
        for member in tf.getmembers():
            if not member.isfile():
                continue
            name = os.path.basename(member.name)
            if not name:
                continue
            data = tf.extractfile(member).read()
            with open(os.path.join(IMG_DIR, name), "wb") as fh:
                fh.write(data)
            count += 1
    print("extracted %d files into %s" % (count, IMG_DIR))


def from_manifest():
    from PIL import Image

    manifest = json.load(open(MANIFEST, encoding="utf-8"))
    items = manifest["files"]
    if "parts" in manifest:
        # the manifest is published in parts (see research/tools/
        # split_assets_manifest.py), so it has to be reassembled first
        items = []
        for part in manifest["parts"]:
            items.extend(json.load(open(os.path.join(os.path.dirname(MANIFEST), part),
                                       encoding="utf-8")))
    os.makedirs(IMG_DIR, exist_ok=True)
    print("rebuilding %d diagrams from the upstream sources" % len(items))

    def one(item):
        name = os.path.basename(item["path"])
        dest = os.path.join(IMG_DIR, name)
        try:
            raw = fetch(item["source"])
        except Exception as exc:
            return name, "download failed: %r" % exc
        try:
            im = Image.open(io.BytesIO(raw))
            im.load()
            if im.mode not in ("RGB", "RGBA"):
                im = im.convert("RGB")
            w, h = im.size
            scale = MAXDIM / max(w, h)
            if scale < 1:
                im = im.resize((max(1, int(round(w * scale))),
                                max(1, int(round(h * scale)))), Image.LANCZOS)
            im.save(dest, "WEBP", quality=QUALITY, method=4)
        except Exception as exc:
            return name, "convert failed: %r" % exc
        if item.get("sha256"):
            digest = hashlib.sha256(open(dest, "rb").read()).hexdigest()
            if digest != item["sha256"]:
                return name, "sha256 differs (the encoder version changed)"
        return name, "ok"

    failures = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        for name, status in pool.map(one, items):
            if status != "ok":
                failures += 1
                print("  %s: %s" % (name, status))
    print("done, %d file(s) needed attention" % failures)
    return 1 if failures else 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tarball-url", default="")
    ap.add_argument("--tarball-sha256", default="")
    args = ap.parse_args()

    os.makedirs(IMG_DIR, exist_ok=True)
    if args.tarball_url:
        from_tarball(args.tarball_url, args.tarball_sha256)
        return 0
    if os.path.exists(MANIFEST):
        return from_manifest()
    print("nothing to do: pass --tarball-url or provide assets/manifest.json")
    return 1


if __name__ == "__main__":
    sys.exit(main())
