#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p dist
xcrun swiftc -swift-version 5 -target arm64-apple-macosx14.0 \
  native/Library.swift native/Reading.swift native/ReviewStore.swift native/Annotation*.swift \
  native/StudyBackup.swift native/StudyTransfer.swift script/StudyChecks.swift -o dist/study-checks
dist/study-checks
