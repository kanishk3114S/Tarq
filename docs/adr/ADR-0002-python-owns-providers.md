# ADR-0002: Python owns every AI provider call

Status: accepted (PRD section 6, D-02)

## Decision

Speech to text, language models and text to speech are called from `services/ai` only. Node owns storage, users, quotas and every public API.

## Why

One place for provider keys, fallbacks, cost and safety.

## Where it holds

Provider keys are given to the ai process alone. Static check for provider addresses in Node code.

## Known limit

The ai service remembers signatures it has accepted, so a captured request cannot be sent twice. That memory belongs to one process. With several ai replicas, a captured request could reach another one within 60 seconds. The private network is the first defence. Before running more than one replica, move the memory to a shared store or accept this in writing.
