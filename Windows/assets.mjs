import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import path from 'node:path'

// An ICO can contain a PNG payload directly. Keep the original 256px app artwork.
fs.mkdirSync('dist', { recursive: true })
const icon = fs.readFileSync('docs/images/icon.png')
if (icon.readUInt32BE(16) !== 256 || icon.readUInt32BE(20) !== 256) throw Error('Expected a 256px icon')
const header = Buffer.alloc(22)
header.writeUInt16LE(1, 2)
header.writeUInt16LE(1, 4)
header.writeUInt16LE(1, 10)
header.writeUInt16LE(32, 12)
header.writeUInt32LE(icon.length, 14)
header.writeUInt32LE(header.length, 18)
fs.writeFileSync('dist/Zhiye.ico', Buffer.concat([header, icon]))

const target = 'dist/windows/Zhiye'
fs.mkdirSync(path.join(target, 'licenses'), { recursive: true })
fs.cpSync('examples', path.join(target, 'examples'), {
  recursive: true,
  filter: (file) => !path.basename(file).startsWith('.'),
})
const guide = path.join(target, 'examples', '使用说明.md')
const body = fs.readFileSync(guide, 'utf8')
  .replace('## 调整阅读布局', '## 调整阅读布局\n\n- **全屏**　按 **F11** 或点右上角的全屏图标，铺满当前显示器。再按 **F11** 或按 **Esc** 退出，恢复原先的窗口。')
  .replace('| ⌘ O |', '| F11 / Esc | 切换全屏 / 退出全屏 |\n| ⌘ O |')
  .replace('在菜单“显示 → 固定标题栏”中切换', '点阅读区右上角的图钉切换')
  .replaceAll('⇧ ⌘ T', 'Ctrl+Shift+T')
  .replaceAll('⇧ ⌘ F', 'Ctrl+Shift+F')
  .replaceAll('⌘ ', 'Ctrl+')
  .replaceAll('访达', '资源管理器')
  .replace('软件包和符号链接', '目录联接和符号链接')
  .replace('或按 **Ctrl+R**', '或按 **Ctrl+R** 或 **F5**')
fs.writeFileSync(guide, body)
fs.writeFileSync(path.join(target, 'licenses', 'ThirdPartyNotices.txt'),
  execFileSync(process.execPath, ['script/credits.mjs']))
fs.copyFileSync('Windows/使用说明.txt', path.join(target, '使用说明.txt'))
