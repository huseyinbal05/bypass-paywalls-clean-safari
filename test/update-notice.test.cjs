const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../Extension/options/version.js'), 'utf8');

async function renderNotice(installed, upstream, safariUpdate, optInUpdate = true, isPopup = true) {
  const version = {};
  const notice = {children: [], replaceChildren() { this.children = []; }, append(child) { this.children.push(child); }};
  const sentMessages = [];
  const browser = {
    runtime: {
      getManifest: () => ({version: installed}),
      sendMessage: async msg => {
        sentMessages.push(msg);
        return {ok: true, safariUpdateVersion: safariUpdate, newerVersion: upstream};
      }
    },
    storage: {
      local: {
        get: async () => ({optInUpdate, safariUpstreamVersion: upstream, safariUpdateVersion: safariUpdate})
      }
    }
  };
  const document = {
    currentScript: isPopup ? {id: 'popup'} : {},
    getElementById: id => id === 'version' ? version : notice,
    createElement: () => ({})
  };
  vm.runInNewContext(source, {browser, document});
  await new Promise(resolve => setImmediate(resolve));
  return {children: notice.children, sentMessages};
}

test('prefers ready Safari repo update over upstream-only notice', async () => {
  const {children} = await renderNotice('4.5.0.0', '4.5.2.0', '4.5.1.0');
  assert.equal(children.length, 1);
  assert.match(children[0].textContent, /Update available \(v4\.5\.1\.0\)/);
  assert.equal(children[0].href, 'bpc-safari://update');
});

test('distinguishes an upstream release from a Safari update', async () => {
  const {children} = await renderNotice('4.5.0.0', '4.5.1.0');
  assert.equal(children.length, 1);
  assert.match(children[0].textContent, /Upstream v4\.5\.1\.0 released; Safari update may follow/);
  assert.equal(children[0].href, 'bpc-safari://update');
});

test('hides stale or invalid cached notices', async () => {
  for (const candidate of ['4.4.9.8', '4.5.0', 'not-a-version', '']) {
    assert.equal((await renderNotice('4.5.0.0', candidate)).children.length, 0);
    assert.equal((await renderNotice('4.5.0.0', '', candidate)).children.length, 0);
  }
});

test('hides cached notices when optInUpdate is disabled and checks due updates on options page', async () => {
  const {children: hidden} = await renderNotice('4.5.0.0', '4.5.2.0', '4.5.1.0', false, true);
  assert.equal(hidden.length, 0);

  const {children: optionsNotice, sentMessages} = await renderNotice('4.5.0.0', '4.5.2.0', '4.5.1.0', true, false);
  assert.deepEqual(sentMessages.map(msg => ({...msg})), [{request: 'check_upstream_version_when_due'}]);
  assert.equal(optionsNotice.length, 1);
  assert.match(optionsNotice[0].textContent, /Update available \(v4\.5\.1\.0\)/);
});
