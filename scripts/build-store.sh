#!/usr/bin/env bash
# Builds the store uploads in dist/:
#   FixForFlex-chrome-<version>.zip   Chrome Web Store (manifest.json at the zip root)
#   FixForFlex-firefox-<version>.zip  Firefox Add-ons (AMO)
# The Firefox build is the same code with two changes, all made here:
#   1. manifest: background "scripts" instead of a service worker, no "offscreen" permission
#      (Firefox has no offscreen documents; background.js falls back to a minimized window),
#      plus "cookies" and "contextualIdentities" for the popup's sign-in check (a throwaway container),
#      and browser_specific_settings (add-on id, minimum version, optional survey data).
#   2. content/theme.css: chrome-extension:// font/icon URLs become moz-extension://.
#   Same files as Chrome otherwise: offscreen/ is shipped too, though Firefox never uses it.
# Needs bash, jq and zip.  Run from anywhere:  bash scripts/build-store.sh
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
v=$(jq -r .version manifest.json)
rm -rf dist/store && mkdir -p dist/store/chrome dist/store/firefox

cp -r manifest.json background.js content offscreen fonts icons ui dist/store/chrome/
cp -r background.js content offscreen fonts icons ui dist/store/firefox/
jq '.background = {"scripts": ["content/registry.js", "background.js"]}
    | .permissions -= ["offscreen"]
    | .permissions += ["cookies", "contextualIdentities"]
    | .browser_specific_settings = {"gecko": {
        "id": "fixforflex@hassaan459",
        "strict_min_version": "140.0",
        "data_collection_permissions": {"required": ["none"], "optional": ["technicalAndInteraction"]}}}' manifest.json > dist/store/firefox/manifest.json
sed -i 's#chrome-extension://__MSG_@@extension_id__#moz-extension://__MSG_@@extension_id__#g' dist/store/firefox/content/theme.css

# Not shipped yet: the exam datesheet (unfinished, not registered anywhere) and the old transcript
# reader that transcript-data.js replaced. Keep in step with scripts/build-store.ps1.
unshipped="datesheet-sync.js datesheet-capture.js exams.js exams.css scaling.js"

# Never ship saved FLEX pages or OS junk
for d in dist/store/chrome dist/store/firefox; do
  for f in $unshipped; do rm -f "$d/content/$f"; done
  # Fonts nothing uses (only Plus Jakarta Sans and IBM Plex Mono are referenced)
  find "$d/fonts" -name '*.woff2' ! -name 'plus-jakarta-sans-*' ! -name 'ibm-plex-mono-*' -delete
  find "$d" -name '*.html' ! -path '*/ui/*' ! -path '*/offscreen/*' -delete
  find "$d" -depth -type d -name '*_files' -exec rm -rf {} +
  find "$d" \( -name '.DS_Store' -o -name 'Thumbs.db' -o -name 'desktop.ini' \) -delete
done

rm -f dist/FixForFlex-chrome-*.zip dist/FixForFlex-firefox-*.zip
(cd dist/store/chrome && zip -qrX "../../FixForFlex-chrome-$v.zip" .)
(cd dist/store/firefox && zip -qrX "../../FixForFlex-firefox-$v.zip" .)
rm -rf dist/store
echo "Built dist/FixForFlex-chrome-$v.zip and dist/FixForFlex-firefox-$v.zip"
