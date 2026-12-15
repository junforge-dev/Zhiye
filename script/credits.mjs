import fs from 'node:fs'
const pkgs = JSON.parse(fs.readFileSync('package-lock.json')).packages
for (const [dir, pkg] of Object.entries(pkgs)) {
  if (!dir || pkg.dev || !fs.existsSync(dir)) continue
  const name = dir.split('node_modules/').at(-1)
  const license = fs.readdirSync(dir).find((f) => /^licen[cs]e(\.(md|txt))?$/i.test(f))
  console.log(name + ' ' + pkg.version + ' · ' + pkg.license + '\n')
  if (license) console.log(fs.readFileSync(dir + '/' + license, 'utf8'))
  console.log('\n---------------------------------\n')
}
