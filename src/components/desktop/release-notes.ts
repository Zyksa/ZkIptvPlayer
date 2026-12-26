export interface NoteLine { kind: 'heading' | 'bullet' | 'text'; text: string }

/** Markdown marks, links and tags are taken off: the notes are shown as text, never as HTML. */
function plain(text: string): string {
  return text
    .replace(/!\[[^\]]*\]\((?:[^()]|\([^()]*\))*\)/g, '')
    .replace(/\[([^\]]+)\]\((?:[^()]|\([^()]*\))*\)/g, '$1')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*`~]+|(?<!\w)_+|_+(?!\w)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function readReleaseNotes(notes: string): NoteLine[] {
  return notes
    .replace(/<!--[\s\S]*?-->/g, '')
    .split(/\r?\n/)
    .map((raw): NoteLine => {
      const line = raw.trim()
      const heading = /^#{1,6}\s+(.+)$/.exec(line)
      if (heading) return { kind: 'heading', text: plain(heading[1]) }
      const bullet = /^(?:[-*+]|\d+[.)])\s+(.+)$/.exec(line)
      if (bullet) return { kind: 'bullet', text: plain(bullet[1]) }
      return { kind: 'text', text: /^([-*_=])\1{2,}$/.test(line) ? '' : plain(line) }
    })
    .filter(({ text }) => text !== '')
}
