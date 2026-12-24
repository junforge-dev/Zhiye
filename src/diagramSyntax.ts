import type { Token } from 'markdown-it'

export type DiagramFormat = 'mermaid' | 'flow' | 'sequence'
export interface DiagramBlock {
  kind: 'diagram'
  format: DiagramFormat
  title: string
  source: string
}

export function diagramBlock(t: Token, lines: string[]): DiagramBlock | undefined {
  if (t.type !== 'fence' || t.level || !t.map || !t.content.trim()) return
  const tag = t.info.trim().split(/\s+/, 1)[0].toLowerCase()
  const format = tag === 'flowchart' ? 'flow' : tag
  if (format !== 'mermaid' && format !== 'flow' && format !== 'sequence') return
  const end = lines[t.map[1] - 1]?.trimEnd().replace(/^ {0,3}/, '') || ''
  if (end.length < t.markup.length || end !== t.markup[0].repeat(end.length)) return
  return {
    kind: 'diagram',
    format,
    title: format === 'mermaid' ? 'Mermaid' : format === 'flow' ? '流程图' : '时序图',
    source: t.content,
  }
}

function invalid(): never {
  throw new Error('暂不支持这种图表写法')
}

function lines(text: string) {
  return text
    .split('\n')
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith('#') && !s.startsWith('%%'))
}

// Translate common flowchart.js syntax. Generate stable node IDs so user labels,
// links and visual-state suffixes never become Mermaid directives.
function flow(text: string) {
  const nodes = new Map<string, string>()
  const result = ['flowchart TD']
  const paths: string[] = []
  for (const line of lines(text)) {
    const definition = /^([\p{L}\p{N}_.-]+)\s*=>\s*([a-z]+)(?:\s*:\s*(.+))?$/iu.exec(line)
    if (!definition) {
      paths.push(line)
      continue
    }
    const [, key, type, raw] = definition
    if (nodes.has(key)) invalid()
    const label =
      '"' +
      (raw || type)
        .split(':>', 1)[0]
        .replace(/\|\w+\s*$/, '')
        .trim()
        .replaceAll('"', '#quot;') +
      '"'
    const id = 'n' + nodes.size
    const shapes: Record<string, string> = {
      start: `([${label}])`,
      end: `([${label}])`,
      operation: `[${label}]`,
      condition: `{${label}}`,
      inputoutput: `[/${label}/]`,
      subroutine: `[[${label}]]`,
      parallel: `[${label}]`,
    }
    const shape = shapes[type.toLowerCase()]
    if (typeof shape !== 'string') invalid()
    nodes.set(key, id)
    result.push(id + shape)
  }
  if (!nodes.size) invalid()
  for (const path of paths) {
    const steps = path.split('->').map((part) => {
      const m = /^([\p{L}\p{N}_.-]+)(?:\(([^()]*)\))?$/u.exec(part.trim())
      if (!m || !nodes.has(m[1])) invalid()
      const branch = m[2]?.split(',', 1)[0].trim() || ''
      if (branch && !/^[\p{L}\p{N}_ -]+$/u.test(branch)) invalid()
      return { id: nodes.get(m[1]), label: /^(left|right|top|bottom)$/i.test(branch) ? '' : branch }
    })
    if (steps.length < 2) invalid()
    for (let i = 1; i < steps.length; i++) {
      const { id, label } = steps[i - 1]
      result.push(`${id} -->${label ? '|' + label + '|' : ''} ${steps[i].id}`)
    }
  }
  return result.join('\n')
}

// Legacy js-sequence-diagrams supports actor names with spaces and Chinese.
// Use aliases and keep the order in which actors first appear.
function sequence(text: string) {
  const participants = new Map<string, string>()
  function actor(raw: string) {
    const name = raw.trim()
    if (!name || /[;,]/.test(name)) invalid()
    let id = participants.get(name)
    if (!id) {
      id = 'p' + participants.size
      participants.set(name, id)
    }
    return id
  }
  const messages: string[] = []
  let title = ''
  for (const line of lines(text)) {
    const name = /^participant\s+(.+)/i.exec(line)
    if (name) {
      actor(name[1])
      continue
    }
    const caption = /^title\s*:\s*(.+)/i.exec(line)
    if (caption) {
      title = caption[1]
      continue
    }
    const note = /^note\s+(right of|left of|over)\s+([^:]+)\s*:\s*(.+)$/i.exec(line)
    if (note) {
      const ids = note[2].split(',').map(actor)
      if (ids.length > 2) invalid()
      messages.push(`Note ${note[1].toLowerCase()} ${ids.join(',')}: ${note[3]}`)
      continue
    }
    const colon = line.indexOf(':')
    const arrow = colon > 0 && /^(.*?)(--?>>?)(.+)$/.exec(line.slice(0, colon))
    if (!arrow) invalid()
    messages.push(
      `${actor(arrow[1])}${arrow[2]}${actor(arrow[3])}: ${line.slice(colon + 1).trim()}`,
    )
  }
  if (!participants.size) invalid()
  const out = ['sequenceDiagram']
  if (title) out.push('title ' + title)
  for (const [name, id] of participants) out.push(`participant ${id} as ${name}`)
  return [...out, ...messages].join('\n').replaceAll('\\n', '<br/>')
}

export function diagramSource(format: DiagramFormat, text: string) {
  if (text.length > 50000) throw new Error('图表超过 5 万字符')
  if (format === 'flow' && !/^\s*(?:flowchart|graph)\s/i.test(text)) return flow(text)
  if (format === 'sequence' && !/^\s*sequenceDiagram\b/i.test(text)) return sequence(text)
  return text
}
