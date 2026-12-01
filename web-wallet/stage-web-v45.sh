#!/bin/sh
set -eu
source_dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
dest=${1:?Usage: stage-web-v45.sh EXISTING_EMPTY_DESTINATION}
test -d "$dest"
test -z "$(ls -A "$dest")"
cp -- "$source_dir/wallet.html" "$source_dir/sw.js" "$source_dir/manifest.json" "$dest/"
for entry in crypto-liaura.bundle.js liaura-signer.js liaura-signer.wasm sync-core-v43.js; do
  cp -- "$source_dir/$entry" "$dest/v45-$entry"
done
