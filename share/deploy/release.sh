#!/usr/bin/env bash
# Update an existing ZhiyeShare deployment. Never send credentials or data.
set -euo pipefail
cd "$(dirname "$0")/.."
target="${1:?Usage: deploy/release.sh ssh-host}"
ssh_opts=(-o StrictHostKeyChecking=yes)
if [[ -n "${SSH_CONTROL_PATH:-}" ]]; then ssh_opts+=(-S "$SSH_CONTROL_PATH"); fi
[[ "$target" != -* && -z "$(git status --porcelain -- . ../src/shareVector.mts ../src/diagram.worker.js ../src/article.css ../src/demo-frame.js ../src/diagrams.ts ../src/diagrams.css ../src/diagramSyntax.ts ../src/demo.css ../src/readingTheme.css ../package-lock.json)" ]] || { echo "需要明确的 SSH 目标和干净的工作区"; exit 1; }
release=$(git log -1 --format=%h --abbrev=12 -- . ../src/shareVector.mts ../src/diagram.worker.js ../src/article.css ../src/demo-frame.js ../src/diagrams.ts ../src/diagrams.css ../src/diagramSyntax.ts ../src/demo.css ../src/readingTheme.css ../package-lock.json)
npm ci --omit=dev --ignore-scripts --no-audit --no-fund
npm run build
npm test
archive=$(mktemp)
trap 'rm -f "$archive"' EXIT
python3 - "$archive" <<'PY'
import sys,tarfile
with tarfile.open(sys.argv[1],'w:gz') as f:
    f.add('../src/shareVector.mts', arcname='shareVector.mts')
    for p in ('package.json','package-lock.json','server.js','charts.js','frame.js','build-reader.js','web-engine.mjs','test.js','view.js','public','node_modules','deploy','preview.js','sample.js'):
        f.add(p)
PY
ssh "${ssh_opts[@]}" "$target" "set -eu; cd /opt/zhiye-share; test -x runtime/bin/node; test -d app; mkdir stage-$release; tar --no-same-owner -xzf - -C stage-$release" < "$archive"
ssh "${ssh_opts[@]}" "$target" "bash -se -- $release" <<'REMOTE'
set -eu
cd /opt/zhiye-share
stage=stage-$1
backup=previous-$(date -u +%Y%m%dT%H%M%SZ)
chmod -R a+rX,go-w "$stage"
(cd "$stage";runuser -u nobody -- ../runtime/bin/node --test test.js)
printf '%s\n' "$1" > "$stage/REVISION"
mv app "$backup"
if ! mv "$stage" app; then mv "$backup" app; exit 1; fi
if systemctl restart zhiye-share && curl -fsS --retry 6 --retry-connrefused --retry-delay 1 http://127.0.0.1:18765/healthz; then
 echo " $1 online. Previous release: $backup"
else
 mv app "$stage-failed"
 mv "$backup" app
 systemctl restart zhiye-share
 exit 1
fi
REMOTE
