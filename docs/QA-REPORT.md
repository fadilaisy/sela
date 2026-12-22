# QA report

Updated December 22, 2026. "Not run" means nobody on the team has recorded a result, not that it failed.

## Summary

| Area | Status |
| --- | --- |
| Automated checks on `main` (`124ec8d`) | Pass in [CI](https://github.com/fadilaisy/sela/actions/runs/51084887106) |
| Release import as a provider (A1 to A11, live) | Reported as 11 of 11 passed by Fadil. Screenshots are not linked here yet |
| A non-provider is denied and gets no data (live) | Pass on the build before PR #13 and #15 |
| Permission revoked while the page is open (live) | Not run |
| Client accept → provider apply → Jira read-back (live) | Not run |
| Install from the distribution link on another site | Not run |

## Non-provider (user B), live

Site `sela-demo.atlassian.net`, project AT, development environment, December 22, 2026. Jira reported
`BROWSE_PROJECTS: true` and `ADMINISTER_PROJECTS: false` for the account.

| # | Check | Result |
| --- | --- | --- |
| B1 | User B opens Sela | Pass: "You can't open Sela in this project" |
| B2 | Access denied, no release list or issue table | Pass: all 5 captured server responses were `ACCESS_DENIED` with no data. The `not_provider` reason on **Import release** was not reachable |
| B3 | **Check access again** still denies | Not run: the button was not in that build |
| B4 | Sample data still opens | Not run: the option was not in that build |

PR #13 added **Check access again** and **Import a release** to the denied page. B2 to B4 need a rerun once
that build is deployed. Details are in the
[PR #11 comment](https://github.com/fadilaisy/sela/pull/11#issuecomment-7949967085).

## Permission revoked while the page is open, live

| # | Step | Expected | Result |
| --- | --- | --- | --- |
| C1 | User A makes user B a project administrator. User B loads the release list | The list appears | Not run |
| C2 | User A removes that role again, or removes Browse Projects | | Not run |
| C3 | User B selects **Import release** or **Check access again** | Access denied with a reason, and the old list is gone | Not run |

## Live negotiation

Needs two accounts: a project administrator as the provider and a portal customer as the client.

| # | Step | Expected | Result |
| --- | --- | --- | --- |
| D1 | The client opens their portal request | The Sela panel registers it | Not run |
| D2 | The provider prices an option and publishes | The client sees the offer without rates or hours | Not run |
| D3 | The client accepts | The status is waiting for the provider, not Verified | Not run |
| D4 | The provider confirms and applies | Fix versions change in Jira | Not run |
| D5 | Sela reads the issues back | Verified appears on both sides and matches Jira | Not run |
| D6 | A first-time user opens Sela | Forge shows **Allow access** (fixed in PR #15) | Not run |
