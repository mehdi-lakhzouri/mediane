---
title: Validation and error handling
document_id: MED-BE-003
last_reviewed: 2026-12-06
verified_against_commit: 741523d
implementation_status: implemented
deployment_status: production
validation_scope: unit tests of the filter and pipe; e2e suites
classification: public-sanitized
---

# Validation and error handling

## Input validation

`common/http/validation/validation.pipe.ts` registers one global `ValidationPipe`:

| Option | Effect |
| --- | --- |
| `whitelist`, `forbidNonWhitelisted` | Unknown properties are rejected, not silently dropped |
| `forbidUnknownValues` | Objects without validation metadata are rejected |
| `transform`, `enableImplicitConversion: false` | DTO instances are built; types are converted only where a DTO says so |
| `validationError: { target: false, value: false }` | Error details never echo the submitted values |

Other input limits:

- JSON and URL-encoded bodies are limited to 100 kB; device routes keep the raw body for signature
  verification.
- Sort fields, enumerations and identifiers are checked with `@IsIn`, `@IsEnum` and `@IsUUID`.
- Avatars are re-encoded server-side (`sharp`) before storage.

## Response envelope

Every response, success or failure, has the same shape (`ResponseEnvelopeInterceptor`):

```json
{ "data": {}, "meta": { "requestId": "…", "timestamp": "…" }, "error": null }
```

On failure `data` is `null` and `error` is `{ "code": "…", "message": "…", "details": [ … ] }`.
`meta` may carry pagination. The `x-request-id` header is exposed to clients and joins the response,
the API log, the audit trail and the security event.

## Errors

Domain errors extend `AppError` with a stable public `code` and an `ErrorKind` mapped to HTTP:

| Kind | HTTP |
| --- | --- |
| `VALIDATION` | 400 |
| `UNAUTHENTICATED` | 401 |
| `FORBIDDEN` | 403 |
| `NOT_FOUND` | 404 |
| `CONFLICT` | 409 |
| `BUSINESS_RULE` | 422 |
| `NOT_IMPLEMENTED` | 501 |

Framework errors (routing, body parser, throttler) get generic codes: `BAD_REQUEST`,
`UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `METHOD_NOT_ALLOWED`, `CONFLICT`, `PAYLOAD_TOO_LARGE`,
`UNSUPPORTED_MEDIA_TYPE`, `RATE_LIMITED`, `NOT_IMPLEMENTED`, `SERVICE_UNAVAILABLE`. Anything else is
`500 INTERNAL_ERROR` with a fixed message: no stack trace, SQL error or exception text reaches the
client.

`AllExceptionsFilter` also:

- logs server errors with the request ID;
- counts 403 responses by code (`mediane_access_denied_total`);
- emits `http.access_denied` (403), `http.rate_limited` (429) and `http.csrf_rejected` security
  events.

Plain 401 responses write no security event on purpose (they are visible in the Caddy access log),
see [detection engineering](../15-siem-and-soc/detection-engineering.md).

## Verification

`all-exceptions.filter.spec.ts`, `auth-response.dto.spec.ts`, and the e2e suites, which assert status
codes and error codes route by route.
