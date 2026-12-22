# Seeds sela-demo.atlassian.net with the Atlas scenario. The API token is read
# without echo and passed only to the child process; it is never written to disk.
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
$email = Read-Host 'Atlassian email (site admin)'
$secure = Read-Host 'API token (input hidden)' -AsSecureString
$defaultClient = ($email -replace '@', '+selaclient@')
$client = Read-Host "Client test identity email [$defaultClient]"
if (-not $client) { $client = $defaultClient }
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
  $env:JIRA_EMAIL = $email
  $env:JIRA_API_TOKEN = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
  $env:SELA_CLIENT_EMAIL = $client
  $env:JIRA_SITE = 'sela-demo.atlassian.net'
  node scripts/seed-demo-site.mjs 2>&1 | Tee-Object -FilePath scripts/seed-demo-site.log
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
  Remove-Item Env:JIRA_API_TOKEN -ErrorAction SilentlyContinue
}
