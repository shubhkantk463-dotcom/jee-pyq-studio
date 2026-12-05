# Re-push the files that a previous push run failed on.

The publish run logs every terminally failed file as "FAILED <path> :: <error>";
this script collects those paths and pushes them again with a small concurrency
and a longer back-off, so a transient rate limit or reference conflict cannot
silently drop a file.

Usage:
    python3 fill_gaps.py --log /tmp/push_site.log --dir /tmp/pyq_dist \
        --repo shubhkantk463-dotcom.github.io
"""
import argparse
import json
import os
import re
import subprocess
import sys
import time

TOOL = 'connector__github__push_files'
FAIL_RE = re.compile(r'FAILED (\S+) ::')


def connector(tool, args, retries=6):
    p = '/workspace/research/tools/.call_%s.json' % tool.split('__')[-1]
    with open(p, 'w', encoding='utf-8') as f:
        json.dump(args, f, ensure_ascii=False)
    last = ''
    for attempt in range(retries):
        r = subprocess.run(['mcode-tools', 'connector', 'call', tool, '--args-file', p],
                           capture_output=True, text=True, timeout=300)
        out = (r.stdout or '') + (r.stderr or '')
        low = out.lstrip().lower()
        if r.returncode == 0 and not low.startswith('error'):
            return True, ''
        last = out[:160].replace('\n', ' ')
        wait = 25 if ('rate_limited' in low or 'rate limit' in low) else 3 * (attempt + 1)
        time.sleep(wait)
    return False, last


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--log', required=True)
    ap.add_argument('--dir', required=True)
    ap.add_argument('--owner', default='shubhkantk463-dotcom')
    ap.add_argument('--repo', required=True)
    ap.add_argument('--branch', default='main')
    ap.add_argument('--max-bytes', type=int, default=400 * 1024)
    args = ap.parse_args()

    paths = []
    for line in open(args.log, encoding='utf-8', errors='ignore'):
        m = FAIL_RE.search(line)
        if m:
            paths.append(m.group(1))
    paths = sorted(set(paths))
    print('%d failed file(s) in %s' % (len(paths), args.log))
    if not paths:
        return 0

    batches = []
    cur = []
    size = 0
    for rel in paths:
        full = os.path.join(args.dir, rel)
        if not os.path.exists(full):
            print('  missing on disk: %s' % rel)
            continue
        s = os.path.getsize(full)
        if cur and size + s > args.max_bytes:
            batches.append(cur)
            cur, size = [], 0
        cur.append((rel, full))
        size += s
    if cur:
        batches.append(cur)

    failed = []
    for i, batch in enumerate(batches, 1):
        files = []
        for rel, full in batch:
            with open(full, 'r', encoding='utf-8') as f:
                files.append({'path': rel, 'content': f.read()})
        ok, err = connector(TOOL, {'owner': args.owner, 'repo': args.repo, 'branch': args.branch,
                                   'message': 'fix: re-publish %d file(s) [%d/%d]' % (len(batch), i, len(batches)),
                                   'files': files})
        print('[%d/%d] %s %d files %s' % (i, len(batches), 'OK ' if ok else 'FAIL', len(batch),
                                          '' if ok else err), flush=True)
        if not ok:
            failed.extend(rel for rel, _ in batch)
    if failed:
        with open(args.log + '.failed', 'a', encoding='utf-8') as f:
            for rel in failed:
                f.write('FAILED %s :: retry failed\n' % rel)
    print('still failing: %d' % len(failed))
    return 0 if not failed else 1


if __name__ == '__main__':
    sys.exit(main())
