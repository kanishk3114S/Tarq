# ADR-0031: The landing page's light, in the whole app

Status: accepted, by instruction of the owner (December 2026). Extends [ADR-0026](ADR-0026-visual-refinement-v2.md), which stays valid.

## Why

After the second version of the landing page, the signed-in pages looked like another product: flat, still, and without the light of the two sides.

## Decision

- **Something behind the glass.** Every page of the app has two far lights, blue on the left and violet on the right. That gives the navigation, the history filters and the sign-in card something to be glass in front of. Everything else stays an opaque panel, and glass never lies inside glass.
- **One marker that slides.** Navigation, settings and segmented controls each have one marker moved with `transform`. Places have equal sizes, so nothing is measured in JavaScript.
- **Light in the colour of a side.** The setup summary, the open debate and the first card on Home carry the light of the side taken. All three lights are in the page and one is visible, so a change of side is a cross-fade and not a repaint. Without a side the light is neutral.
- **Small answers.** A tap presses, a saved setting ticks, a wrong code shakes, a message that can be undone shows the time left. That bar stops while the message is hovered or has focus, as its timer does.
- **An example beside sign-in.** It changes every eight seconds, so it has a pause button (WCAG 2.2.2). With reduced motion it only changes when asked.

## What does not change

Blue means For and violet means Against (D-18), never in one gradient. The mouse writes CSS variables and React does not render. Touch gets no lean. With reduced motion nothing moves. Contrast is computed for the new surfaces in their worst case, which made the side lights weaker than first drawn: .17 and .12.

## Consequences

- `apps/web/src/styles/app.css` holds all of it. No package was added.
- The step-up code of the topic editor stays a page with a glass card, not a dialog: there is nothing behind it to go back to.
- On a phone the settings links fold into rows, so their marker does not slide there.
