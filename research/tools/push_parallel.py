#!/usr/bin/env python3
"""Push a directory tree to GitHub through the connected GitHub connector.

The connector can only carry text and rejects requests larger than ~512 KB,
so the tree is split into batches.  Batches are pushed to *separate branches*
and merged back with pull requests - pushing to one branch in parallel
fails, because the reference update is not a fast-forward.

Usage:
    python3 push_parallel.py --dir /workspace/repo --repo jee-pyq-studio --workers 8
"""
import argparse
import json
import os
import subprocess
import sys
import time
import concurrent.futures as cf

TOOL = 'connector__github__push_files'
CALL_TIMEOUT = 300
BINARY_EXT = ('.webp', '.png', '.jpg', '.jpeg', '.gif', '.ico', '.woff', '.woff2', '.ttf', '.zip', '.tar', '.gz')


def connector(tool, args, retries=4):
    p = '/workspace/research/tools/.call_%s.json' % tool.split('__')[-1]
    with open(p, 'w', encoding='utf-8') as f:
        json.dump(args, f, ensure_ascii=False)
    last = ''
    for attempt in range(retries):
        r = subprocess.run(['mcode-tools', 'connector', 'call', tool, '--args-file', p],
                           capture_output=True, text=True, timeout=CALL_TIMEOUT)
        out = (r.stdout or '') + (r.stderr or '')
        low = out.lstrip().lower()
        if r.returncode == 0 and not low.startswith('error'):
            return True, out, ''
        last = out[:200].replace('\n', ' ')
        time.sleep(1.5 * (attempt + 1))
    return False, '', last


def collect(root, skip_prefixes=()):
    out = []
    for dp, dns, fns in os.walk(root):
        dns[:] = [d for d in dns if d not in ('node_modules', 'dist', '__pycache__', '.git')]
        for fn in sorted(fns):
            full = os.path.join(dp, fn)
            rel = os.path.relpath(full, root).replace(os.sep, '/')
            if rel.startswith(skip_prefixes):
                continue
            if fn.lower().endswith(BINARY_EXT):
                continue
            out.append((rel, full, os.path.getsize(full)))
    return out


def push_batch(owner, repo, branch, message, batch, depth=0):
    files = []
    for rel, full, _ in batch:
        with open(full, 'r', encoding='utf-8') as f:
            files.append({'path': rel, 'content': f.read()})
    ok, out, err = connector(TOOL, {'owner': owner, 'repo': repo, 'branch': branch,
                                     'message': message, 'files': files})
    if ok:
        return True
    if len(batch) == 1 or depth > 6:
        print('    FAILED %s :: %s' % (batch[0][0], err), flush=True)
        return False
    mid = len(batch) // 2
    a = push_batch(owner, repo, branch, message, batch[:mid], depth + 1)
    b = push_batch(owner, repo, branch, message, batch[mid:], depth + 1)
    return a and b


def worker(owner, repo, branch, label, batches, stats):
    ok = connector('connector__github__create_branch',
                   {'owner': owner, 'repo': repo, 'branch': branch, 'from_branch': 'main'})[0]
    if not ok:
        print('  %s: branch exists, reusing' % label, flush=True)
    done = 0
    for i, batch in enumerate(batches, 1):
        msg = 'chore(%s): add %d file(s) [%d/%d]' % (label, len(batch), i, len(batches))
        t0 = time.time()
        good = push_batch(owner, repo, branch, msg, batch)
        done += len(batch)
        stats['done'] += len(batch) if good else 0
        stats['failed'] += 0 if good else len(batch)
        print('  %s [%d/%d] %s %d files %.1fs (total %d)' %
              (label, i, len(batches), 'OK ' if good else 'FAIL', len(batch),
               time.time() - t0, stats['done']), flush=True)
    return done


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--dir', required=True)
    ap.add_argument('--owner', default='shubhkantk463-dotcom')
    ap.add_argument('--repo', required=True)
    ap.add_argument('--workers', type=int, default=8)
    ap.add_argument('--max-bytes', type=int, default=440 * 1024)
    ap.add_argument('--label', default='content')
    ap.add_argument('--skip', default='', help='comma separated path prefixes to skip')
    ap.add_argument('--no-merge', action='store_true')
    args = ap.parse_args()

    skip = tuple(p for p in args.skip.split(',') if p)
    files = collect(args.dir, skip)
    total = sum(f[2] for f in files)
    print('%d files, %.1f MB' % (len(files), total / 1048576), flush=True)

    # batches
    batches = []
    cur, cur_bytes = [], 0
    for rel, full, size in files:
        if cur and cur_bytes + size > args.max_bytes:
            batches.append(cur)
            cur, cur_bytes = [], 0
        cur.append((rel, full, size))
        cur_bytes += size
    if cur:
        batches.append(cur)

    # balance batches across workers by file count
    groups = [[] for _ in range(args.workers)]
    for i, b in enumerate(sorted(batches, key=len, reverse=True)):
        groups[i % args.workers].append(b)
    print('%d batches over %d workers' % (len(batches), args.workers), flush=True)

    stats = {'done': 0, 'failed': 0}
    branches = []
    t0 = time.time()
    with cf.ThreadPoolExecutor(max_workers=args.workers) as ex:
        futs = []
        for i, g in enumerate(groups):
            if not g:
                continue
            branch = 'tmp-push-%s-%d' % (args.label, i)
            branches.append(branch)
            futs.append(ex.submit(worker, args.owner, args.repo, branch, 'w%d' % i, g, stats))
        for f in futs:
            f.result()
    print('all branches pushed in %.1f min (%d files, %d failed)' %
          ((time.time() - t0) / 60, stats['done'], stats['failed']), flush=True)

    if args.no_merge:
        print('skipping merge (branches: %s)' % ', '.join(branches))
        return 0

    merged = 0
    for branch in branches:
        ok, out, err = connector('connector__github__create_pull_request',
                                 {'owner': args.owner, 'repo': args.repo, 'base': 'main',
                                  'head': branch, 'title': 'Merge %s' % branch,
                                  'body': 'Automated merge of the published content.', 'draft': False})
        if not ok:
            print('  PR failed for %s :: %s' % (branch, err), flush=True)
            continue
        number = None
        try:
            number = json.loads(json.loads(out)[0]['text']).get('number')
        except Exception:
            pass
        if number is None:
            lo, _ = connector('connector__github__list_pull_requests',
                              {'owner': args.owner, 'repo': args.repo, 'state': 'open'})
            try:
                for pr in json.loads(json.loads(lo)[0]['text']):
                    if pr.get('head', {}).get('ref') == branch:
                        number = pr['number']
                        break
            except Exception:
                pass
        if number is None:
            print('  no PR number for %s' % branch, flush=True)
            continue
        mok, _, merr = connector('connector__github__merge_pull_request',
                                 {'owner': args.owner, 'repo': args.repo, 'pullNumber': number,
                                  'mergeMethod': 'merge'})
        print('  merge %s (PR #%s) -> %s' % (branch, number, 'OK' if mok else 'FAIL ' + merr), flush=True)
        merged += 1 if mok else 0
        time.sleep(1)
    print('merged %d/%d branches' % (merged, len(branches)))
    return 0 if merged == len(branches) else 1


if __name__ == '__main__':
    sys.exit(main())
