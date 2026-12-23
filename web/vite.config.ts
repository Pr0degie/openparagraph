import { defineConfig, type ResolvedConfig } from 'vite'
import { cpSync, createReadStream, readdirSync, rmSync, statSync } from 'fs'
import { basename, join, resolve, dirname, sep } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const pipelineData = resolve(__dirname, '../data')

/**
 * Puts the pipeline's output at `to`, replacing whatever is there: the build
 * has already copied the 20-law fixture from public/data to that place, and a
 * fixture file left next to real ones would belong to a different graph.
 * Dotfiles are markers of git and Snakemake, not data.
 */
export function copyData(from: string, to: string): void {
  const hasNodes = readdirSync(from, { withFileTypes: true }).some(
    (entry) => entry.isDirectory() && statSync(join(from, entry.name, 'nodes.json'), { throwIfNoEntry: false })?.isFile(),
  )
  if (!hasNodes) throw new Error(`no pipeline data in ${from}: the build would ship the fixture. Run the pipeline first.`)
  rmSync(to, { recursive: true, force: true })
  cpSync(from, to, { recursive: true, filter: (path) => path === from || !basename(path).startsWith('.') })
}

let resolved: ResolvedConfig

export default defineConfig({
  server: { host: '0.0.0.0' },
  plugins: [
    {
      // ../data/* is served at /data/*: in dev by reading it in place, in a
      // build by copying it into dist (about 6,000 files, 200 MB).
      name: 'pipeline-data',
      configResolved(config) {
        resolved = config
      },
      writeBundle() {
        copyData(pipelineData, resolve(resolved.root, resolved.build.outDir, 'data'))
      },
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const url = req.url ?? ''
          if (!url.startsWith('/data/')) return next()
          const rel = url.slice('/data'.length).split('?')[0]
          const filePath = join(pipelineData, rel)
          // The URL arrives raw: "/data/../../x" would otherwise leave ../data
          // and serve any file this process can read.
          if (!filePath.startsWith(pipelineData + sep)) return next()
          try {
            if (statSync(filePath).isFile()) {
              res.setHeader('Content-Type', 'application/json')
              res.setHeader('Cache-Control', 'no-cache')
              createReadStream(filePath).pipe(res as never)
              return
            }
          } catch {
            // not found — fall through to public/data/ fixtures
          }
          next()
        })
      },
    },
  ],
})
