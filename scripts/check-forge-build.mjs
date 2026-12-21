import assert from 'node:assert/strict';
import { readFile, readdir, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { handler } from '../src/forge-entry.js';

const out = new URL('../src/forge-build/', import.meta.url);
const files = (await readdir(out, { recursive: true })).filter((file) => file.endsWith('.js'));
assert.ok(files.length > 0, 'No Forge JavaScript output');
for (const file of files) {
  const js = await readFile(new URL(file, out), 'utf8');
  assert.doesNotMatch(js, /(?:from\s*|import\s*\()[\x22\x27]\.\.?\/[^\x22\x27]+\.ts[\x22\x27]/, 'Forge output refers to a TypeScript source');
}
assert.equal(typeof handler, 'function', 'The manifest entry must expose a callable Forge resolver');
const call = (functionKey, payload) => handler({
  call: { functionKey, payload },
  context: { moduleKey: 'sela-provider-page', extension: { type: 'jira:projectPage', project: { key: 'CHECK' } } },
}, { principal: { accountId: 'build-smoke' } });
const list = await call('provider.listReleases', { mode: 'sample' });
assert.equal(list.state, 'listed');
const forecast = await call('provider.forecastRelease', {
  versionId: list.releases[0].id, mode: 'sample', requestedHours: 4, spareHours: 4, extraHours: 0, hourlyRate: 100,
});
assert.equal(forecast.state, 'forecast');
assert.equal(forecast.mode, 'sample');
assert.ok(forecast.options.length > 0);
for (const part of ['provider', 'client']) {
  const page = fileURLToPath(new URL('../static/' + part + '/build/index.html', import.meta.url));
  assert.ok((await stat(page)).size > 0, part + ' Custom UI missing');
}
console.log('Forge entry loads from emitted JavaScript; both Custom UI resources exist.');
