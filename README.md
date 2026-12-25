# Woody

A woodworking planner that runs entirely in the browser. Lay out a project in 3D
from real boards and panels, set angled end cuts, and get a cut list with stock
layouts and a shopping list. Works on a phone as well as a computer.

## What it does

- **Design in 3D.** Add boards (dimensional lumber) and panels (sheet goods), or
  generate a table/workbench or a box/planter from a template. Tap a part to
  select it, drag to slide it along the floor or lift it; it snaps to the faces
  of other parts and to a grid. Every size, position and rotation can also be
  typed exactly.
- **Angled cuts.** Each end of a board takes a miter (across the width) and a
  bevel (through the thickness), drawn in 3D and listed in the cut list. Length
  is always long point to long point.
- **Overlap check.** Parts that cut into each other are outlined in red.
- **Cut list.** Identical parts are grouped and lettered. Lumber is packed onto
  the board lengths you can buy and panels are nested on sheets with straight
  edge-to-edge cuts, both allowing for the blade kerf. Tick parts off as you
  cut them, or print the list.
- **Shopping.** Pick a store (Bauhaus, Byggmax, Hornbach or Jula) and each
  material and supply gets a link to that store's search. Pin the product page
  and price you choose per store and Woody totals the trip and compares stores.
  Lumber is priced per metre, sheets per sheet, supplies each.
- **Command menu and shortcuts.** `⌘K` / `Ctrl+K` opens a searchable menu of
  every action. `?` lists the keyboard shortcuts, and each one can be changed.
- **Tutorial.** A guided walk-through runs on the first visit and can be
  replayed from the `?` button or the command menu.
- **Saving.** Projects autosave in the browser. Export and import a project
  file, or copy a share link that carries the whole project in the URL.

All dimensions are millimetres. Stock sizes, the blade kerf and the snap grid
are set per project under **Stock**.

## Adding a store

Stores live in `src/lib/stores.ts`. A store is a name, its domain and a function
that builds a search URL; add an entry to `STORES` and it appears in the
shopping view. These retailers have no public price feed a browser can call, so
prices and product links are entered by hand and saved with the project.
Product links are only accepted on the store's own domain.

## Develop

```bash
pnpm install
pnpm dev
```

`pnpm test` runs the geometry, packing and sharing tests. `pnpm build` writes a
static site to `dist/`.

## Deploy

`.github/workflows/deploy.yml` builds and publishes to GitHub Pages on every
push to `main`. In the repository settings, set **Pages → Source** to
**GitHub Actions** once.
