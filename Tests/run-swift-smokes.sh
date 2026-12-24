#!/bin/sh
# Self-contained local checks; no Firebase or API server.
set -eu
cd "$(dirname "$0")/.."
base=${TMPDIR:-/tmp}
tmp=$(mktemp -d "${base%/}/radar-swift-smokes.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
xcrun swiftc -swift-version 6 -parse-as-library RadarDeEditais/Shared/UI/RadarNotice.swift RadarDeEditais/Shared/UI/RadarFeedback.swift Tests/RadarFeedbackSmoke.swift -o "$tmp/RadarFeedback"
"$tmp/RadarFeedback"
for name in SyncModel SyncStore AccountController AccountRecovery AccountSessionRouter AccountTour SyncRetry; do
  xcrun swiftc -swift-version 6 -parse-as-library \
    RadarDeEditais/Infrastructure/Sync/SyncModel.swift RadarDeEditais/Infrastructure/Sync/SyncStore.swift \
    RadarDeEditais/Infrastructure/Sync/SyncAPI.swift RadarDeEditais/Infrastructure/Sync/SyncEngine.swift \
    RadarDeEditais/Features/Account/AccountController.swift RadarDeEditais/Features/Account/AccountSessionRouter.swift \
    RadarDeEditais/Features/Account/FirebaseAccountState.swift \
    "Tests/${name}Smoke.swift" -o "$tmp/$name"
  "$tmp/$name"
done
for name in CatalogFilters CatalogListVIP CatalogDetailVIP; do
  xcrun swiftc -swift-version 6 -parse-as-library \
    RadarDeEditais/Shared/Domain/Domain.swift RadarDeEditais/Features/Catalog/CatalogFilters.swift \
    RadarDeEditais/Features/Catalog/CatalogFilterLabels.swift \
    RadarDeEditais/Features/Catalog/CatalogAPI.swift RadarDeEditais/Features/Catalog/CatalogListVIP.swift \
    RadarDeEditais/Features/Catalog/CatalogDetailVIP.swift "Tests/${name}Smoke.swift" -o "$tmp/$name"
  "$tmp/$name"
done
