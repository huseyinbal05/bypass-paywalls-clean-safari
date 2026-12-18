const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const extRoot = path.resolve(__dirname, '../Extension');

function collectHtmlFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory())
      results.push(...collectHtmlFiles(full));
    else if (entry.isFile() && entry.name.endsWith('.html'))
      results.push(full);
  }
  return results;
}

function extractScriptSources(htmlPath) {
  const html = fs.readFileSync(htmlPath, 'utf8');
  const sources = [];
  for (const match of html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi))
    sources.push(match[1]);
  return sources;
}

test('all local script tags in background.html and options HTML files resolve on disk', () => {
  const htmlFiles = [
    path.join(extRoot, 'background.html'),
    ...collectHtmlFiles(path.join(extRoot, 'options'))
  ];
  for (const htmlFile of htmlFiles) {
    assert.ok(fs.existsSync(htmlFile), `Missing HTML file: ${htmlFile}`);
    for (const src of extractScriptSources(htmlFile)) {
      if (/^https?:\/\//i.test(src))
        continue;
      const resolved = path.resolve(path.dirname(htmlFile), src);
      assert.ok(
        resolved.startsWith(extRoot + path.sep),
        `Script path escapes Extension/: ${src} in ${path.relative(extRoot, htmlFile)}`
      );
      assert.ok(
        fs.existsSync(resolved) && fs.statSync(resolved).isFile(),
        `Missing script target ${src} referenced from ${path.relative(extRoot, htmlFile)}`
      );
    }
  }
});

test('background.html loads Safari helpers before background.js', () => {
  const scripts = extractScriptSources(path.join(extRoot, 'background.html'));
  const bgIndex = scripts.indexOf('background.js');
  assert.notEqual(bgIndex, -1, 'background.html must load background.js');
  for (const helper of [
    'sites.js',
    'lib/safari-rule-translator.js',
    'lib/safari-site-settings.js',
    'lib/safari-background-helpers.js'
  ]) {
    const idx = scripts.indexOf(helper);
    assert.notEqual(idx, -1, `background.html must load ${helper}`);
    assert.ok(idx < bgIndex, `${helper} must load before background.js`);
  }
});

test('background.html initializes siteSettingsReady and installs session rules', async () => {
  const scripts = extractScriptSources(path.join(extRoot, 'background.html'));
  const manifest = JSON.parse(fs.readFileSync(path.join(extRoot, 'manifest.json'), 'utf8'));
  const installedRules = [];
  const registeredScripts = [];
  const browserMock = {
    runtime: {
      getManifest: () => manifest,
      onInstalled: {addListener: () => {}},
      onMessage: {addListener: () => {}},
      getURL: target => target
    },
    storage: {
      local: {
        get: defaults => Promise.resolve({...defaults}),
        set: () => Promise.resolve()
      },
      session: {
        get: () => Promise.resolve({}),
        set: () => Promise.resolve()
      },
      onChanged: {addListener: () => {}}
    },
    tabs: {
      onUpdated: {addListener: () => {}},
      onRemoved: {addListener: () => {}},
      onActivated: {addListener: () => {}},
      query: () => Promise.resolve([])
    },
    declarativeNetRequest: {
      getSessionRules: () => Promise.resolve([]),
      updateSessionRules: ({addRules = []}) => {
        installedRules.push(...addRules);
        return Promise.resolve();
      },
      isRegexSupported: () => Promise.resolve({isSupported: true})
    },
    scripting: {
      getRegisteredContentScripts: () => Promise.resolve([]),
      registerContentScripts: specs => {
        registeredScripts.push(...specs);
        return Promise.resolve();
      },
      unregisterContentScripts: () => Promise.resolve()
    },
    permissions: {contains: () => Promise.resolve(false)},
    cookies: {
      getAll: () => Promise.resolve([]),
      remove: () => Promise.resolve()
    }
  };

  const context = {
    browser: browserMock,
    chrome: browserMock,
    navigator: {userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15'},
    console: {log: () => {}, info: () => {}, warn: () => {}, error: () => {}},
    setTimeout,
    clearTimeout,
    URL,
    TextEncoder,
    TextDecoder,
    AbortSignal,
    crypto: globalThis.crypto,
    fetch: () => Promise.reject(new Error('network disabled in test'))
  };
  context.globalThis = context;
  vm.createContext(context);

  for (const src of scripts) {
    const filePath = path.resolve(extRoot, src);
    vm.runInContext(fs.readFileSync(filePath, 'utf8'), context, {filename: src});
  }

  await vm.runInContext('siteSettingsReady', context);
  assert.ok(context.enabledSites.length > 0, 'expected bundled sites to be enabled on startup');
  assert.ok(installedRules.length > 0, 'expected declarativeNetRequest session rules to be installed on startup');
  assert.equal(registeredScripts.length, 1, 'expected early site script to be registered');
  assert.equal(Object.hasOwn(registeredScripts[0], 'excludeMatches'), false, 'must omit empty excludeMatches for WebKit');
});
