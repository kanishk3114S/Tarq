# ADR-0016: One file per upload, with retry

Status: accepted (PRD section 6, D-16)

## Decision

No chunked upload.

## Why

Ten minutes at 32 kbps is about 2.4 MB, below the 5 MB minimum part of S3 multipart upload.

## Where it holds

`services/api/src/platform/storage.js` signs single uploads with a fixed size and type.
