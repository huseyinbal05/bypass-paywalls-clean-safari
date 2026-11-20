'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const catalog = vm.createContext({
  TextEncoder,
  TextDecoder,
  chrome: {runtime: {getManifest: () => ({})}},
});
vm.runInContext(fs.readFileSync(path.join(__dirname, '../Extension/sites.js'), 'utf8'), catalog);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../Extension/lib/safari-site-settings.js'), 'utf8'), catalog);

test('bundled defaults include site titles with accents', () => {
  const sites = catalog.defaultSiteSettings();
  assert.equal(sites['Ámbito'], 'ambito.com');
  assert.equal(sites['Ärzte Zeitung'], 'aerztezeitung.de');
  assert.ok(!Object.values(sites).includes('#options_optin_update_rules'));
  assert.equal(catalog.defaultSites['Check for online rule updates at startup'].domain, '#options_optin_update_rules');
  assert.ok(Array.isArray(catalog.defaultSites['New York Post'].exception));
  assert.ok(catalog.defaultSites_domains.includes('nypost.djservices.io'));
});

test('legacy title repair preserves the selected domains and custom entries', () => {
  const legacyTitle = new TextDecoder('windows-1252').decode(new TextEncoder().encode('Ámbito'));
  const original = {[legacyTitle]: 'ambito.com', 'Custom fixture': 'localhost'};

  const restored = catalog.restoreLegacySiteTitles(original);
  assert.deepEqual({...restored}, {'Ámbito': 'ambito.com', 'Custom fixture': 'localhost'});
  assert.equal(original[legacyTitle], 'ambito.com');
  assert.equal(catalog.restoreLegacySiteTitles(restored), restored);
});
