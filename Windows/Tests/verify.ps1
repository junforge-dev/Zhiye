# Intended for a disposable Windows test host only. Never modify an existing user installation.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
  throw 'Package installation and removal require a fresh GitHub-hosted runner.'
}
Set-Location (Join-Path $PSScriptRoot '../..')
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$qa = (New-Item -ItemType Directory -Force 'dist/qa').FullName
$root = Join-Path $env:RUNNER_TEMP ('Zhiye-' + [guid]::NewGuid())
New-Item -ItemType Directory $root | Out-Null
Write-Host "OS $([Environment]::OSVersion) $env:PROCESSOR_ARCHITECTURE"
Get-ChildItem "$env:WINDIR/Fonts" -Name | Where-Object { $_ -match '^(msyh|simsun|simkai|mingliu|NotoSansCJK)' }

$edge = Get-ChildItem -Path "${env:ProgramFiles(x86)}\Microsoft\EdgeWebView\Application\*\msedgewebview2.exe",
  "$env:ProgramFiles\Microsoft\EdgeWebView\Application\*\msedgewebview2.exe",
  "$env:LOCALAPPDATA\Microsoft\EdgeWebView\Application\*\msedgewebview2.exe" -ErrorAction SilentlyContinue
if (!$edge) {
  $bootstrap = Join-Path $root 'WebView2.exe'
  Invoke-WebRequest 'https://go.microsoft.com/fwlink/p/?LinkId=2124703' -OutFile $bootstrap
  $signature = Get-AuthenticodeSignature $bootstrap
  if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'CN=Microsoft Corporation,') {
    throw 'WebView2 bootstrapper did not pass signature verification'
  }
  $run = Start-Process $bootstrap -ArgumentList '/silent /install' -Wait -PassThru
  if ($run.ExitCode) { throw "WebView2 install failed $($run.ExitCode)" }
} else {
  Write-Host "WebView2 $($edge.VersionInfo.ProductVersion)"
}

# The runner process environment can report AMD64 even for an ARM64 child.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class ReaderMachine {
    [DllImport("kernel32.dll", SetLastError=true)]
    public static extern bool IsWow64Process2(IntPtr process, out ushort machine, out ushort host);
}
'@
Add-Type -Path (Join-Path $PSScriptRoot 'WindowChecks.cs')
$prefs = Join-Path $env:LOCALAPPDATA 'Zhiye/preferences.json'
function Test-ZhiyePackage([string] $folder) {
  foreach ($file in @('Zhiye.exe', 'Zhiye.exe.config','examples\读书笔记\阅读的节奏.md',
    'examples\技术手记\assets\book.svg','examples\使用说明.md','使用说明.txt',
    'runtimes\win-x64\native\WebView2Loader.dll', 'runtimes\win-arm64\native\WebView2Loader.dll',
    'runtimes\win-x86\native\WebView2Loader.dll')) {
    if (!(Test-Path (Join-Path $folder $file))) { throw "Missing $file" }
  }
  $exe = Join-Path $folder 'Zhiye.exe'
  if ((Get-FileHash $exe).Hash -ne $reference) { throw 'Executable mismatch' }
  $app = Start-Process $exe -PassThru
  try {
    $ready = $false
    foreach ($n in 1..50) {
      Start-Sleep -Milliseconds 400
      $app.Refresh()
      if ($app.HasExited) { throw "Process quit unexpectedly: $($app.ExitCode)" }
      $child = Get-CimInstance Win32_Process -Filter "ParentProcessId=$($app.Id) AND Name='msedgewebview2.exe'"
      if ($child -and $app.MainWindowTitle -eq '纸页' -and $app.Responding) { $ready = $true; break }
    }
    if (!$ready) { throw "Window could not start: $($app.MainWindowTitle)" }
    foreach ($n in 1..80) {
      if ($app.HasExited) { throw 'Reader stopped before showing a note' }
      if (Test-Path $prefs) {
        $note = (Get-Content $prefs -Raw -Encoding utf8 | ConvertFrom-Json).Last
        if ($note -eq '读书笔记/阅读的节奏.md') { break }
      }
      Start-Sleep -Milliseconds 250
    }
    if ($note -ne '读书笔记/阅读的节奏.md') { throw 'Initial note preference was not written before exit' }
    Start-Sleep -Milliseconds 800
    if ($app.HasExited -or !$app.Responding) { throw 'Reader stopped responding' }
    $cpu = [UInt16]0
    $hostCpu = [UInt16]0
    if (![ReaderMachine]::IsWow64Process2($app.Handle, [ref]$cpu, [ref]$hostCpu)) { throw 'Cannot read process architecture' }
    Write-Host ("ProcessMachine 0x{0:X4}, NativeMachine 0x{1:X4}" -f $cpu,$hostCpu)
    $app.Refresh()
    $loader = $app.Modules | Where-Object ModuleName -eq 'WebView2Loader.dll' | Select-Object -First 1
    if (!$loader) { throw 'WebView2 loader missing' }
    $expected = if ($hostCpu -eq 0xAA64) { 'arm64' } else { 'x64' }
    if ($loader.FileName -notlike "*\runtimes\win-$expected\native\WebView2Loader.dll") {
      throw "Expected native $expected, loaded $($loader.FileName)"
    }
    Write-Host "PASS native WebView2 loader $expected"
    [WindowChecks]::Run($app)
    Write-Host "PASS launched packaged reader and WebView2 from $folder"
  } finally {
    if (!$app.HasExited) {
      $null = $app.CloseMainWindow()
      if (!$app.WaitForExit(8000)) { $app.Kill($true); throw 'Shutdown timed out' }
    }
  }
}

