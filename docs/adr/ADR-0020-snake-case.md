# ADR-0020: `snake_case` across every boundary

Status: accepted (PRD section 6, D-20)

## Decision

In MongoDB, APIs, events and Python. Local JavaScript variables use `camelCase`.

## Why

One spelling and no mapping layer.

## Where it holds

Contract tests in both languages reject other names, because unknown fields are refused.
