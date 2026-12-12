import type { GraphNode, GraphEdge, LawText, MetaTaxonomy } from './types'

export async function loadNodes(jurisdiction = 'de-bund'): Promise<GraphNode[]> {
  const res = await fetch(`/data/${jurisdiction}/nodes.json`)
  if (!res.ok) throw new Error(`nodes.json: HTTP ${res.status}`)
  return res.json() as Promise<GraphNode[]>
}

export async function loadEdges(): Promise<GraphEdge[]> {
  const res = await fetch('/data/_global/edges.json')
  if (!res.ok) throw new Error(`edges.json: HTTP ${res.status}`)
  return res.json() as Promise<GraphEdge[]>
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
