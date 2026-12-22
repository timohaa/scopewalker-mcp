# Testing

Extends the Tests rules in `AGENTS.md`. See the Testing section of
[patterns.md](./patterns.md#testing) for harness and helper usage.

## Mocks

- Tool tests run the real `tokei` binary and real parsers on files they write. To check call arguments, wrap the real function in a spy (`vi.fn(actual.analyze)`).
- Mock an external tool only to inject a fault it cannot produce on demand (spawn error, timeout, oversized output). Prefer a real failure where one exists, such as `vi.stubEnv("PATH", "")` for a missing binary.
- Inline mocks of this repository's own modules are fine for wiring and fault injection. Do not use them to fake a tool's success payload.

## Fixtures

- Recorded inputs live in `src/__fixtures__/` and `tests/fixtures/`. Keep recordings that glob tests must not list (such as `tests/fixtures/tokei/sample-ts.json`, a real tokei response) outside `src/__fixtures__/`.
- Remove secrets and personal data from a recording before committing it.

## Timing

- Wait on an observable condition. Do not add sleeps or widen timeouts to hide a race.