$portable = Join-Path $root '免安装 测试'
Expand-Archive "dist/packages/Zhiye-$version-Windows-Portable.zip" $portable
# Reference the same binaries as the end user without shipping test hooks.
$reference = (Get-FileHash "$portable/Zhiye/Zhiye.exe").Hash
if (!(Test-Path dist/test-host/Zhiye.Tests.exe)) {
  if ((Get-FileHash dist/windows/Zhiye/Zhiye.exe).Hash -ne $reference) { throw 'ZIP mismatch' }
  dotnet build Windows/Tests/Zhiye.Tests.csproj -c Release "-p:Version=$version" --nologo
  if ($LASTEXITCODE) { throw 'Test build failed' }
  New-Item -ItemType Directory -Force 'dist/test-host' | Out-Null
  Copy-Item 'Windows/Tests/bin/Release/net48/Zhiye.Tests.exe*' 'dist/test-host/'
}
Write-Host "Zhiye.exe SHA256 $reference"
Get-ChildItem 'dist/packages' -File | ForEach-Object { Write-Host $_.Name (Get-FileHash $_.FullName).Hash }
$testApp = Join-Path $root 'test-reader'
Copy-Item "$portable/Zhiye" $testApp -Recurse
Copy-Item 'dist/test-host/Zhiye.Tests.exe*' $testApp
& "$testApp/Zhiye.Tests.exe" $root $qa
if ($LASTEXITCODE) { throw 'Reader checks failed' }

Test-ZhiyePackage (Join-Path $portable 'Zhiye')

$installation = Join-Path $root '安装 测试'
$setup = "dist/packages/Zhiye-$version-Windows-Setup.exe"
$argsInstall = '/VERYSILENT /NORESTART /SUPPRESSMSGBOXES /SP- /DIR="' + $installation + '"'
$run = Start-Process $setup -ArgumentList $argsInstall -PassThru -Wait
if ($run.ExitCode) { throw "Install failed $($run.ExitCode)" }
$shortcut = Join-Path ([Environment]::GetFolderPath('Programs')) '纸页.lnk'
if (!(Test-Path $shortcut)) { throw 'Missing per-user Start menu shortcut' }
$reviewFolder = New-Item -ItemType Directory -Force (Join-Path $env:LOCALAPPDATA 'Zhiye/Review')
$reviewFile = Join-Path $reviewFolder.FullName 'topics.json'
$reviewPlan = Join-Path $reviewFolder.FullName 'schedule.txt'
if (Test-Path $reviewFile) { throw 'Opening the examples should not have written a review list' }
# Use only a future synthetic topic. No test notification should pop up.
@{
  version=1; revision=[guid]::NewGuid().ToString()
  items=@(@{ id=[guid]::NewGuid().ToString(); title='Test'; created=1; step=0; paused=$false; due=(Get-Date).AddDays(5).ToString('yyyy-MM-dd') })
  reminder=@{ enabled=$true; time='20:00' }
} | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $reviewFile -Encoding utf8NoBOM
$reviewOriginal = (Get-FileHash $reviewFile).Hash
Test-ZhiyePackage $installation
if (Test-Path $reviewPlan) {
  $days = @(Get-Content $reviewPlan)
  if ($days.Count -ne 60 -or ($days | Select-Object -Unique).Count -ne 60 -or ($days | Where-Object { $_ -notmatch '^\d{12}$' })) { throw 'Incorrect Windows reminder plan' }
  Write-Host "PASS Windows accepted 60 anonymous future reminders"
} else {
  Write-Host "Windows scheduled toast unavailable on this runner. Using the running-app fallback."
}
$before = (Get-FileHash $prefs).Hash
$example = Join-Path $env:LOCALAPPDATA 'Zhiye/示例笔记/读书笔记/阅读的节奏.md'
if (!(Test-Path $example)) { throw 'User copy of example missing' }
Add-Content -LiteralPath $example -Value 'Edited sample' -Encoding utf8
$edited = (Get-FileHash $example).Hash
$uninstaller = Get-ChildItem "$installation/unins*.exe" | Select-Object -First 1
$run = Start-Process $uninstaller.FullName -ArgumentList '/VERYSILENT /NORESTART /SUPPRESSMSGBOXES' -PassThru -Wait
if ($run.ExitCode -or (Test-Path "$installation/Zhiye.exe")) { throw 'Uninstall failed' }
if (!(Test-Path $prefs) -or $before -ne (Get-FileHash $prefs).Hash) { throw 'Preferences changed after uninstall' }
if ((Get-FileHash $example).Hash -ne $edited) { throw 'Edited example changed after uninstall' }
if (!(Test-Path $reviewFile) -or $reviewOriginal -ne (Get-FileHash $reviewFile).Hash) { throw 'Review data changed after uninstall' }
Write-Host 'PASS installer, normal exit, uninstaller, retained preferences, reviews and edited example'
