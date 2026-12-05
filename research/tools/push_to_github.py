#!/usr/bin/env python3
"""Push the repository tree to GitHub through the connected GitHub connector.

The connector writes file content verbatim, so every file that is pushed has
to be text.  The diagrams are binary and are materialised by the CI workflow
instead - see scripts/materialize_assets.py.

Batches are kept small enough for the connector's request budget and a batch
that fails is automatically split in half and retried.

Usage:
    python3 push_to_github.py --repo-dir /workspace/repo \
        --owner shubhkantk463-dotcom --repo jee-pyq-studio
"""
import argparse
import json
import os
import subprocess
import sys
import time

SKIP_PREFIXES = ('app/public/img/',)
TOOL = 'connector__github__push_files'


def collect(repo_dir):
    out = []
    for dp, dns, fns in os.walk(repo_dir):
        dns[:] = [d for d in dns if d not in ('node_modules', 'dist', '__pycache__', '.git')]
        for fn in sorted(fns):
            full = os.path.join(dp, fn)
            rel = os.path.relpath(full, repo_dir).replace(os.sep, '/')
            if rel.startswith(SKIP_PREFIXES):
                continue
            if fn.endswith(('.webp', '.png', '.jpg', '.jpeg', '.gif', '.ico', '.woff', '.woff2', '.ttf')):
                continue
            out.append((rel, full))
    return out


def build_args(owner, repo, branch, message, batch):
    files = []
    for rel, full in batch:
        with open(full, 'r', encoding='utf-8') as f:
            files.append({'path': rel, 'content': f.read()})
    return {'owner': owner, 'repo': repo, 'branch': branch, 'message': message, 'files': files}


def call(args, args_file):
    with open(args_file, 'w', encoding='utf-8') as f:
        json.dump(args, f, ensure_ascii=False)
    proc = subprocess.run(['mcode-tools', 'connector', 'call', TOOL, '--args-file', args_file],
                          capture_output=True, text=True, timeout=600)
    return proc.returncode, (proc.stdout or '') + (proc.stderr or '')


def push_batch(owner, repo, branch, message, batch, args_file, depth=0):
    payload = build_args(owner, repo, branch, message, batch)
    size = len(json.dumps(payload, ensure_ascii=False))
    code, out = call(payload, args_file)
    low = out.lstrip().lower()
    ok = (code == 0) and (not low.startswith('error')) and ('"ok":false' not in low)
    if not ok:
        if len(batch) == 1:
            print('  FAILED %s (%s)' % (batch[0][0], out[:300].replace('\n', ' ')))
            return False
        if depth < 8:
            mid = len(batch) // 2
            print('  split %d files -> %d + %d' % (len(batch), mid, len(batch) - mid))
            a = push_batch(owner, repo, branch, message, batch[:mid], args_file, depth + 1)
            b = push_batch(owner, repo, branch, message, batch[mid:], args_file, depth + 1)
            return a and b
        print('  FAILED batch of %d files (%s)' % (len(batch), out[:300].replace('\n', ' ')))
        return False
    return True


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--repo-dir', default='/workspace/repo')
    ap.add_argument('--owner', default='shubhkantk463-dotcom')
    ap.add_argument('--repo', default='jee-pyq-studio')
    ap.add_argument('--branch', default='main')
    ap.add_argument('--max-bytes', type=int, default=4 * 1024 * 1024)
    ap.add_argument('--only', default='', help='push only paths with this prefix')
    ap.add_argument('--message', default='')
    args = ap.parse_args()

    files = collect(args.repo_dir)
    if args.only:
        files = [f for f in files if f[0].startswith(args.only)]
    files.sort(key=lambda f: (not f[0].startswith(('README', 'LICENSE', '.gitignore', '.github')), f[0]))

    batches = []
    cur = []
    cur_bytes = 0
    for rel, full in files:
        size = os.path.getsize(full)
        if cur and cur_bytes + size > args.max_bytes:
            batches.append(cur)
            cur, cur_bytes = [], 0
        cur.append((rel, full))
        cur_bytes += size
    if cur:
        batches.append(cur)

    print('pushing %d files in %d batches' % (len(files), len(batches)))
    args_file = '/tmp/push_args.json'
    ok_all = True
    for i, batch in enumerate(batches, 1):
        msg = args.message or ('feat: add %s' % batch[0][0].split('/')[0])
        t0 = time.time()
        ok = push_batch(args.owner, args.repo, args.branch, msg, batch, args_file)
        print('[%d/%d] %s %d files in %.1fs' % (i, len(batches), 'OK  ' if ok else 'FAIL', len(batch), time.time() - t0),
              flush=True)
        ok_all = ok_all and ok
    print('done, %s' % ('all batches pushed' if ok_all else 'SOME BATCHES FAILED'))
    return 0 if ok_all else 1


if __name__ == '__main__':
    sys.exit(main())
