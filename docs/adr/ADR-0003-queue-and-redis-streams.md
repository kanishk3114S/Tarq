# ADR-0003: Turns run through a queue, events through Redis Streams

Status: accepted (PRD section 6, D-03)

## Decision

An interactive turn is a job on the high priority `turn` queue. Its events are written to a Redis Stream, and an SSE endpoint reads from there.

## Why

A dropped mobile connection must not lose a turn.

## Where it holds

`services/api/src/platform/{queues,event-stream,sse}.js`. Tests: forced reconnect, worker killed mid-job, stale event id.
