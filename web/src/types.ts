export interface Classification {
  scheme: 'FNA'
  code: string | null
  main_group: number | null
}

export interface GraphNode {
  id: string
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

/** `/data/_global/meta-taxonomy.json`: classification scheme → group → cluster + colour. */
export type MetaTaxonomy = Record<string, Record<string, { cluster: string; color: string }>>
