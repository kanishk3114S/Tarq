# ADR-0026: Visual refinement, version 2

Status: accepted, by instruction of the owner (December 2026). Replaces PRD 30.2, 30.3 and 31 as they were in Phase 1.

## Why

The first version was sound but looked heavy: 64 px headlines at weight 650, flat slabs of colour in the hero, sharp 6 px corners and hairlines on a flat black page.

## Decision

- **Type.** Headings are Anek at weight 500 and normal width, at most 54 px in the hero and 36 px in sections. We compared renderings of Anek, Geist, Plus Jakarta Sans and Instrument Sans. The heaviness came from the weight and the stretched width, not from the family, and Anek is the only one of the four that also covers Devanagari. Interface text uses Plex 400 and 500 instead of 400 and 600.
- **Shape.** Buttons and badges are pills, controls have a 12 px radius, inner panels 14 px and panels 22 px.
- **Depth.** Two materials, both in `apps/web/src/styles/glass.css`. A _panel_ is opaque, with a rim of light along the top edge. _Glass_ is translucent and blurs what is behind it. Glass is only used where something is behind it: the header, the two cards in the hero and the front of a folder.
- **Light.** One listener (`lib/pointer.js`) writes the position of the mouse to CSS variables, so a card can catch the light, lean a few degrees or pull a button slightly. React does not render while the mouse moves.
- **Motion.** 120 to 420 ms with `cubic-bezier(0.22, 1, 0.36, 1)`. Sequences play once and end within 5 seconds, so nothing needs a pause button (WCAG 2.2.2).

## What does not change

Blue still means For and violet still means Against (D-18), and the two are never blended into one gradient. Text keeps 4.5 to 1 and control outlines 3 to 1, now also measured on glass in its worst case: the brightest colour behind it and the light on top. No neon outlines, rainbow gradients, emoji or the phrase in PRD 32.

## Consequences

- `static-checks.mjs` allows gradients and backdrop blur in `src/styles/` only, and rejects a gradient that mixes the two sides or uses `conic-gradient`.
- `contrast-check.mjs` computes the glass surfaces.
- The outline of a secondary button is softer than 3 to 1. Its label identifies it, which WCAG 1.4.11 allows. Inputs, switches and segmented controls keep the strong outline.
- The dial draws its arc with `stroke-dashoffset`, the one exception to "transform and opacity only". It repaints one small drawing for 900 ms.
- No package was added. Motion and Lucide were considered: CSS, the Web Animations API and our own icons do the same for no extra bytes.

## Sources of ideas

The layered folder follows the idea of [glass-folder-cards](https://21st.dev/@kedhareswer/components/glass-folder-cards) by kedhareswer on 21st.dev, seen as pictures only. All code, shapes and colours here are our own.
