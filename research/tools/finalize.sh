#!/bin/bash
# Wait for the scrape to finish, then rebuild the bank, cross-check and build the app.
set -u
cd /workspace/research/tools

echo "[finalize] waiting for scrape..."
while true; do
  have=$(find /workspace/research/data -name '*.json' | wc -l)
  total=$(python3 -c "import json;print(len(json.load(open('/workspace/research/manifest.json'))))")
  if [ "$have" -ge "$total" ]; then break; fi
  sleep 20
done
echo "[finalize] scrape complete: $have/$total"

echo "[finalize] cross-checking official answer keys..."
python3 -u crosscheck.py > /workspace/research/crosscheck.log 2>&1
tail -6 /workspace/research/crosscheck.log

echo "[finalize] building question bank..."
python3 -u build_bank.py > /workspace/research/build.log 2>&1
tail -6 /workspace/research/build.log

echo "[finalize] building app..."
cd /workspace/app
rm -rf dist
npx vite build > /workspace/research/vite.log 2>&1
echo "vite exit=$?"
tail -12 /workspace/research/vite.log
echo "[finalize] done"
