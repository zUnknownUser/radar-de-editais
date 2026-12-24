#!/bin/sh
# Self-contained local checks; no Firebase or API server.
set -eu
cd "$(dirname "$0")/.."
base=${TMPDIR:-/tmp}
tmp=$(mktemp -d "${base%/}/radar-swift-smokes.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
for name in SyncModel SyncStore AccountController AccountRecovery AccountSessionRouter SyncRetry; do
  xcrun swiftc -swift-version 6 -parse-as-library \
    RadarDeEditais/SyncModel.swift RadarDeEditais/SyncStore.swift \
    RadarDeEditais/SyncAPI.swift RadarDeEditais/SyncEngine.swift \
    RadarDeEditais/AccountController.swift RadarDeEditais/AccountSessionRouter.swift \
    "Tests/${name}Smoke.swift" -o "$tmp/$name"
  "$tmp/$name"
done
