#!/bin/bash
cd /workspace/research/tools
while true; do
  total=$(python3 -c "import json;m=json.load(open('/workspace/research/manifest.json'));print(len(m))")
  have=$(find /workspace/research/data -name '*.json' | wc -l)
  if [ "$have" -ge "$total" ]; then
    echo "ALL DONE: $have/$total" >> /workspace/research/scrape.log
    break
  fi
  echo "=== resuming at $have/$total ===" >> /workspace/research/scrape.log
  WORKERS=10 python3 -u scrape.py >> /workspace/research/scrape.log 2>&1
  sleep 3
done
