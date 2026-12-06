# Instructions for coding agents

These rules apply to automated assistants working in this repository. Humans can read them as the
short version of the contribution rules.

## Before changing code

- Read the section of `docs/` that covers the path you change
  ([code to documentation map](docs/reference/code-to-documentation-map.md)) and update it in the
  same change.
- `frontend/AGENTS.md` and blocks written by `next dev` or `turbo` are tool-managed: leave them as the
  tools write them.

## Safety rules

- Never commit secrets, `.env` files, private keys, unit secrets (`.gateway/`), licensed datasets
  (`AI module/dashboard_ai_models/data/`) or personal and medical data.
- Never add real hosts or addresses to documentation; use the placeholders in
  [documentation conventions](docs/reference/documentation-conventions.md).
- Do not weaken a security control (guards, CSRF, signatures, nonces, validation, rate limits, log
  redaction) to make a test pass.
- Do not change model files, thresholds or `models/manifest.json` without updating
  `backend/src/modules/safety/domain/ai-model-manifest.ts` and recording a validation run.
- Replay detections must stay non-actionable.
- Do not push, merge or deploy unless a maintainer asks for it.

## Checks to run

```bash
cd backend && npm run lint && npm test && npm run test:e2e
cd frontend && pnpm lint && pnpm typecheck && pnpm build
cd driver_health_app && dart format --set-exit-if-changed . && flutter analyze && flutter test
node docs/tools/generate-reference.mjs --check
```

Regenerate the SIEM rules after changing security events: `npm run siem:artifacts` in `backend/`.
