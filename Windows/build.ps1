# Run in PowerShell 7 on Windows from a clean checkout.
param([switch] $BuildOnly)
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Invalid application version' }
if (!(Test-Path node_modules)) {
  npm ci --no-fund --no-audit
  if ($LASTEXITCODE) { throw 'npm ci failed' }
}
node --test script/reading.test.mjs script/review.test.mjs
if ($LASTEXITCODE) { throw 'Reading or review state tests failed' }
npm run build
if ($LASTEXITCODE) { throw 'Frontend build failed' }
$stage = 'dist/windows/Zhiye'
if (Test-Path $stage) { Remove-Item $stage -Force -Recurse }
node Windows/assets.mjs
if ($LASTEXITCODE) { throw 'Asset preparation failed' }
dotnet build Windows/Zhiye.csproj -c Release "-p:Version=$version" --nologo
if ($LASTEXITCODE) { throw 'Windows build failed' }
$bin = 'Windows/bin/Release/net48'
foreach ($file in @('Zhiye.exe','Zhiye.exe.config','Microsoft.Web.WebView2.Core.dll',
  'Microsoft.Web.WebView2.WinForms.dll','Newtonsoft.Json.dll')) {
  Copy-Item "$bin/$file" $stage
}
foreach ($arch in @('x64','arm64','x86')) {
  $rel = "runtimes/win-$arch/native"
  New-Item -ItemType Directory "$stage/$rel" -Force | Out-Null
  Copy-Item "$bin/$rel/WebView2Loader.dll" "$stage/$rel/"
}
Copy-Item "$bin/licenses/*" "$stage/licenses/"
if ((Get-ChildItem "$stage/licenses" -File).Count -ne 4) { throw 'Incomplete dependencies notice' }
if ($BuildOnly) { return }

New-Item -ItemType Directory 'dist/packages' -Force | Out-Null
$zip = Join-Path (Resolve-Path 'dist/packages') "Zhiye-$version-Windows-Portable.zip"
if (Test-Path $zip) { Remove-Item $zip }
[IO.Compression.ZipFile]::CreateFromDirectory((Resolve-Path $stage).Path, $zip,
  [IO.Compression.CompressionLevel]::Optimal, $true, [Text.Encoding]::UTF8)
$iscc = Join-Path ${env:ProgramFiles(x86)} 'Inno Setup 6\ISCC.exe'
if (!(Test-Path $iscc)) { $iscc = (Get-Command ISCC.exe).Source }
& $iscc /Qp "/DAppVersion=$version" Windows/setup.iss
if ($LASTEXITCODE) { throw 'Could not create installer' }
Get-ChildItem dist/packages -File | Get-FileHash -Algorithm SHA256
