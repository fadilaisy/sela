# Codegeist 2026 submission (Devpost text)

Deadline: **December 22, 2026, 12:00 PM PT** (December 23, 03:00 WIB).
Copy each section into the matching Devpost field. Items in `[brackets]` must be filled in first.

| Field | Value |
| --- | --- |
| Project name | Sela |
| Tagline | Agree on a release change, with its real cost, before anyone edits Jira. |
| Category | Apps for Software Teams |
| Bonus prizes | None |
| App ID | `ari:cloud:ecosystem::app/5d89b4f4-3ab4-4d33-ac4c-29e55fea6a14` |
| Installation link | [from Developer Console → Distribution, after the production deploy] |
| Video | [public YouTube link, under 5 minutes] |
| Code | https://github.com/fadilaisy/sela |

## Description

### The problem

A client on a fixed-price contract asks for one more feature in a release that is already full. The
provider has to work out what could move, what the change costs and how long that answer stays true. The
client gets a yes or a no in a comment thread, and nobody can later say which version was agreed.

### What Sela does

Sela puts that negotiation on the Jira release itself. The provider works on a Jira project page. The
client answers from their request in the Jira Service Management portal.

- **Forecast by day.** Sela reads the release and searches for features that could move to make room. It
  shows up to three alternatives and what each costs if the team decides today or on a later day. In our
  Atlas sample the swap is free on December 18 and costs $200 one day later.
- **Locks on both sides.** The client protects the features they cannot lose, and the provider locks work
  that cannot move. Either one runs the search again.
- **An offer the client can read.** The provider sets the price and an expiry date, then publishes. The
  client sees what moves, the price and the delivery date. Internal rates, hours and costs are not sent.
- **Counteroffers.** The client can accept, withdraw, or ask for a new offer and say what must stay. Each
  answer from the provider is a new revision, and the old one can no longer be accepted.
- **Two confirmations before any edit.** The client accepts one exact option, then the provider confirms
  that same option. Only then can Sela change Jira.
- **Verified means read back.** Sela moves the agreed issues between releases, reads each one again from
  Jira and shows Verified only when every issue matches. If someone changed an issue after the agreement,
  Sela leaves it alone and reports it.

### Who it is for

Software agencies and in-house teams that deliver fixed-scope releases to a named client and already use
Jira for the work and Jira Service Management for requests.

## How it meets the technology requirement

Sela is a Forge app for Jira and Jira Service Management.

- `jira:projectPage` (Custom UI) for the provider, and `jiraServiceManagement:portalRequestDetail`
  (Custom UI) for the client.
- One Forge resolver runs every operation. The account, project and request come from the Forge context,
  not from the page.
- Provider calls to Jira run as the signed-in user. A provider needs both Browse Projects and Administer
  Projects. A client must be the reporter of the portal request.
- Requests, offers, consents and the audit trail are stored in Forge storage.
- Scopes: `read:jira-work`, `write:jira-work` (used only to change fix versions) and `storage:app`. The
  manifest declares no external egress or remotes.

## How we built it

TypeScript throughout, with React for both Custom UIs. The solver that finds the swaps is plain
TypeScript with no Forge or Jira imports, so its rules are unit tested on their own. The live backend
takes the Forge APIs as inputs, so permission checks, stale offers and the Jira read-back are covered by
tests as well.

## Testing instructions

Full guide: https://github.com/fadilaisy/sela/blob/main/docs/JUDGES.md

**Quick look, no setup.** Install Sela, open a Jira Software project you administer and choose Sela in
the project navigation. Select **Try it with sample data**. Sample mode never writes to Jira.

**Live flow, about 10 minutes.** You need Jira Software, Jira Service Management and two accounts,
because Sela refuses a deal where the client and the provider are the same person. Follow steps 1 to 8 in
the guide.

## Before you press Submit

- [ ] Latest `main` is deployed to production and the install link works on a site outside the team.
- [ ] Client accept → provider apply → Verified was seen once on a live site. If not, remove or reword the
      claims about live edits above.
- [ ] The video is public on YouTube and shows the same version as the install link.
- [ ] Every teammate is added to the Devpost project.
