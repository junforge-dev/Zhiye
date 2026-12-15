#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p dist
xcrun swiftc -swift-version 5 -O native/Library.swift native/Reading.swift script/LibraryChecks.swift -o dist/library-checks
dist/library-checks "$PWD/dist"

