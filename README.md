# Sela

Atlassian Forge app (Codegeist) that lets a fixed-price provider and one named
client negotiate a change against a shared Jira release.

- Shared types, API contract, state machines and sample fixtures: see
  [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
- Run `npm install` then `npm run check` (typecheck and unit tests, Node 22.18+).
- Release import from Jira (SCRUM-91): deploy to the development environment,
  reproduce the live read and the permission denial, and the example payload:
  see [docs/RELEASE-IMPORT.md](docs/RELEASE-IMPORT.md).
- Judges: install and test guide in [docs/JUDGES.md](docs/JUDGES.md).
- What has and has not been tested: [docs/QA-REPORT.md](docs/QA-REPORT.md).

All sample data is fictional.
