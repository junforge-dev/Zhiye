#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p dist
xcrun swiftc -swift-version 5 -target arm64-apple-macosx14.0 \
  native/Library.swift native/Reading.swift \
  native/AnnotationLocations.swift native/AnnotationStore.swift \
  script/AnnotationStoreChecks.swift -o dist/annotation-checks
dist/annotation-checks
