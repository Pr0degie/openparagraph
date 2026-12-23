# Archived: 3d-force-graph renderer

The **superseded** frontend built on `3d-force-graph` (2D / 2.5D / 3D views,
sphere meshes, tooltip + side panel). Kept for reference only: it lives outside
`web/src/`, so it is neither type-checked nor bundled, and the `3d-force-graph`
dependency has been removed from `web/package.json`.

**Why it was retired:** see `docs/decisions/012-spore-cloud-renderer.md`. One
mesh group per law was too heavy for phones and looked nothing like the drifting
spores the project is about. The spore cloud draws the whole corpus in two draw
calls.

Safe to delete once nothing here is worth looking up any more.
