# Impactor

Browser impact simulator: photorealistic Earth, any object, physically correct impact. Spec: `.scratch/impactor/spec.md`. Science sources: `docs/science/`.

## Commands
- `npm test` - Vitest, all `*.test.ts` (fast suite, run before every commit)
- `npm run typecheck` - TypeScript, no emit
- `npm run dev` - Vite dev server; game at `/`, module harness pages at `/dev/<name>.html`
- `npm run build` - typecheck + static build to `dist/`

## Rules
- `src/contracts/` is the shared interface. Change it only on purpose and update every implementer.
- All numbers come from `src/physics`. Renderer, effects and UI never compute physics.
- Every physics value is a `Quantity` with a `Source`; tests compare against `docs/science/` reference cases.
- Units are SI everywhere; world space is ECEF metres; simulation time 0 = impact or burst.
- Look: near-black, muted desaturated blue accents, thin type; no orange accents, no corner glows.
- Data and models must be free and licensed for a public site; record each in the attribution list.

## Layout
- `src/physics` scaling laws (Collins et al. 2005 baseline)
- `src/trajectory` Earth-Moon-Sun throw propagation
- `src/ocean` shallow-water wave and flooding solvers
- `src/globe` three.js globe, imagery, terrain, atmosphere, clouds, lighting
- `src/effects` procedural impact visuals driven by physics results
- `src/ui` panels, timeline clock, scenario codec
- `scripts/data` offline preprocessing of population, places and bathymetry
- `dev/` standalone harness pages per module
