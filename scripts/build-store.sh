#!/usr/bin/env bash
# Builds the store uploads in dist/:
#   FixForFlex-chrome-<version>.zip   Chrome Web Store (manifest.json at the zip root)
#   FixForFlex-firefox-<version>.zip  Firefox Add-ons (AMO)
# The Firefox build is the same code with three changes, all made here:
#   1. manifest: background "scripts" instead of a service worker, no "offscreen" permission
#      (Firefox has no offscreen documents; background.js falls back to a minimized window),
#      and browser_specific_settings (add-on id, minimum version, data collection: none).
#   2. content/theme.css: chrome-extension:// font/icon URLs become moz-extension://.
#   3. offscreen/ is left out.
# Needs bash, jq and zip.  Run from anywhere:  bash scripts/build-store.sh
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
v=$(jq -r .version manifest.json)
rm -rf dist/store && mkdir -p dist/store/chrome dist/store/firefox

cp -r manifest.json background.js content offscreen fonts icons ui dist/store/chrome/
cp -r background.js content fonts icons ui dist/store/firefox/
jq '.background = {"scripts": ["content/registry.js", "background.js"]}
    | .permissions -= ["offscreen"]
    | .browser_specific_settings = {"gecko": {
        "id": "fixforflex@hassaan459",
        "strict_min_version": "140.0",
        "data_collection_permissions": {"required": ["none"]}}}' manifest.json > dist/store/firefox/manifest.json
sed -i 's#chrome-extension://__MSG_@@extension_id__#moz-extension://__MSG_@@extension_id__#g' dist/store/firefox/content/theme.css

# Never ship saved FLEX pages or OS junk
for d in dist/store/chrome dist/store/firefox; do
  find "$d" -name '*.html' ! -path '*/ui/*' ! -path '*/offscreen/*' -delete
  find "$d" -depth -type d -name '*_files' -exec rm -rf {} +
  find "$d" \( -name '.DS_Store' -o -name 'Thumbs.db' -o -name 'desktop.ini' \) -delete
done

rm -f dist/FixForFlex-chrome-*.zip dist/FixForFlex-firefox-*.zip
(cd dist/store/chrome && zip -qrX "../../FixForFlex-chrome-$v.zip" .)
(cd dist/store/firefox && zip -qrX "../../FixForFlex-firefox-$v.zip" .)
rm -rf dist/store
echo "Built dist/FixForFlex-chrome-$v.zip and dist/FixForFlex-firefox-$v.zip"
