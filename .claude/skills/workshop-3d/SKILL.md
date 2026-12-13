---
name: workshop-3d
description: Use for any change to Sleigh the Backlog's home page 3D workshop in guard/web/app/workshop (scene.tsx, workshop.tsx, data.ts) - adding or changing a room, props, droids, beams, the sleigh, camera stops, captions, glow/post-processing, scroll behavior, or performance. Covers the dollhouse layout, the scroll-to-camera model, the palette, the rule that everything shown comes from the run record, and the glow and performance rules this scene already follows.
---

# The cutaway workshop (Sleigh the Backlog)

The home page (`guard/web/app/page.tsx`) shows the latest run as a cutaway workshop: five rooms in a row,
like a dollhouse with the front wall and roof removed. Each room is one step of a run. Scrolling moves the
camera from room to room while a caption card tells what that run recorded.

Before writing Next.js code, read `guard/web/AGENTS.md`: this Next 16 differs from older docs.

## Files

| File | Role |
|---|---|
| `app/workshop/data.ts` | `toWorkshop(run)` turns a `RunView` into `WorkshopData`, the only data the scene and captions get. |
| `app/workshop/workshop.tsx` | Client wrapper: pinned tall section, scroll → `progress`, captions, step rail, WebGL check, reduced motion, off-screen pause. Loads the scene with `dynamic(..., { ssr: false })`. |
| `app/workshop/scene.tsx` | The R3F `<Canvas>`: `Rig` (camera), `Shell`, the five rooms, `Snow`, `Outside`, `Effects`. |
| `lib/brand.ts` | `NAME` (still `[Name]`) and `TAGLINE`. Never hard-code the product name. |

## The rule that matters most: show only what the run recorded

Every number, attack, fix summary, verdict and PR link comes from the run record through `toWorkshop`.
Never invent figures, attacks or PRs for the scene or the captions. If the run is a sample, a dry run or used a
stand-in fixer, `sampleNote` says so and must stay visible on the first card. To show something new, add it
to `WorkshopData` in `data.ts` from the run's events, then use it.

The target app `elf-orders` is a separate repo and is off limits: only describe it.

## Layout and camera model

- Rooms sit along x: `cx(i) = i * ROOM` with `ROOM = 4.4`, wall height `H = 2.6`, depth `D = 4.2`. `MID = cx(2)`.
- Rooms, in order, match the `STEPS` and `captions()` in workshop.tsx:
  0 `Mailroom` (deploy arrives, cards = 1 + holes), 1 `Sandbox` (turrets + `Beam` per attack, red before → green after),
  2 `Workbench` (fixer `Droid`, lamp), 3 `Inspection` (read-only reviewer droid with visor, status light),
  4 `Sleigh` (one `Gift` per PR, leaves as progress passes the room).
- `STOPS` is the camera path: overview, one stop per room, overview after. Total stops = `captions().length` = 7.
  Look points sit left of each subject so the subject lands right of the caption card (card is top-left).
- `progress.current` is in stops (0..6, fractional). `Rig` lerps between neighboring stops with smoothstep and
  adds a little pointer parallax. Scene parts that react to scroll read `progress` inside `useFrame`: never
  put scroll in React state inside the Canvas.

Adding a room means: a new component placed at `cx(i)`, a `STOPS` entry, a `STEPS` label, a caption, and a
floor color in `FLOORS`. Keep the number of stops, steps and captions in sync.

## Palette and type

Scene colors live in `C` in scene.tsx and match the CSS tokens in `globals.css`:
frost `#e4eaee` (background + fog), snow, plaster, spruce/cut `#16302b` (ink, wall cut line), pine `#2e6b57` (good/pass),
lantern `#f2b544` (light, the fixer's eye), alarm `#d2402f` (got in), wood, steel, glass.
Red means "an attack got in", green means "blocked after the fix". Don't use them for anything else.
Fonts: Bricolage Grotesque (display) and JetBrains Mono (code), set in `layout.tsx`.

## Glow and post-processing

`Effects` runs Bloom (`luminanceThreshold` 1.05, mipmap blur), Vignette and Noise through
`@react-three/postprocessing`. Only unlit parts glow. To make something glow, give it
`emissive` with `emissiveIntensity` above 1 and `toneMapped={false}` (see the droid eyes, `Beam`, the inspection
status light). Don't lower the threshold below 1: the snowy, bright scene would bloom everywhere.
Grain is off when reduced motion is on.

## Performance and accessibility rules already in place: keep them

- `PerformanceMonitor`: starts at dpr 1.75, steps down on decline, falls back to dpr 1 and no effects.
- `frameloop` is `'never'` while the tour section is off screen (IntersectionObserver in workshop.tsx).
- `gl.antialias` is false because the `EffectComposer` does its own multisampling (4).
- Shadows: one directional light with a 2048 map. Don't add more shadow-casting lights.
- Reuse module-level vectors in `useFrame` (`v`, `l`, `w`), don't allocate per frame. Many repeated small things go in one
  draw call: `Snow` is a single `Points`. Use instancing for anything similar.
- Every animation takes `reduced` and stops or snaps when `prefers-reduced-motion` is set.
- The canvas is `aria-hidden`; the caption cards carry the meaning, and `gl === false` shows a text fallback.
  Anything the scene shows must also be said in a caption.

## Checking a change

1. `cd guard/web && npx tsc --noEmit`
2. Dev server on port 3311 (`npx next dev -p 3311`). Scroll through all 7 stops, check the console for errors,
   and check one narrow (phone) width: the caption card and the rail must not cover the room in view.

General technique: `threejs-react-three-fiber`, `threejs-postprocessing`, `threejs-performance`, `gsap-scrolltrigger`
(only if the scroll model is ever moved to GSAP).
