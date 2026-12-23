// The build's copy step: what is in ../data replaces the fixture in dist/data.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { copyData } from '../vite.config'

let dir: string
const write = (path: string, text: string) => {
  mkdirSync(join(dir, path, '..'), { recursive: true })
  writeFileSync(join(dir, path), text)
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'openparagraph-'))
  // what vite has already copied from web/public
  write('dist/data/de-bund/nodes.json', 'fixture')
  write('dist/data/_global/only-in-fixture.json', 'fixture')
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

test('the pipeline data replaces the whole fixture, without marker files', () => {
  write('data/de-bund/nodes.json', 'real')
  write('data/de-bund/laws/bgb.json', 'text')
  write('data/de-bund/laws/.snakemake_timestamp', '')
  write('data/.bundle.done', '')
  copyData(join(dir, 'data'), join(dir, 'dist/data'))
  expect(readFileSync(join(dir, 'dist/data/de-bund/nodes.json'), 'utf8')).toBe('real')
  expect(readFileSync(join(dir, 'dist/data/de-bund/laws/bgb.json'), 'utf8')).toBe('text')
  // a fixture file next to real data would describe a different graph
  expect(existsSync(join(dir, 'dist/data/_global/only-in-fixture.json'))).toBe(false)
  expect(existsSync(join(dir, 'dist/data/de-bund/laws/.snakemake_timestamp'))).toBe(false)
  expect(existsSync(join(dir, 'dist/data/.bundle.done'))).toBe(false)
})

test('without pipeline data the build stops instead of shipping the fixture', () => {
  mkdirSync(join(dir, 'data'))
  expect(() => copyData(join(dir, 'data'), join(dir, 'dist/data'))).toThrow(/no pipeline data/)
})
