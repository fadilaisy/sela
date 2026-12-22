# Sela Forge credentials: secure deployment checklist

## Failure observed

[Deploy (manual) #1](https://github.com/fadilaisy/sela/actions/runs/51099382665) passed dependency install, tests and build, but failed at Forge lint with "Error: Not logged in." Both Forge environment inputs were empty. Forge deploy was skipped. This is missing authentication configuration, not an email encryption defect.

## One-time setup (repository owner or authorized administrator)

1. Sign in to the Atlassian account that owns or is a contributor to the **existing Sela Forge app**. Do not use the non-admin QA account.
2. Open [Atlassian API tokens](https://id.atlassian.com/manage-profile/security/api-tokens). Create a scoped token for **Forge**, with the minimum scopes required for Forge CLI deployment and a short appropriate expiry. Follow the [official Forge authentication instructions](https://developer.atlassian.com/platform/forge/getting-started/#log-in-with-an-atlassian-api-token).
3. Open [Sela GitHub Actions secrets](https://github.com/fadilaisy/sela/settings/secrets/actions). Add these two **repository secrets** (or corresponding development environment secrets under Settings > Environments > development):
   - `FORGE_EMAIL`: plain sign-in email of the app contributor (no `mailto:` prefix or whitespace).
   - `FORGE_API_TOKEN`: that same account's valid scoped Forge API token, copied exactly without whitespace.
4. Keep the token only in GitHub's encrypted secret store or approved credential storage. Never commit it, put it in a document, print it, or paste it into chat. Do not share it with QA accounts.
5. Open [Deploy (manual)](https://github.com/fadilaisy/sela/actions/workflows/deploy.yml). Run the `main` branch with `development` selected. Do not start production deployment before live QA is green.

## Validation and acceptance

| Stage | Expected result |
| --- | --- |
| Validate Forge credentials | Missing or malformed inputs stop the workflow immediately; no credential values in logs. |
| Forge lint | Authenticated CLI accepts credentials and lints the app. A presence check alone is not proof of a valid token. |
| Forge deploy | CLI reports successful deployment to development for the registered app. |
| User B | Fresh sign-in can grant required Forge consent; non-admin is still denied provider operations with a clear message. |
| User C | Authorized request reporter can open the portal panel, counter and accept; unrelated users cannot read it. |
| Provider readback | Provider confirms the agreed change, writes only authorized test Jira issues and verifies readback. |

If lint still says not logged in, check the token's expiry, scope, account email and contributor membership. If the run cannot deploy to the selected app, verify the app ID in the manifest and contributor access; **do not register a replacement app** to bypass the problem.

No backend authorization or app permissions are changed by the credential validation.
