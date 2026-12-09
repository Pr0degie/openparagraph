// The look of the cloud as a set of sliders. Every entry maps to a uniform or a
// plain field in cloud.ts — nothing here rebuilds geometry. Values are a user
// preference and live in localStorage; the defaults below are the shipped look.

export interface Tunable {
  key: string
  group: string
  label: string
  min: number
  max: number
  step: number
  value: number
}

export const TUNABLES = [
  { group: 'Lichter', key: 'size', label: 'Größe', min: 0.2, max: 4, step: 0.05, value: 1 },
  { group: 'Lichter', key: 'sizeContrast', label: 'Größenunterschied', min: 0, max: 2, step: 0.05, value: 1 },
  { group: 'Lichter', key: 'glow', label: 'Helligkeit', min: 0.1, max: 3, step: 0.05, value: 1 },
  { group: 'Lichter', key: 'halo', label: 'Schein', min: 0, max: 3, step: 0.05, value: 1 },
  { group: 'Lichter', key: 'pulse', label: 'Pulsieren', min: 0, max: 0.5, step: 0.01, value: 0.07 },
  { group: 'Lichter', key: 'saturation', label: 'Farbsättigung', min: 0, max: 2, step: 0.05, value: 1 },

  { group: 'Verbindungen', key: 'lineWidth', label: 'Dicke', min: 1, max: 8, step: 0.25, value: 1 },
  { group: 'Verbindungen', key: 'line', label: 'Helligkeit', min: 0, max: 10, step: 0.1, value: 1 },
  { group: 'Verbindungen', key: 'lit', label: 'Helligkeit bei Auswahl', min: 0.05, max: 1.5, step: 0.05, value: 0.6 },

  { group: 'Raum', key: 'pull', label: 'Anziehung', min: -0.5, max: 1, step: 0.01, value: 0 },
  { group: 'Raum', key: 'spread', label: 'Ausdehnung', min: 0.3, max: 3, step: 0.05, value: 1 },
  { group: 'Raum', key: 'fog', label: 'Tiefennebel', min: 0, max: 3, step: 0.05, value: 0 },
  { group: 'Raum', key: 'fov', label: 'Blickwinkel', min: 25, max: 100, step: 1, value: 55 },

  { group: 'Bewegung', key: 'drift', label: 'Treiben: Weite', min: 0, max: 10, step: 0.1, value: 2.4 },
  { group: 'Bewegung', key: 'speed', label: 'Treiben: Tempo', min: 0, max: 5, step: 0.05, value: 1 },
  { group: 'Bewegung', key: 'rotate', label: 'Drehung', min: -2, max: 2, step: 0.05, value: 0.35 },

  { group: 'Namen', key: 'labelCount', label: 'Anzahl', min: 0, max: 300, step: 1, value: 22 },
  { group: 'Namen', key: 'labelOpacity', label: 'Sichtbarkeit', min: 0, max: 1, step: 0.05, value: 0.85 },
  { group: 'Namen', key: 'labelRange', label: 'Sichtweite', min: 100, max: 2000, step: 20, value: 520 },
  { group: 'Namen', key: 'labelSize', label: 'Schriftgröße', min: 8, max: 20, step: 1, value: 11 },

  { group: 'Auswahl', key: 'dim', label: 'Helligkeit der übrigen', min: 0, max: 1, step: 0.01, value: 0.13 },
] as const satisfies readonly Tunable[]

export type TuneKey = (typeof TUNABLES)[number]['key']
export type Tuning = Record<TuneKey, number>

export const defaultTuning = (): Tuning =>
  Object.fromEntries(TUNABLES.map((t) => [t.key, t.value])) as Tuning

const STORAGE_KEY = 'openparagraph.tuning'

function load(): Partial<Tuning> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    return stored && typeof stored === 'object' ? (stored as Partial<Tuning>) : {}
  } catch {
    return {} // private mode, blocked storage, broken JSON — the defaults do
  }
}

function save(values: Tuning): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(values))
  } catch {
    // not being able to remember the sliders is not worth an error
  }
}

const format = (t: Tunable, value: number): string =>
  value.toLocaleString('de-DE', { maximumFractionDigits: t.step >= 1 ? 0 : 2, minimumFractionDigits: t.step >= 1 ? 0 : 2 })

/** Builds the slider panel into `panel` and applies stored values through `apply`. */
export function buildTuningPanel(panel: HTMLElement, apply: (key: TuneKey, value: number) => void): void {
  const values = defaultTuning()
  const stored = load()
  const rows = new Map<TuneKey, { input: HTMLInputElement; out: HTMLElement; spec: Tunable }>()

  const set = (key: TuneKey, value: number, persist = true) => {
    const row = rows.get(key)!
    const clamped = Math.min(row.spec.max, Math.max(row.spec.min, value))
    values[key] = clamped
    row.input.value = String(clamped)
    row.out.textContent = format(row.spec, clamped)
    row.out.classList.toggle('changed', clamped !== row.spec.value)
    apply(key, clamped)
    if (persist) save(values)
  }

  let fieldset: HTMLFieldSetElement | null = null
  for (const spec of TUNABLES) {
    if (fieldset?.dataset.group !== spec.group) {
      fieldset = document.createElement('fieldset')
      fieldset.dataset.group = spec.group
      const legend = document.createElement('legend')
      legend.textContent = spec.group
      fieldset.appendChild(legend)
      panel.appendChild(fieldset)
    }
    const label = document.createElement('label')
    const name = document.createElement('span')
    name.textContent = spec.label
    const out = document.createElement('output')
    const input = document.createElement('input')
    input.type = 'range'
    input.dataset.key = spec.key
    input.min = String(spec.min)
    input.max = String(spec.max)
    input.step = String(spec.step)
    input.addEventListener('input', () => set(spec.key, Number(input.value)))
    // a double click (double tap) on a slider puts just that one back
    input.addEventListener('dblclick', () => set(spec.key, spec.value))
    label.append(name, out, input)
    fieldset.appendChild(label)
    rows.set(spec.key, { input, out, spec })
  }

  const actions = document.createElement('div')
  actions.className = 'actions'
  const reset = document.createElement('button')
  reset.textContent = 'Zurücksetzen'
  reset.onclick = () => TUNABLES.forEach((spec) => set(spec.key, spec.value))
  const copy = document.createElement('button')
  copy.textContent = 'Werte kopieren'
  copy.onclick = async () => {
    const changed = Object.fromEntries(TUNABLES.filter((t) => values[t.key] !== t.value).map((t) => [t.key, values[t.key]]))
    try {
      await navigator.clipboard.writeText(JSON.stringify(changed, null, 2))
      copy.textContent = 'Kopiert'
    } catch {
      copy.textContent = 'Kopieren nicht möglich'
    }
    setTimeout(() => (copy.textContent = 'Werte kopieren'), 1500)
  }
  actions.append(reset, copy)
  panel.appendChild(actions)

  for (const spec of TUNABLES) {
    const value = stored[spec.key]
    set(spec.key, typeof value === 'number' && Number.isFinite(value) ? value : spec.value, false)
  }
}
