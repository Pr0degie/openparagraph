// The text window: the selected law's text, standing next to its light.
//
// On a wide screen the window follows the light — the cloud reports where the
// law sits after every drawn frame (`Cloud.onAnchor`) and `place` puts the
// window beside it. On a narrow one there is no "beside": the window is a
// sheet over the lower part of the screen, laid out by the stylesheet alone.
import type { ScreenAnchor } from './cloud'
import { loadLawText } from './data'
import type { GraphNode, LawText } from './types'

const GAP = 22 // px between the rim of the light and the window
const MARGIN = 16 // px the window keeps from the edge of the screen
const BOTTOM_BAR = 100 // px the time slider needs at the bottom
const NARROW = '(max-width: 699px)' // the same width at which cloud.ts shifts the picture up instead of left

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(Math.max(min, max), value))

export class Reader {
  /** Called when the window closes itself (its × button). */
  onClose: () => void = () => {}

  private readonly abk: HTMLElement
  private readonly jump: HTMLSelectElement
  private readonly source: HTMLAnchorElement
  private readonly body: HTMLElement
  private readonly narrow = window.matchMedia(NARROW)
  private targets: HTMLElement[] = [] // what each entry of the jump list scrolls to
  private pending: AbortController | null = null
  private anchor: ScreenAnchor | null = null
  private side: 'left' | 'right' = 'right'
  private placedAt = ''

  constructor(
    private readonly root: HTMLElement,
    private readonly tether: HTMLElement,
  ) {
    const part = <T extends HTMLElement>(selector: string) => root.querySelector(selector) as T
    this.abk = part('.r-abk')
    this.jump = part<HTMLSelectElement>('.r-jump')
    this.source = part<HTMLAnchorElement>('.r-source')
    this.body = part('.r-body')
    part<HTMLButtonElement>('.r-close').onclick = () => this.onClose()
    this.jump.onchange = () => {
      const target = this.targets[Number(this.jump.value)]
      // offsetTop counts from the scrolling box itself (it is `position: relative`)
      if (target) this.body.scrollTop = target.offsetTop - 6
      this.jump.selectedIndex = 0
    }
    this.narrow.addEventListener('change', () => this.place(null))
  }

  get isOpen(): boolean {
    return !this.root.hidden
  }

  /** Opens the window (if it is not open yet) and loads the text of `node`. */
  async show(node: GraphNode, name: string): Promise<void> {
    this.pending?.abort()
    const request = (this.pending = new AbortController())
    this.abk.textContent = name
    this.source.hidden = true
    this.jump.hidden = true
    this.message('Lade Text …')
    this.root.hidden = false
    this.placedAt = ''
    this.place(null)

    let text: LawText | null
    try {
      text = await loadLawText(node, request.signal)
    } catch {
      return // aborted: another law was opened meanwhile, or the window closed
    }
    if (request.signal.aborted) return
    this.pending = null
    if (text?.source) {
      this.source.href = text.source
      this.source.hidden = false
    }
    if (!text || text.norms.length === 0) {
      this.message('Für dieses Gesetz liegt kein Text vor.')
      return
    }
    this.render(text)
  }

  close(): void {
    this.pending?.abort()
    this.pending = null
    this.root.hidden = true
    this.tether.hidden = true
    this.body.textContent = '' // a long law is a lot of DOM to keep around unseen
    this.targets = []
  }

  /** Puts the window next to the law's light. `null` keeps the last known place. */
  place(at: ScreenAnchor | null): void {
    if (at) this.anchor = at // remembered while closed too, so the window opens in the right place
    if (!this.isOpen) return
    const a = this.anchor
    if (!a || this.narrow.matches) {
      // the stylesheet lays the sheet out; a leftover transform would move it
      this.root.style.transform = ''
      this.tether.hidden = true
      this.placedAt = ''
      return
    }
    const key = `${a.x.toFixed(1)},${a.y.toFixed(1)},${a.radius.toFixed(1)},${window.innerWidth},${window.innerHeight}`
    if (key === this.placedAt) return // the cloud drifts, the law's place does not: nothing to do
    this.placedAt = key

    const width = this.root.offsetWidth
    const height = this.root.offsetHeight
    const gap = a.radius + GAP
    const roomRight = window.innerWidth - MARGIN - (a.x + gap)
    const roomLeft = a.x - gap - MARGIN
    // stay on the side the window is on while it fits there: no flipping while the cloud is turned
    const fits = this.side === 'right' ? roomRight >= width : roomLeft >= width
    if (!fits) this.side = roomRight >= roomLeft ? 'right' : 'left'
    const right = this.side === 'right'

    const left = clamp(right ? a.x + gap : a.x - gap - width, MARGIN, window.innerWidth - MARGIN - width)
    const topBar = document.getElementById('top')?.offsetHeight ?? 64
    const top = clamp(a.y - height * 0.3, topBar, window.innerHeight - BOTTOM_BAR - height)
    this.root.style.transform = `translate(${Math.round(left)}px,${Math.round(top)}px)`

    // a thin line from the light to the window, so it is clear whose text this is
    const fromX = a.x + (right ? a.radius + 3 : -a.radius - 3)
    const toX = right ? left : left + width
    const toY = clamp(a.y, top + 20, top + height - 20)
    const dx = toX - fromX
    const dy = toY - a.y
    const covered = right ? dx < 6 : dx > -6 // the window had to move over the light
    this.tether.hidden = covered
    if (!covered) {
      this.tether.style.width = `${Math.hypot(dx, dy).toFixed(1)}px`
      this.tether.style.transform = `translate(${fromX.toFixed(1)}px,${a.y.toFixed(1)}px) rotate(${Math.atan2(dy, dx).toFixed(4)}rad)`
    }
  }

  private message(text: string): void {
    const p = document.createElement('p')
    p.className = 'r-msg'
    p.textContent = text
    this.body.replaceChildren(p)
    this.body.scrollTop = 0
  }

  private render(text: LawText): void {
    const page = document.createDocumentFragment()
    const options: HTMLOptionElement[] = [new Option('Springen zu …', '')]
    this.targets = []

    for (const norm of text.norms) {
      const isDivision = norm.level !== undefined
      const block = document.createElement(isDivision ? 'div' : 'section')
      if (norm.label || norm.title) {
        const heading = document.createElement(isDivision ? 'h3' : 'h4')
        if (isDivision) heading.className = `lvl${Math.min(norm.level ?? 1, 4)}`
        if (norm.label) {
          const label = document.createElement('b')
          label.textContent = norm.label
          heading.append(label, ' ')
        }
        heading.append(norm.title ?? '')
        block.appendChild(heading)

        const name = [norm.label, norm.title].filter(Boolean).join(' ')
        const indent = isDivision ? '' : ' '
        options.push(new Option(indent + (name.length > 80 ? `${name.slice(0, 78)}…` : name), String(this.targets.length)))
        this.targets.push(block)
      }
      if (norm.html) {
        const content = document.createElement('div')
        content.className = 'r-text'
        // Safe to insert as markup: the pipeline (text_renderer.py) builds it
        // from a fixed set of tags and escapes every piece of source text.
        content.innerHTML = norm.html
        block.appendChild(content)
      }
      page.appendChild(block)
    }

    this.body.replaceChildren(page)
    this.body.scrollTop = 0
    this.jump.replaceChildren(...options)
    this.jump.hidden = this.targets.length < 2
  }
}
