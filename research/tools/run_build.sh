#!/bin/bash
cd /workspace/research/tools
while true; do
  echo "=== bank build $(date +%T) ===" >> /workspace/research/build.log
  python3 -u build_bank.py >> /workspace/research/build.log 2>&1 && { echo "BUILD OK" >> /workspace/research/build.log; break; }
  sleep 5
done
