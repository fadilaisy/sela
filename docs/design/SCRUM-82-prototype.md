# SCRUM-82 prototype: both sides of a Google sign-in request

Design hand-off for SCRUM-85 (client screens) and SCRUM-87 (provider screens).

- Live prototype (canvas, desktop and phone frames): https://claude.ai/artifact/FNvDHnNApkDQo1LFf2MWZr
  (owner-shared; ask Zahran for access if the link does not open).
- Sources of every screen: [`prototype/`](prototype/) (`*.dc.html`, canvas component format; open them
  through the canvas link above, they are not standalone pages).
- Layout guide (primary): [`MOBBIN-GUIDEBOOK.md`](MOBBIN-GUIDEBOOK.md), one Mobbin reference set per screen.
- Visual rules: [`prototype/PILOT.md`](prototype/PILOT.md) (current direction) and the colour values in
  [`prototype/SPEC.md`](prototype/SPEC.md). Where the two differ, PILOT.md wins: neutral chrome, ink
  primary button, stage colour only on the current step, selections and data marks.

## Screens

| Side | Screen | File | What it shows |
| --- | --- | --- | --- |
| Provider | P1 overview | `P1.dc.html`, `P1Empty.dc.html`, `PDenied.dc.html` | Request, milestone preview, empty and denied states |
| Provider | P2 what-if workspace | `Main.dc.html`, `P2Loading.dc.html` | Forecast day (separate from quote expiry), protected locks, cost compare, rewind, loading |
| Provider | P3 publish | `P3.dc.html`, `PCounter.dc.html` | Customer price, publish, incoming counter |
| Provider | P4 confirm | `P4.dc.html`, `P4Stale.dc.html`, `PResult.dc.html` | Confirm the accepted option, stale offer, apply result (applying, partial, verified) |
| Client | C1 detail | `C1.dc.html`, `C1Waiting.dc.html`, `C1Stale.dc.html`, `CDenied.dc.html` | Request detail, waiting, stale offer, denied |
| Client | C2 compare | `C2.dc.html`, `C2Counter.dc.html` | Compare alternatives with protected wishlist, counter |
| Client | C3 accept | `C3.dc.html` | Accept and consent |
| Client | C4 result | `C4.dc.html`, `CWithdraw.dc.html` | Pending until provider confirms, then verified; withdrawal |

Phone wrappers (`*Phone.dc.html`) show the same screens at phone width.

## Acceptance criteria coverage

| Criterion | Where |
| --- | --- |
| Client can identify what moves, price and delivery date | C2 option cards: moved features, customer price, delivery date |
| Milestone preview, request, protected wishlist, alternative choice, counter, withdrawal | P1, C1, C2 (locks), C2, C2Counter / PCounter, CWithdraw |
| Empty, loading, denied, stale, pending, verified states | P1Empty, P2Loading, PDenied / CDenied, C1Stale / P4Stale, C4 (pending), PResult / C4 (verified) |
| Shared with both developers | Canvas link above + sources in this folder |

## Client-visible fields

The client screens show only what `ClientRequestView` (`src/shared/api.ts`) carries, produced by
`toClientView()`: project name, client name, desired outcome and date, client locks, request state and
status, last agreed release (name, target date, price, milestones) and the published offer (options with
moved deliverables, customer price, delivery date, expiry). No rates, hours, internal cost, notes or Jira
issue keys. Portal owner (kool bash) to confirm this list before SCRUM-85 merges.
