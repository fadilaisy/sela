// Seeds the Sela demo site with the Atlas reference scenario (src/fixtures/atlas.ts).
// Idempotent: re-running reuses what already exists. Run through
// scripts/seed-demo-site.ps1, which asks for the API token without echoing it.
//
// Env (never commit values): JIRA_SITE, JIRA_EMAIL, JIRA_API_TOKEN, SELA_CLIENT_EMAIL
//
// Creates or reuses:
// - Jira Software project AT "Atlas" (company-managed Scrum, time tracking on)
// - Releases "Launch <date>" (today + 8 days, America/New_York) and "Next"
// - Seven Atlas features in the launch release with remaining estimates, plus
//   "Advanced reports" (the requested work) with no release
// - A JSM customer for the client test identity, added to the SR service desk
// - A portal request "Advanced reports" raised on behalf of that customer and
//   linked to the AT issue, so Sela can find the requested work
const site = process.env.JIRA_SITE ?? 'sela-demo.atlassian.net';
const email = process.env.JIRA_EMAIL;
const token = process.env.JIRA_API_TOKEN;
const clientEmail = process.env.SELA_CLIENT_EMAIL;
if (!email || !token || !clientEmail) {
  console.error('JIRA_EMAIL, JIRA_API_TOKEN and SELA_CLIENT_EMAIL are required.');
  process.exit(2);
}
if (site !== 'sela-demo.atlassian.net') {
  console.error(`Refusing to seed ${site}: this script only targets sela-demo.atlassian.net.`);
  process.exit(2);
}
const auth = 'Basic ' + Buffer.from(`${email}:${token}`).toString('base64');

