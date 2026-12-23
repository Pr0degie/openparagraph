import './style.css'
import { Cloud, YEAR_MIN, type MotionMode, type ViewMode } from './cloud'
import { loadEdges, loadNodes, loadTaxonomy } from './data'
import { isLookName } from './looks'
import { Reader } from './reader'
import { buildTuningPanel } from './tuning'
import type { GraphNode, MetaTaxonomy } from './types'

// The nine main divisions of the Fundstellennachweis A, by group number.
const FNA_GROUPS: Record<string, string> = {
  '1': 'Staats- und Verfassungsrecht',
  '2': 'Verwaltung',
  '3': 'Rechtspflege',
  '4': 'Zivil- und Strafrecht',
  '5': 'Verteidigung',
  '6': 'Finanzwesen',
  '7': 'Wirtschaftsrecht',
  '8': 'Arbeit und Soziales',
  '9': 'Verkehr und Post',
}
const NO_GROUP = 'Ohne Einteilung'
const MAX_CHIPS = 14
const MAX_HITS = 8
const GROW_MS = 14000
const NOTICE_MS = 8000

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

function fail(message: string): void {
  el('status').textContent = message
}

async function main(): Promise<void> {
  let nodes: GraphNode[]
  let cloud: Cloud
  let taxonomy: MetaTaxonomy | null
  try {
    const [n, edges, t] = await Promise.all([loadNodes(), loadEdges(), loadTaxonomy()])
    nodes = n
    taxonomy = t
    cloud = new Cloud(el<HTMLCanvasElement>('gl'), el('labels'), nodes, edges)
  } catch (err) {
    console.error(err)
    fail(
      err instanceof Error && /nodes\.json|edges\.json|fetch/i.test(err.message)
        ? 'Die Daten konnten nicht geladen werden. Bitte Seite neu laden.'
        : 'Die Wolke lässt sich in diesem Browser nicht anzeigen (WebGL fehlt).',
    )
    return
  }
  el('status').textContent = ''

  // ── legal domains: cluster key → FNA group number ──────────────────────────
  const groupOfCluster = new Map<string, string>()
  for (const [group, entry] of Object.entries(taxonomy?.FNA ?? {})) groupOfCluster.set(entry.cluster, group)
  const areaOf = (node: GraphNode): string => {
    const group =
      groupOfCluster.get(node.meta_cluster ?? '') ?? String(node.classification?.main_group ?? '')
    return FNA_GROUPS[group] ?? NO_GROUP
  }

  if (taxonomy?.FNA) {
    const legend = el('legend')
    for (const [group, entry] of Object.entries(taxonomy.FNA)) {
      const li = document.createElement('li')
      const dot = document.createElement('i')
      dot.style.background = entry.color
      li.append(dot, FNA_GROUPS[group] ?? entry.cluster)
      legend.appendChild(li)
    }
    el('legendBtn').hidden = false
  }

  // ── look: sliders for everything that is a matter of taste ─────────────────
  buildTuningPanel(el('tune'), (key, value) => cloud.tune(key, value))

  // On a narrow screen the top bar wraps into two or three lines; the panels
  // below it must start where it ends, or they cover its buttons.
  const top = el('top')
  const placePanels = () => document.documentElement.style.setProperty('--top-h', `${top.offsetHeight}px`)
  new ResizeObserver(placePanels).observe(top)
  placePanels()

  // the legend and the sliders share the top right corner: one at a time
  const corner: [string, string][] = [['legendBtn', 'legend'], ['tuneBtn', 'tune']]
  for (const [buttonId, panelId] of corner) {
    el(buttonId).onclick = () => {
      for (const [otherButton, otherPanel] of corner) {
        const open = otherPanel === panelId && el(panelId).hidden
        el(otherPanel).hidden = !open
        el(otherButton).setAttribute('aria-expanded', String(open))
      }
    }
  }

  // ── view: flat map, shallow slab or the full cloud ─────────────────────────
  const VIEW_KEY = 'openparagraph.view'
  const viewButtons = Array.from(el('views').querySelectorAll<HTMLButtonElement>('button'))
  const setView = (mode: ViewMode, animate: boolean) => {
    cloud.setView(mode, animate)
    for (const button of viewButtons) button.setAttribute('aria-pressed', String(button.dataset.view === mode))
    try {
      localStorage.setItem(VIEW_KEY, mode)
    } catch {
      // a preference that cannot be stored is simply not remembered
    }
  }
  for (const button of viewButtons) button.onclick = () => setView(button.dataset.view as ViewMode, true)
  let storedView: string | null = null
  try {
    storedView = localStorage.getItem(VIEW_KEY)
  } catch {
    // storage blocked: start in 3D
  }
  if (storedView === '2d' || storedView === '2.5d') setView(storedView, false)

  // ── look: what a law and a reference are drawn as (ADR 017) ────────────────
  const LOOK_KEY = 'openparagraph.look'
  const look = el<HTMLSelectElement>('look')
  // the page chrome follows the look: dark text over the light ones
  cloud.onLook = (name, theme) => {
    document.documentElement.dataset.look = name
    document.documentElement.dataset.theme = theme
    look.value = name
    clearTimeout(noticeTimer)
    notice.hidden = true
  }
  // The stored choice stays: a failed download is no reason to forget it, and
  // the next visit simply tries again.
  const notice = el('notice')
  let noticeTimer = 0
  const labelOf = (name: string) => look.querySelector(`option[value="${name}"]`)?.textContent ?? name
  cloud.onLookFailed = (name, current) => {
    notice.textContent = `Die Darstellung „${labelOf(name)}“ konnte nicht gestartet werden. Es bleibt bei „${labelOf(current)}“.`
    notice.hidden = false
    noticeTimer = window.setTimeout(() => (notice.hidden = true), NOTICE_MS)
  }
  look.onchange = () => {
    if (!isLookName(look.value)) return
    void cloud.setLook(look.value)
    try {
      localStorage.setItem(LOOK_KEY, look.value)
    } catch {
      // not remembered, nothing else
    }
  }
  let storedLook: string | null = null
  try {
    storedLook = localStorage.getItem(LOOK_KEY)
  } catch {
    // storage blocked: start with lights
  }
  void cloud.setLook(isLookName(storedLook) ? storedLook : 'light')

  // ── selection + info card ──────────────────────────────────────────────────
  const chips = (box: HTMLElement, heading: HTMLElement, list: number[]) => {
    box.textContent = ''
    heading.hidden = box.hidden = list.length === 0
    const ranked = [...list].sort((a, b) => cloud.spores[b].citedBy.length - cloud.spores[a].citedBy.length)
    for (const i of ranked.slice(0, MAX_CHIPS)) {
      const button = document.createElement('button')
      button.textContent = cloud.name(i)
      button.onclick = () => select(i, true)
      box.appendChild(button)
    }
    if (list.length > MAX_CHIPS) {
      const more = document.createElement('span')
      more.textContent = `+${list.length - MAX_CHIPS} weitere`
      box.appendChild(more)
    }
  }

  // ── text window: the selected law's text, next to its light ───────────────
  const reader = new Reader(el('reader'), el('tether'))
  const readButton = el('read')
  const setReading = (on: boolean) => {
    cloud.setReading(on) // the law moves aside to make room
    document.body.classList.toggle('reading', on)
    readButton.textContent = on ? 'Text schließen' : 'Text lesen'
    readButton.setAttribute('aria-pressed', String(on))
    if (!on) reader.close()
  }
  cloud.onAnchor = (at) => reader.place(at)
  reader.onClose = () => setReading(false)
  readButton.onclick = () => {
    const index = cloud.selected
    if (reader.isOpen || index < 0) return setReading(false)
    setReading(true)
    cloud.select(index, true) // bring the law to the middle, where the window has room beside it
    void reader.show(cloud.spores[index].node, cloud.name(index))
  }

  function select(index: number, flyTo: boolean): void {
    cloud.select(index, flyTo)
    const card = el('card')
    if (index < 0) {
      card.hidden = true
      setReading(false)
      return
    }
    const spore = cloud.spores[index]
    // laws without a text file (data built before the texts existed) get no button
    readButton.hidden = !spore.node.slug
    if (reader.isOpen) {
      // reading on: the window moves over to the newly selected law
      if (spore.node.slug) void reader.show(spore.node, cloud.name(index))
      else setReading(false)
    }
    el('cAbk').textContent = cloud.name(index)
    el('cTitle').textContent = spore.node.title ?? ''
    const dot = document.createElement('i')
    dot.style.background = spore.node.color
    el('cArea').replaceChildren(dot, areaOf(spore.node))
    el('cYear').textContent = spore.year ? `seit ${spore.year}` : ''
    el('cRefs').textContent = `${spore.citedBy.length}× zitiert · verweist auf ${spore.cites.length}`
    chips(el('cIn'), el('cInH'), spore.citedBy)
    chips(el('cOut'), el('cOutH'), spore.cites)
    card.hidden = false
    card.scrollTop = 0
  }
  cloud.onPick = (index) => select(index, false)
  el('close').onclick = () => select(-1, false)

  // ── time: laws appear in the year they were enacted ────────────────────────
  const slider = el<HTMLInputElement>('year')
  slider.min = String(YEAR_MIN)
  slider.max = String(cloud.yearMax)
  let growing: number | null = null
  const setYear = (value: number) => {
    const year = Math.round(value)
    slider.value = String(year)
    cloud.setYear(year)
    const out = el('yearOut')
    const strong = document.createElement('b')
    strong.textContent = String(year)
    out.replaceChildren(strong, ` · ${cloud.countUpTo(year).toLocaleString('de-DE')} Gesetze`)
  }
  const stopGrowing = () => {
    growing = null
    el('grow').textContent = '▶ Wachsen'
  }
  slider.addEventListener('input', () => {
    stopGrowing()
    setYear(Number(slider.value))
  })
  el('grow').onclick = () => {
    if (growing !== null) return stopGrowing()
    select(-1, false)
    growing = performance.now()
    el('grow').textContent = '■ Stopp'
    const step = (now: number) => {
      if (growing === null) return
      const progress = Math.min(1, (now - growing) / GROW_MS)
      setYear(YEAR_MIN + (cloud.yearMax - YEAR_MIN) * progress)
      if (progress >= 1) stopGrowing()
      else requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }
  setYear(cloud.yearMax)

  // ── search: abbreviation first, then title ─────────────────────────────────
  const input = el<HTMLInputElement>('q')
  const hits = el('hits')
  // A quarter of the titles carry a line break from the source XML; a query
  // typed with a space there must still find them.
  const oneLine = (text: string) => text.toLowerCase().replace(/\s+/g, ' ')
  const titles = cloud.spores.map((spore) => oneLine(spore.node.title ?? ''))
  input.addEventListener('input', () => {
    hits.textContent = ''
    const query = oneLine(input.value.trim())
    if (query.length < 2) return
    const prefix: number[] = []
    const inside: number[] = []
    const inTitle: number[] = []
    cloud.spores.forEach((_, i) => {
      const abbr = cloud.name(i).toLowerCase()
      const at = abbr.indexOf(query)
      if (at === 0) prefix.push(i)
      else if (at > 0) inside.push(i)
      else if (titles[i].includes(query)) inTitle.push(i)
    })
    const byCitations = (a: number, b: number) => cloud.spores[b].citedBy.length - cloud.spores[a].citedBy.length
    for (const i of [...prefix.sort(byCitations), ...inside.sort(byCitations), ...inTitle.sort(byCitations)].slice(0, MAX_HITS)) {
      const button = document.createElement('button')
      const abbr = document.createElement('b')
      abbr.textContent = cloud.name(i)
      const title = document.createElement('small')
      title.textContent = cloud.spores[i].node.title ?? ''
      button.append(abbr, title)
      button.onclick = () => {
        hits.textContent = ''
        input.blur()
        if (!cloud.isVisible(i)) setYear(cloud.yearMax)
        select(i, true)
      }
      const li = document.createElement('li')
      li.appendChild(button)
      hits.appendChild(li)
    }
  })
  input.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return
    input.value = ''
    hits.textContent = ''
    input.blur()
  })
  window.addEventListener('keydown', (ev) => {
    if (ev.key === '/' && document.activeElement !== input) {
      ev.preventDefault()
      input.focus()
    } else if (ev.key === 'Escape' && document.activeElement !== input && reader.isOpen) {
      setReading(false)
    }
  })

  // ── motion: auto / on / off ────────────────────────────────────────────────
  const motionLabel: Record<MotionMode, string> = { auto: 'Auto', on: 'An', off: 'Aus' }
  cloud.onStatus = (motionOn) => {
    const state = cloud.mode === 'auto' ? ` (${motionOn ? 'an' : 'aus'})` : ''
    el('motion').textContent = `Bewegung: ${motionLabel[cloud.mode]}${state}`
  }
  el('motion').onclick = () => cloud.cycleMotion()
  cloud.onStatus(true)
}

void main()
