# Panel Builder

Design, wire and document low-voltage control panels. Geometry in millimetres, SVG end to end.

## Status
| Area | State |
|---|---|
| Core (`packages/core`): terminals, colour rules, duct routing (no wire over an unconnected terminal), BOM, SVG sheets, PNG | Done, tested vs. reference project |
| Editor (`apps/web`): rail drag, click-to-wire, wire list, recolour, labels, undo/redo, autosave, PNG/SVG/CSV export, live Checks panel | Done, Playwright-tested |
| Power supply configurator (`power.ts`): add, remove, reorder parts, jumpers, fuses, custom parts; BOM, Detail A and checks follow | Done, tested |
| New-panel wizard (`wizard.ts`): 28 in (max 2 doors) or 42 in (1-4); places and wires hubs, UPS kit, strip, jumpers, doors, switch | Done, tested. 28 in hole pattern and duct positions are approximate |
| Per-door "Needs continuous power" (editor and wizard): off drops Power +/- and their wires; load checks then run through the hub relay | Done, tested |
| Per-door "Trigger needs power": off wires the trigger to the hub LOCK NO / COM and drops that TRG terminal (and fuse / 0 V if no continuous power) (`circuits.ts`) | Done, tested |
| Dimensions sheet (`dimensions.ts`), fifth export, inches: device and duct/rail positions from the top and left edges, overall sizes | Done, tested |
| No door needs power: no UPS, battery, strip or AC cord, and no Detail A sheet | Done, tested |
| DXF export (`dxfExport.ts`): one R12 file, inches, true size; all views, layers per element and wire colour, blocks per device, BOM and wire list | Done, checked with ezdxf |
| Validation (`validate.ts`) | Done except over-current and mixed-gauge (need data; see QUESTIONS.md) |
| Versioning (`versioning.ts`): diff, orphaned wires, never re-maps | Done; used by API and block editor |
| Revisions (`revisions.ts` + API): append-only, stale tab gets 409 | Done; API race-tested on real Postgres (PGlite) |
| Import (`import/`): Phoenix project PDF -> assembly draft; DXF -> block draft with scale recovery | Done, tested on the real Phoenix PDF. Vector-PDF *dimensioned drawings* not done. Vision/raster import: dropped by decision |
| Block editor (`apps/web/src/BlockEditor.tsx`) | Built, then removed from the app for rev 1 (too complex). The code is kept but not shipped or browser-tested |
| API (`apps/api`, Hono + Drizzle): blocks, versions, projects, revisions, BOM, validate, upgrade preview, zip/PDF export | Done, tested; **auth is a stub** until Clerk keys exist |
| Not wired yet (needs your accounts): Clerk auth, Neon migration run, the web app talking to the API, PR previews | See SETUP.md |

## Architecture decision
Vite + React (client-side SVG editor) with a small Node API, rather than Next.js: the editor is a pure client app with no SSR needs, and the worker must share the same `@panel/core` drawing code, which is simpler with a plain Node API than with Next route handlers.

## Free-tier plan
Render free web service (sleeps when idle, ~30 s cold start), Neon free Postgres, Clerk free tier; uploads and exports are stored in Neon (no object storage account). Render has no free background worker, so import/render jobs run in the web service (pg-boss in-process). Everything is free: vision-LLM (raster) import is out of scope for now, so import covers DXF and vector PDF only. The editor works fully offline in the browser (localStorage) with no server at all.

## Local setup
    npm install
    npm test                      # vitest: BOM == data/bom.csv, colour rules, routing, sheet rendering
    npm run dev                   # editor at http://localhost:5173 (no server or accounts needed)
    npm run e2e                   # Playwright (starts its own servers)
    AUTH_MODE=dev DATABASE_URL=... npm run start -w apps/api   # API (dev auth trusts x-org-id header)
    npm run render:ref            # writes out/lv-panel-{1..4}.png from data/reference-project.json

## Env vars (when API/worker land)
DATABASE_URL (Neon pooled), DATABASE_URL_DIRECT (migrations), CLERK_SECRET_KEY, CLERK_PUBLISHABLE_KEY.

## Reference project
`data/reference-project.json` parses with `ProjectSchema`; `npm run render:ref` reproduces the four reference sheets (fonts bundled in `packages/core/fonts`, so output does not depend on the host).

## Known gaps vs. spec
- Routing is the prototype algorithm. A test reports 3 wires that pass over unconnected terminals (UPS local hops); fixing this (spec 5.3) needs the A* router.
- Device artwork is still drawn in code, not stored as block artwork primitives.
- BOM rules live in `packages/core/src/bom.ts`, not yet on blocks.
