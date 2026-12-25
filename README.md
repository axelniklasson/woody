# Woody

A woodworking planner that runs entirely in the browser. Lay out a project in 3D
from real boards and panels, set angled end cuts, and get a cut list with stock
layouts, an assembly plan and a shopping list. Works on a phone as well as a
computer, in Swedish (the default) and English.

## What it does

- **Design in 3D.** Add boards (dimensional lumber) and panels (sheet goods), or
  generate one from a template: a table or workbench, a box or planter, or the
  timber frame of a shed, garage, sauna, bike shed, carport or roof, with stud
  walls, a door opening, floor joists and rafters cut to the pitch. Each
  template shows a picture of what it will build and sorts its parts into
  layers (a building gets one for the floor, each wall, the roof and the
  benches, so a wall can be hidden to see inside), and the buildings come with
  a load check: pick your snow zone and roofing and it works out, to Eurocode
  5 for C24 timber, whether the rafters, tie beams, studs, door header, floor
  joists, beams and posts are strong enough, and what size would be if not.
  It is a first check, not a structural engineer's sign-off: wind, bracing,
  fixings and foundations are not covered. Tap a part to
  select it, drag to slide it along the floor, and hold `⌥` / `Alt` (or switch
  to **Lift**) to move it up and down. It snaps flush against other parts,
  level with their edges and centres (a pink line shows what it lined up
  with), and to a grid; hold `Shift` to ignore the grid. Drag the round
  handles on a selected part to stretch it until it meets another part. In
  **Rotate** mode a selected part gets three rings, one for each of its own
  axes; drag one to turn it, with `Shift` for 15° steps. Hold `⌘` / `Ctrl`
  while dragging to pull out a copy. Every size, position and rotation can
  also be typed exactly.
- **Several parts at once.** `Shift`- or `⌘` / `Ctrl`-click parts in the 3D
  view or in the parts list (or use **Select several** on a phone) to select
  more than one. Drag any of them to move them all, `⌘` / `Ctrl`-drag to copy
  them all, and delete them together. `⌘A` / `Ctrl+A` selects everything.
  With several selected, `⌥` / `Alt`-drag copies them and lifts the copy
  straight up, for a second tier.
- **Layers.** Group the selected parts into a layer (`⌘G` / `Ctrl+G`, or
  **Group** in the parts list). A layer can be renamed, folded, selected as a
  whole by its name and hidden from the 3D view; hidden parts still count in
  the cut list, the plan and the shopping list. Move parts between layers
  from the inspector.
- **Sizes of your own.** Pick **Custom size…** when adding a part to type in a
  board size that is not in the list, such as 45 × 25. It joins the project's
  materials, and can be kept so every new project starts with it.
- **Finishes.** Each material is untreated, pressure-treated (green or
  brown) or painted. The finish colours it in the 3D view, the cutting
  diagrams and the plan, and treated wood is searched for by that name in the
  stores. Any material can also be given a colour of your own.
- **Angled cuts.** Each end of a board takes a miter (across the width) and a
  bevel (through the thickness), drawn in 3D and listed in the cut list. Length
  is always long point to long point. Pointing at the start or end cut, or
  typing in it, marks that end of the part in the 3D view.
- **Overlap check.** Parts that cut into each other are outlined in red.
- **Cut list.** Identical parts are grouped and lettered. Lumber is packed onto
  the board lengths you can buy and panels are nested on sheets with straight
  edge-to-edge cuts, both allowing for the blade kerf. Tick parts off as you
  cut them, or print the list.
- **Assembly plan.** Woody finds where parts touch and writes the build as
  numbered steps from the floor up, each with a picture, the screws it needs
  and where to pre-drill. Change how any joint is fixed (screws, nails, angled screws,
  angle bracket, joist hanger, dowels, glue) and the hardware list follows.
  Tick steps off, add your own, copy the plan as text or print it.
- **Screws and nails.** In **Fasten** mode (`N`) rings show where a screw or
  nail can go where two parts sit flat against each other: the middle of the
  contact and its corners, set in from the edges. Pick screw or nail, tap a
  ring to put one in, tap it again to take it out. One joint can hold both. Select a part to see only
  its joints. Placed ones show as heads on the wood, set the count and size in
  the assembly plan, and land on the shopping list.
- **Shopping.** Pick a store (Bauhaus, Byggmax, Hornbach or Jula) and each
  material, piece of hardware and supply gets a link to that store's search.
  Pin the product page and price you choose per store and Woody totals the
  trip and compares stores. Lumber is priced per metre, sheets per sheet,
  screws per pack, supplies each.
- **Command menu and shortcuts.** `⌘K` / `Ctrl+K` opens a searchable menu of
  every action. `?` lists the keyboard shortcuts, and each one can be changed.
- **Tutorial.** A guided walk-through runs on the first visit and can be
  replayed from the `?` button or the command menu.
- **Language.** The `SV` / `EN` button in the top bar switches between Swedish
  and English; the choice is remembered.
- **Saving.** Projects autosave in the browser. Export and import a project
  file, or copy a share link that carries the whole project in the URL.
- **Sharing.** The share button draws a picture of the model with its name
  and size, signed "Made with Woody", and hands it to the device's share
  sheet together with the link that opens the plan (on iPhone, Android and
  Safari on a Mac). Elsewhere the picture can be saved and the link copied.
  Parts in hidden layers are left out of the picture.

All dimensions are millimetres. Stock sizes, the blade kerf and the snap grid
are set per project under **Stock**.

## Adding a store

Stores live in `src/lib/stores.ts`. A store is a name, its domain and a function
that builds a search URL; add an entry to `STORES` and it appears in the
shopping view. These retailers have no public price feed a browser can call, so
prices and product links are entered by hand and saved with the project.
Product links are only accepted on the store's own domain.

## Adding or changing text

The English text in the code is the key: `t("Add board")`. Swedish lives in
`src/i18n/sv-*.ts`. `pnpm test` fails if a text in the code has no Swedish, or
if a Swedish entry is no longer used. A third language is another dictionary
and an entry in `LANGS` in `src/i18n/index.ts`.

## Develop

```bash
pnpm install
pnpm dev
```

`pnpm test` runs the geometry, packing, joint, plan, sharing and translation
tests. `pnpm build` writes a
static site to `dist/`.

## Deploy

`.github/workflows/deploy.yml` builds and publishes to GitHub Pages on every
push to `main`. In the repository settings, set **Pages → Source** to
**GitHub Actions** once.
