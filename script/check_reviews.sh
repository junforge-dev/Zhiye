#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p dist
xcrun swiftc -swift-version 5 -O native/Library.swift native/ReviewStore.swift native/ReviewAlerts.swift \
  script/TestReviewCenter.swift script/ReviewChecks.swift -o dist/review-checks
dist/review-checks
