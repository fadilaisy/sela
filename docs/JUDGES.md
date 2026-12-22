# Sela: install and test guide for Codegeist judges

Sela lets a fixed-price provider and one client negotiate a scope change against a Jira release.
The provider works on a Jira project page; the client answers on the JSM customer portal.

## Fastest look (no setup): sample mode

Open **Apps → Sela** in any Jira Software project you administer. With no requests yet, the page offers
**Try it with sample data**: the Atlas scenario, clearly labelled as sample data. Sample mode never writes to Jira.

## Live flow (about 10 minutes)

Requirements: Jira Software and Jira Service Management on the site, project admin on one software
project, and **two accounts**: Sela refuses a deal where the client and the provider are the same person.

1. **Install** with the installation link from the submission and approve the scopes
   (`read:jira-work`, `write:jira-work`, `storage:app`).
2. **Provider project.** In a company-managed Scrum project (time tracking on), create:
   - an unreleased version with a release date about a week out (the "launch"), and a later
     unreleased version (e.g. "Next");
   - a few issues in the launch with remaining estimates (the Atlas reference uses Saved filters 14h,
     Usage insights 18h, Team avatars 10h, Bulk import 10h, Custom themes 6h, Email digests 10h,
     Payment audit 18h);
   - the requested work, e.g. "Advanced reports" 24h, with **no** fix version.
3. **Open Sela as the provider** (project sidebar → Sela). The first provider binds Sela to this project.
4. **Client request.** In a JSM project, add the second account as a customer and raise a portal
   request on its behalf with the same summary as the requested work ("Advanced reports"), or link the
   request to that issue. Sela matches a linked issue first, then the summary.
5. **As the client**, open the request on the customer portal. The Sela panel registers the request.
6. **As the provider**, reload Sela: run what-ifs, set a price, publish.
7. **As the client**: compare plans, then accept, counter or withdraw.
8. **As the provider**: confirm, then apply. Sela moves the agreed issues between the two versions in
   Jira as the provider and reads every edit back before showing Verified.

Both sides refresh on their own within about 8 seconds of a change by the other side.

Values Jira does not hold (skill split, daily burn, spare hours, $100/h rate) are Sela provider
settings seeded from the Atlas reference; the provider page lists any default it had to apply.