async function jira(method, path, body, { ok = [200, 201, 204], allow = [] } = {}) {
  const res = await fetch(`https://${site}${path}`, {
    method,
    headers: { Authorization: auth, Accept: 'application/json', ...(path.startsWith('/rest/servicedeskapi/') ? { 'X-ExperimentalApi': 'opt-in' } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  if (!ok.includes(res.status) && !allow.includes(res.status)) {
    throw new Error(`${method} ${path} -> HTTP ${res.status}: ${text.slice(0, 400)}`);
  }
  const contentType = res.headers.get('content-type') ?? '';
  const data = text && contentType.includes('json') ? JSON.parse(text) : (text || null);
  return { status: res.status, data };
}

const ATLAS = [
  ['Saved filters', 14],
  ['Usage insights', 18],
  ['Team avatars', 10],
  ['Bulk import', 10],
  ['Custom themes', 6],
  ['Email digests', 10],
  ['Payment audit', 18],
];
const REQUESTED = ['Advanced reports', 24];

function todayNY(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

const log = (...a) => console.log('•', ...a);

const me = (await jira('GET', '/rest/api/3/myself')).data;
log(`Signed in as ${me.displayName}`);

// 1. Project
let project = (await jira('GET', '/rest/api/3/project/AT', null, { allow: [404] })).data;
if (!project?.id) {
  project = (
    await jira('POST', '/rest/api/3/project', {
      key: 'AT',
      name: 'Atlas',
      projectTypeKey: 'software',
      projectTemplateKey: 'com.pyxis.greenhopper.jira:gh-simplified-scrum-classic',
      leadAccountId: me.accountId,
      assigneeType: 'UNASSIGNED',
      description: 'Sela demo: fixed-price delivery for the Atlas client (fictional).',
    })
  ).data;
  log('Created project AT (Atlas)');
} else log('Project AT exists');

// 2. Releases
const launchDate = todayNY(8);
const launchName = `Launch ${new Date(`${launchDate}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}`;
const versions = (await jira('GET', '/rest/api/3/project/AT/versions')).data;
async function version(name, releaseDate) {
  const found = versions.find((v) => v.name === name || (releaseDate && v.name.startsWith('Launch') && !v.released));
  if (found) return found;
  const v = (await jira('POST', '/rest/api/3/version', { name, projectId: Number(project.id), ...(releaseDate ? { releaseDate } : {}) })).data;
  log(`Created release ${name}${releaseDate ? ` (${releaseDate})` : ''}`);
  return v;
}
const launch = await version(launchName, launchDate);
const next = await version('Next', null);

// 3. Issues
const meta = (await jira('GET', '/rest/api/3/issue/createmeta/AT/issuetypes')).data;
const issueType = meta.issueTypes ?? meta.values ?? [];
const story = issueType.find((t) => t.name === 'Story') ?? issueType.find((t) => !t.subtask);
async function issue(summary, hours, fixVersionId) {
  const q = await jira('POST', '/rest/api/3/search/jql', { jql: `project = AT AND summary ~ "\\"${summary}\\""`, fields: ['summary'], maxResults: 10 });
  const hit = q.data.issues.find((i) => i.fields.summary === summary);
  if (hit) return hit.key;
  const fields = {
    project: { key: 'AT' },
    summary,
    issuetype: { id: story.id },
    ...(fixVersionId ? { fixVersions: [{ id: fixVersionId }] } : {}),
    timetracking: { originalEstimate: `${hours}h`, remainingEstimate: `${hours}h` },
  };
  const r = await jira('POST', '/rest/api/3/issue', { fields }, { allow: [400] });
  if (r.status === 400) {
    // Time tracking not on the create screen: create, then set the estimate by edit.
    const { timetracking, ...rest } = fields;
    const created = (await jira('POST', '/rest/api/3/issue', { fields: rest })).data;
    await jira('PUT', `/rest/api/3/issue/${created.key}`, { fields: { timetracking } }, { allow: [400] }).then((e) => {
      if (e.status === 400) log(`WARNING: could not set an estimate on ${created.key}; enable Time tracking for AT`);
    });
    return created.key;
  }
  return r.data.key;
}
const keys = {};
for (const [summary, hours] of ATLAS) keys[summary] = await issue(summary, hours, launch.id);
keys[REQUESTED[0]] = await issue(REQUESTED[0], REQUESTED[1], null);
log('Atlas issues:', Object.entries(keys).map(([s, k]) => `${k} ${s}`).join(', '));

// 4. JSM: service desk SR, client customer, request
const desks = (await jira('GET', '/rest/servicedeskapi/servicedesk')).data.values;
const desk = desks.find((d) => d.projectKey === 'SR');
if (!desk) throw new Error('No JSM service desk with project key SR on this site.');
await jira('POST', '/rest/servicedeskapi/customer', { email: clientEmail, displayName: 'Maya (Sela demo client)' }, { allow: [400, 409] });
const custs = (await jira('GET', `/rest/servicedeskapi/servicedesk/${desk.id}/customer?query=${encodeURIComponent(clientEmail)}`, null, { allow: [403] })).data;
let clientId = custs?.values?.[0]?.accountId;
if (!clientId) {
  const found = (await jira('GET', `/rest/api/3/user/search?query=${encodeURIComponent(clientEmail)}`)).data;
  clientId = found?.[0]?.accountId;
}
if (!clientId) throw new Error(`Could not resolve the customer account for ${clientEmail}.`);
if (clientId === me.accountId) throw new Error('The client identity must be a different account from the provider.');
await jira('POST', `/rest/servicedeskapi/servicedesk/${desk.id}/customer`, { accountIds: [clientId] }, { allow: [400] });
log(`Client customer ready (${clientEmail})`);

const existing = await jira('POST', '/rest/api/3/search/jql', { jql: `project = SR AND summary ~ "\\"Advanced reports\\"" AND reporter = "${clientId}"`, fields: ['summary'], maxResults: 5 });
let requestKey = existing.data.issues[0]?.key;
if (!requestKey) {
  const types = (await jira('GET', `/rest/servicedeskapi/servicedesk/${desk.id}/requesttype`)).data.values;
  const type = types.find((t) => /change|scope|feature|new/i.test(t.name)) ?? types[0];
  const req = (
    await jira('POST', '/rest/servicedeskapi/request', {
      serviceDeskId: desk.id,
      requestTypeId: type.id,
      raiseOnBehalfOf: clientId,
      requestFieldValues: {
        summary: 'Advanced reports',
        description: 'Add advanced reports by the launch and keep our budget. Payment audit has to stay.',
      },
    })
  ).data;
  requestKey = req.issueKey;
  log(`Raised ${requestKey} on behalf of the client (request type "${type.name}")`);
} else log(`Request ${requestKey} exists`);
await jira('POST', '/rest/api/3/issueLink', { type: { name: 'Relates' }, inwardIssue: { key: requestKey }, outwardIssue: { key: keys[REQUESTED[0]] } }, { allow: [400, 404] });
log(`Linked ${requestKey} to ${keys[REQUESTED[0]]}`);

console.log('\nDone.');
console.log(`Provider: https://${site}/jira/software/c/projects/AT  (open "Sela" in the project sidebar)`);
console.log(`Client portal request: https://${site}/servicedesk/customer/portal/${desk.id}/${requestKey}`);
console.log(`Release: ${launch.name} (id ${launch.id}), later release Next (id ${next.id})`);
