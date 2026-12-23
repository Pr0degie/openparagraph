import type { GraphNode, GraphEdge, LawText, MetaTaxonomy } from './types'

/**
 * The body of a data file. Every failure names the file, which is how main.ts
 * tells "no data" from "no WebGL" — also when a host answers a missing file
 * with the page itself (status 200, HTML).
 */
async function parsed<T>(res: Response, file: string): Promise<T> {
  if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`)
  try {
    return (await res.json()) as T
  } catch {
    throw new Error(`${file}: not JSON`)
  }
}

export async function loadNodes(jurisdiction = 'de-bund'): Promise<GraphNode[]> {
  return parsed(await fetch(`/data/${jurisdiction}/nodes.json`), 'nodes.json')
}

/**
 * The references. `edges-slim.json` leaves out what the cloud does not draw;
 * data built before it existed has only the full list (ADR 018).
 */
export async function loadEdges(): Promise<GraphEdge[]> {
  try {
    return await parsed<GraphEdge[]>(await fetch('/data/_global/edges-slim.json'), 'edges-slim.json')
  } catch {
    return parsed(await fetch('/data/_global/edges.json'), 'edges.json')
  }
}

/**
 * The text of one law, fetched when it is opened. Null when there is none —
 * old data without text files, a law the pipeline could not render, no network.
 * Rejects only when `signal` aborts the request.
 */
export async function loadLawText(node: GraphNode, signal?: AbortSignal): Promise<LawText | null> {
  if (!node.slug) return null
  try {
    const res = await fetch(`/data/${node.jurisdiction}/laws/${encodeURIComponent(node.slug)}.json`, { signal })
    if (!res.ok) return null
    const text = (await res.json()) as LawText
    return Array.isArray(text.norms) ? text : null
  } catch (err) {
    if (signal?.aborted) throw err
    return null // not JSON: a dev server answers a missing file with the page itself
  }
}

/** The legend is optional: without the taxonomy the cloud still renders. */
export async function loadTaxonomy(): Promise<MetaTaxonomy | null> {
  try {
    const res = await fetch('/data/_global/meta-taxonomy.json')
    return res.ok ? ((await res.json()) as MetaTaxonomy) : null
  } catch {
    return null
  }
}
