// Smoke test: the page loads its data and draws the cloud in a real browser
// without throwing — then every control is used once.
//
// A real browser on purpose. The shaders are compiled by the GPU driver, and
// nothing short of that catches a GLSL mistake: a reserved word as a parameter
// name once turned the page black while type-check and build stayed green.
// three.js reports a failed shader through console.error, which is what this
// test listens for.
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Page } from 'playwright-core'
import { createServer, type ViteDevServer } from 'vite'
import { afterAll, beforeAll, expect, test } from 'vitest'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
let server: ViteDevServer
let browser: Browser
let url: string

/** Uses a browser that is already installed; nothing is downloaded. */
async function launch(): Promise<Browser> {
  const failures: string[] = []
  for (const channel of ['chrome', 'msedge', undefined]) {
    try {
      return await chromium.launch({ channel, headless: true })
    } catch (error) {
      failures.push(`${channel ?? 'bundled chromium'}: ${String(error).split('\n')[0]}`)
    }
  }
  throw new Error(`The smoke test needs Chrome, Edge or Playwright's Chromium.\n${failures.join('\n')}`)
}

beforeAll(async () => {
  server = await createServer({ root, logLevel: 'silent', server: { host: '127.0.0.1', port: 5199 } })
  await server.listen()
  url = server.resolvedUrls!.local[0]
  browser = await launch()
}, 60_000)

afterAll(async () => {
  await browser?.close()
  await server?.close()
})

