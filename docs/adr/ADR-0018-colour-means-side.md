# ADR-0018: Colour shows the side

Status: accepted (PRD section 6, D-18)

## Decision

Blue is For, violet is Against, and neither is used as decoration. The person's own controls are warm white. The main action is blue because it starts the first side.

## Why

Colours with a job do not look like a generic dashboard.

## Where it holds

`apps/web/src/styles/tokens.css`. Side is also shown by shape (▲ For, ▼ Against) and by name, never by colour alone. 33 text and surface pairs are checked by `npm run check:contrast`.
