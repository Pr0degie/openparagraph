// Which edge file the page reads: the slim one, or the full one where the data
// was built before the slim one existed (ADR 018).
import { afterEach, expect, test, vi } from 'vitest'
import { loadEdges } from '../src/data'

const edge = { source: 'de-bund/ZPO', target: 'de-bund/BGB', type: 'explicit', weight: 1 }
const asked: string[] = []

function host(files: Record<string, () => Response>): void {
  asked.length = 0
  vi.stubGlobal('fetch', async (url: string) => {
    const file = url.split('/').pop()!
    asked.push(file)
    return files[file]?.() ?? new Response('', { status: 404 })
  })
}
afterEach(() => vi.unstubAllGlobals())

test('the slim file is enough', async () => {
  host({ 'edges-slim.json': () => Response.json([edge]) })
  expect(await loadEdges()).toEqual([edge])
  expect(asked).toEqual(['edges-slim.json'])
})

test('without a slim file the full one is read', async () => {
  host({ 'edges.json': () => Response.json([edge]) })
  expect(await loadEdges()).toEqual([edge])
  expect(asked).toEqual(['edges-slim.json', 'edges.json'])
})

test('a host that answers a missing file with the page itself counts as missing', async () => {
  host({
    'edges-slim.json': () => new Response('<!DOCTYPE html>', { status: 200 }),
    'edges.json': () => Response.json([edge]),
  })
  expect(await loadEdges()).toEqual([edge])
})

test('with neither file the error names edges.json', async () => {
  host({})
  await expect(loadEdges()).rejects.toThrow(/edges\.json: HTTP 404/)
})