async function open(viewport: { width: number; height: number }): Promise<{ page: Page; problems: string[] }> {
  // reduced motion skips the fly-in, so the cloud is in place at once
  const context = await browser.newContext({ viewport, reducedMotion: 'reduce' })
  const page = await context.newPage()
  const problems: string[] = []
  page.on('pageerror', (error) => problems.push(`uncaught: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() === 'error' && !/favicon/.test(message.location().url)) problems.push(message.text().slice(0, 600))
  })
  await page.goto(url, { waitUntil: 'networkidle' })
  // main.ts empties #status once data and renderer are up; an error stays in it
  await page.waitForFunction(() => document.getElementById('status')?.textContent === '', undefined, { timeout: 20_000 })
  return { page, problems }
}

const setSlider = (page: Page, key: string, value: number) =>
  page.evaluate(
    ([key, value]) => {
      const input = document.querySelector<HTMLInputElement>(`#tune input[data-key="${key}"]`)
      if (!input) throw new Error(`no slider for ${key}`)
      input.value = String(value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    },
    [key, value] as const,
  )

test('the cloud loads and every control works without an error', async () => {
  const { page, problems } = await open({ width: 1280, height: 800 })
  expect(await page.locator('#labels span').count()).toBeGreaterThan(0)

  // views and styles: each switches shader uniforms or material state
  for (const view of ['2d', '2.5d', '3d']) {
    await page.click(`#views button[data-view="${view}"]`)
    await page.waitForTimeout(150)
    expect(await page.getAttribute(`#views button[data-view="${view}"]`, 'aria-pressed')).toBe('true')
  }
  // every look draws a few frames; the page reports the one that is drawing
  for (const look of ['ball', 'myzel', 'mikroskop', 'gewebe', 'light']) {
    await page.selectOption('#look', look)
    await page.waitForFunction((name) => document.documentElement.dataset.look === name, look, { timeout: 10_000 })
    await page.waitForTimeout(250)
  }

  // sliders: one of each kind (shader uniform, camera, labels, selection)
  await page.click('#tuneBtn')
  expect(await page.locator('#tune input[type="range"]').count()).toBeGreaterThan(15)
  for (const [key, value] of [['lineWidth', 4], ['pull', 0.5], ['fov', 80], ['labelCount', 60], ['dim', 0.4]] as const) {
    await setSlider(page, key, value)
  }
  await page.click('#tune .actions button') // "Zurücksetzen"
  await page.click('#tuneBtn')

  // a title that has a line break in the source is found by a query typed with a space there
  const acrossBreak = await page.evaluate(async () => {
    const nodes: { title: string | null }[] = await (await fetch('/data/de-bund/nodes.json')).json()
    const found = nodes.map((node) => /(\S+)\s*\n\s*(\S+)/.exec(node.title ?? '')).find(Boolean)
    return found ? `${found[1]} ${found[2]}` : null
  })
  if (acrossBreak) {
    await page.fill('#q', acrossBreak)
    expect(await page.locator('#hits button').count()).toBeGreaterThan(0)
  }

  // search → select → the card shows; a right click lets go again
  await page.fill('#q', 'ge')
  await page.click('#hits button')
  expect(await page.isHidden('#card')).toBe(false)
  expect((await page.textContent('#cAbk'))?.length).toBeGreaterThan(0)

  // "Text lesen" → the window opens beside the law, inside the screen, with its text
  await page.click('#read')
  await page.waitForSelector('#reader .r-body section, #reader .r-body .r-msg:not(:text("Lade"))')
  expect(await page.locator('#reader .r-body section').count()).toBeGreaterThan(0)
  await page.waitForTimeout(1000) // the flight to the law takes 0.9 s
  const reader = (await page.locator('#reader').boundingBox())!
  // the law has moved left of the middle (to 35 % of the width), the window stands to its right
  expect(reader.x).toBeGreaterThan(1280 * 0.35)
  expect(reader.x + reader.width).toBeLessThanOrEqual(1280)
  expect(reader.y + reader.height).toBeLessThanOrEqual(800)
  await page.keyboard.press('Escape')
  expect(await page.isHidden('#reader')).toBe(true)
  await page.click('#read')
  expect(await page.isHidden('#reader')).toBe(false)

  // Left of the law and above the card: bare canvas. The middle of the screen
  // is not — the text window slides over it once the picture has moved aside,
  // and whether the click got there first depended on the machine's speed.
  await page.mouse.click(200, 300, { button: 'right' })
  expect(await page.isHidden('#card')).toBe(true)
  expect(await page.isHidden('#reader')).toBe(true)

  // time
  await page.fill('#year', '1950')
  expect(await page.textContent('#yearOut')).toContain('1950')

  await page.waitForTimeout(300)
  expect(problems).toEqual([])
}, 60_000)

test('the page works at phone size', async () => {
  const { page, problems } = await open({ width: 390, height: 780 })
  await page.click('#tuneBtn')
  // the panel must stay inside the screen and above the bottom bar
  const panel = (await page.locator('#tune').boundingBox())!
  expect(panel.x).toBeGreaterThanOrEqual(0)
  expect(panel.x + panel.width).toBeLessThanOrEqual(390)
  await page.click('#views button[data-view="2d"]')
  await page.click('#tuneBtn')

  // the text is a sheet over the lower part here; the card makes way for it
  await page.fill('#q', 'ge')
  await page.click('#hits button')
  await page.click('#read')
  await page.waitForSelector('#reader .r-body section')
  const sheet = (await page.locator('#reader').boundingBox())!
  expect(sheet.x).toBe(0)
  expect(sheet.width).toBe(390)
  expect(Math.round(sheet.y + sheet.height)).toBe(780)
  expect(await page.isHidden('#card')).toBe(true)
  await page.click('#reader .r-close')
  expect(await page.isHidden('#card')).toBe(false)

  await page.waitForTimeout(300)
  expect(problems).toEqual([])
}, 60_000)

test('a look that fails to start says so, and the choice is kept', async () => {
  const { page } = await open({ width: 390, height: 780 })
  const stored = () => page.evaluate(() => localStorage.getItem('openparagraph.look'))
  await page.route('**/looks/gewebe*', (route) => route.abort()) // a lost connection, as good as a missing GPU feature

  await page.selectOption('#look', 'gewebe')
  await page.waitForSelector('#notice:not([hidden])')
  expect(await page.textContent('#notice')).toBe('Die Darstellung „Gewebe“ konnte nicht gestartet werden. Es bleibt bei „Licht“.')
  expect(await page.inputValue('#look')).toBe('light') // the selector names what is drawn
  expect(await stored()).toBe('gewebe')
  const notice = (await page.locator('#notice').boundingBox())!
  expect(notice.x).toBeGreaterThanOrEqual(0)
  expect(notice.x + notice.width).toBeLessThanOrEqual(390)

  // a look that starts clears the message
  await page.selectOption('#look', 'ball')
  await page.waitForSelector('#notice', { state: 'hidden' })

  // the kept choice is tried again on the next visit, and fails the same way
  await page.evaluate(() => localStorage.setItem('openparagraph.look', 'gewebe'))
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForSelector('#notice:not([hidden])')
  expect(await page.inputValue('#look')).toBe('light')
  expect(await stored()).toBe('gewebe')

  // without the obstacle it starts
  await page.unroute('**/looks/gewebe*')
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForFunction(() => document.documentElement.dataset.look === 'gewebe')
  expect(await page.isHidden('#notice')).toBe(true)
}, 60_000)
