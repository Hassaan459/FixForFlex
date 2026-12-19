# Builds the store uploads in dist\ (same output as scripts/build-store.sh):
#   FixForFlex-chrome-<version>.zip   Chrome Web Store (manifest.json at the zip root)
#   FixForFlex-firefox-<version>.zip  Firefox Add-ons (AMO)
# Run from the extension folder:  powershell -ExecutionPolicy Bypass -File scripts\build-store.ps1
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$manifest = Get-Content (Join-Path $root "manifest.json") -Raw | ConvertFrom-Json
$v = $manifest.version
$dist = Join-Path $root "dist"
$stage = Join-Path $dist "store"
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
$chrome = Join-Path $stage "chrome"; $firefox = Join-Path $stage "firefox"
New-Item -ItemType Directory -Path $chrome, $firefox | Out-Null

foreach ($item in "manifest.json", "background.js", "content", "offscreen", "fonts", "icons", "ui") {
  Copy-Item (Join-Path $root $item) -Destination $chrome -Recurse
}
# Same files as Chrome (offscreen/ is never used by Firefox, but is shipped so both zips hold the same files).
foreach ($item in "background.js", "content", "offscreen", "fonts", "icons", "ui") {
  Copy-Item (Join-Path $root $item) -Destination $firefox -Recurse
}

# Firefox manifest: background scripts instead of a service worker, no offscreen, gecko settings.
$ff = Get-Content (Join-Path $root "manifest.json") -Raw | ConvertFrom-Json
$ff.background = [ordered]@{ scripts = @("content/registry.js", "background.js") }
# No offscreen documents in Firefox; the popup's sign-in check uses a throwaway container instead.
$ff.permissions = @($ff.permissions | Where-Object { $_ -ne "offscreen" }) + @("cookies", "contextualIdentities")
$ff | Add-Member -NotePropertyName browser_specific_settings -NotePropertyValue ([ordered]@{
  gecko = [ordered]@{
    id = "fixforflex@hassaan459"
    strict_min_version = "140.0"
    data_collection_permissions = [ordered]@{ required = @("none"); optional = @("technicalAndInteraction") }
  }
})
$json = $ff | ConvertTo-Json -Depth 10
[IO.File]::WriteAllText((Join-Path $firefox "manifest.json"), $json, (New-Object Text.UTF8Encoding $false))
$css = Join-Path $firefox "content\theme.css"
[IO.File]::WriteAllText($css, ([IO.File]::ReadAllText($css) -replace "chrome-extension://__MSG_@@extension_id__", "moz-extension://__MSG_@@extension_id__"), (New-Object Text.UTF8Encoding $false))

# Not shipped yet: the exam datesheet (unfinished, not registered anywhere) and the old transcript
# reader that transcript-data.js replaced. Keep in step with scripts/build-store.sh.
$unshipped = "datesheet-sync.js", "datesheet-capture.js", "exams.js", "exams.css", "scaling.js"

# Never ship saved FLEX pages or OS junk
foreach ($d in $chrome, $firefox) {
  foreach ($f in $unshipped) { Remove-Item (Join-Path $d "content\$f") -Force -ErrorAction SilentlyContinue }
  # Fonts nothing uses (only Plus Jakarta Sans and IBM Plex Mono are referenced)
  Get-ChildItem (Join-Path $d "fonts") -Filter *.woff2 | Where-Object { $_.Name -notmatch '^(plus-jakarta-sans|ibm-plex-mono)-' } | Remove-Item -Force
  Get-ChildItem $d -Recurse -Include *.html -File | Where-Object { $_.DirectoryName -notlike "*\ui" -and $_.DirectoryName -notlike "*\offscreen" } | Remove-Item -Force
  Get-ChildItem $d -Recurse -Directory -Filter "*_files" | Remove-Item -Recurse -Force
  Get-ChildItem $d -Recurse -Force -Include .DS_Store, Thumbs.db, desktop.ini -File | Remove-Item -Force
}

# Zip the folder contents (not the folder), with forward slashes, so manifest.json is at the root.
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
function Zip($dir, $zip) {
  if (Test-Path $zip) { Remove-Item $zip -Force }
  $z = [IO.Compression.ZipFile]::Open($zip, "Create")
  try {
    Get-ChildItem $dir -Recurse -File | ForEach-Object {
      $rel = $_.FullName.Substring($dir.Length + 1).Replace("\", "/")
      [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($z, $_.FullName, $rel) | Out-Null
    }
  } finally { $z.Dispose() }
}
Zip $chrome (Join-Path $dist "FixForFlex-chrome-$v.zip")
Zip $firefox (Join-Path $dist "FixForFlex-firefox-$v.zip")
Remove-Item $stage -Recurse -Force
Write-Host "Built dist\FixForFlex-chrome-$v.zip and dist\FixForFlex-firefox-$v.zip"
