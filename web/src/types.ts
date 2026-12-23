export interface Classification {
  scheme: 'FNA'
  code: string | null
  main_group: number | null
}

export interface GraphNode {
  id: string
  slug?: string // the source's key for the law; names its text file. Absent in data built before ADR 015
  jurisdiction: string
  jurabk: string | null
  title: string | null
  classification: Classification
  meta_cluster: string | null
  created_at: string | null
  repealed_at: string | null
  x: number
  y: number
  z?: number // optional semantic depth (pipeline 3D layout); absent in 2D-only data
  fx?: number // flat map for the 2D view, in world units (pipeline relax_flat);
  fy?: number // absent in data built before it existed
  color: string
  size: number
  degree: number
  in_degree?: number // laws citing this one; absent in data built before ADR 012
}

export interface GraphEdge {
  source: string
  target: string
  type: string
  weight: number
  count?: number // how often the source names the target (explicit edges, ADR 011)
}

/**
 * One entry of a law's text, in the order of the law. A division heading
 * ("Buch 1 – Allgemeiner Teil") has a `level` (1 = outermost); everything
 * else is a provision with `html` and usually a `label` ("§ 1") and a `title`.
 */
export interface LawNorm {
  label?: string
  title?: string
  html?: string // rendered by the pipeline from a fixed set of tags, all text escaped
  level?: number
}

/** `/data/<jurisdiction>/laws/<slug>.json`: the text of one law (pipeline stage 14). */
export interface LawText {
  jurisdiction: string
  slug: string
  source?: string // the law's official page
  norms: LawNorm[]
}

/** `/data/_global/meta-taxonomy.json`: classification scheme → group → cluster + colour. */
export type MetaTaxonomy = Record<string, Record<string, { cluster: string; color: string }>>
