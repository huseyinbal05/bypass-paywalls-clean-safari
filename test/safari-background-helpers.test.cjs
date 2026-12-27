'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const extRoot = path.resolve(__dirname, '../Extension');
const manifest = JSON.parse(fs.readFileSync(path.join(extRoot, 'manifest.json'), 'utf8'));
const backgroundScripts = [
  'sites.js',
  'lib/safari-rule-translator.js',
  'lib/safari-site-settings.js',
  'lib/safari-dom-sanitizer.js',
  'lib/safari-background-helpers.js',
  'background.js'
]
  .map(rel => ({rel, code: fs.readFileSync(path.join(extRoot, rel), 'utf8')}));

async function createBackgroundHarness(options = {}) {
  const localStore = {...(options.initialLocal ?? {})};
  const sessionStore = {...(options.initialSession ?? {})};
  let sessionRules = [...(options.initialSessionRules ?? [])];
  let registeredScripts = [...(options.initialRegisteredScripts ?? [])];
  let messageListener = null;
  const reloadedTabs = [];
  const sentTabMessages = [];
  const executedScripts = [];
  const parsedHtmlInputs = [];

  const updateSessionRulesImpl = options.updateSessionRules ?? (async ({addRules = [], removeRuleIds = []}) => {
    const removeSet = new Set(removeRuleIds);
    sessionRules = sessionRules.filter(rule => !removeSet.has(rule.id)).concat(addRules);
  });

  const registerContentScriptsImpl = options.registerContentScripts ?? (async specs => {
    registeredScripts.push(...specs);
  });

  const cookieGetCalls = [];
  const browserMock = {
    runtime: {
      getManifest: () => manifest,
      onInstalled: {addListener: () => {}},
      onMessage: {
        addListener: fn => {
          messageListener = fn;
        }
      },
      getURL: target => 'safari-web-extension://test-ext/' + String(target).replace(/^\//, '')
    },
    storage: {
      local: {
        get: async keys => {
          if (typeof keys === 'string')
            return {[keys]: localStore[keys]};
          if (Array.isArray(keys))
            return Object.fromEntries(keys.map(k => [k, localStore[k]]));
          const result = {};
          for (const [k, fallback] of Object.entries(keys || {}))
            result[k] = Object.hasOwn(localStore, k) ? localStore[k] : fallback;
          return result;
        },
        set: async values => {
          Object.assign(localStore, values);
        }
      },
      session: {
        get: async keys => {
          const list = Array.isArray(keys) ? keys : [keys];
          return Object.fromEntries(list.filter(k => Object.hasOwn(sessionStore, k)).map(k => [k, sessionStore[k]]));
        },
        set: async values => {
          Object.assign(sessionStore, values);
        }
      },
      onChanged: {addListener: () => {}}
    },
    tabs: {
      onUpdated: {addListener: () => {}},
      onRemoved: {addListener: () => {}},
      onActivated: {addListener: () => {}},
      query: async () => [],
      reload: async (tabId, reloadProps) => {
        reloadedTabs.push({tabId, reloadProps});
      },
      sendMessage: async (tabId, payload, sendOptions) => {
        sentTabMessages.push({tabId, payload, sendOptions});
      }
    },
    declarativeNetRequest: {
      getSessionRules: async () => [...sessionRules],
      updateSessionRules: updateSessionRulesImpl,
      isRegexSupported: async () => ({isSupported: true})
    },
    scripting: {
      getRegisteredContentScripts: async () => [...registeredScripts],
      registerContentScripts: registerContentScriptsImpl,
      unregisterContentScripts: async ({ids}) => {
        const idSet = new Set(ids);
        registeredScripts = registeredScripts.filter(script => !idSet.has(script.id));
      },
      updateContentScripts: async updates => {
        for (const update of updates) {
          const idx = registeredScripts.findIndex(script => script.id === update.id);
          if (idx !== -1)
            registeredScripts[idx] = {...registeredScripts[idx], ...update};
        }
      },
      executeScript: async spec => {
        executedScripts.push(spec);
      }
    },
    permissions: {contains: async () => false},
    cookies: {
      getAllCookieStores: async () => options.cookieStores ?? [],
      getAll: async query => {
        cookieGetCalls.push(query);
        return options.cookies ?? [];
      },
      remove: async () => {}
    },
    action: {
      setIcon: async () => {},
      setBadgeBackgroundColor: async () => {},
      setBadgeText: async () => {}
    }
  };

  class MockDOMParser {
    parseFromString(html) {
      parsedHtmlInputs.push(html);
      return {
        body: {childNodes: [], innerHTML: html},
        querySelector: selector => options.domQuerySelector
          ? options.domQuerySelector(selector, html)
          : {outerHTML: '<article>parsed</article>'}
      };
    }
  }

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
    DOMParser: options.DOMParser ?? MockDOMParser,
    crypto: globalThis.crypto,
    fetch: options.fetch ?? (() => Promise.reject(new Error('network disabled in test')))
  };
  context.globalThis = context;
  vm.createContext(context);

  for (const {rel, code} of backgroundScripts)
    vm.runInContext(code, context, {filename: rel});

  await vm.runInContext('siteSettingsReady', context);
  await vm.runInContext('ruleUpdates', context);

  async function sendMessage(message, sender) {
    assert.ok(messageListener, 'background.js must register a runtime.onMessage listener');
    return new Promise((resolve, reject) => {
      let settled = false;
      let timer = null;
      const finish = (fn, value) => {
        if (settled)
          return;
        settled = true;
        if (timer !== null)
          clearTimeout(timer);
        fn(value);
      };
      const ret = messageListener(message, sender, response => finish(resolve, response));
      if (ret !== true) {
        setImmediate(() => finish(resolve, undefined));
      } else {
        timer = setTimeout(() => finish(reject, new Error(`Timed out waiting for response to ${message.request}`)), 2000);
      }
    });
  }

  return {
    context,
    browserMock,
    localStore,
    sessionStore,
    getSessionRules: () => sessionRules,
    getRegisteredScripts: () => registeredScripts,
    reloadedTabs,
    sentTabMessages,
    executedScripts,
    parsedHtmlInputs,
    cookieGetCalls,
    sendMessage
  };
}

test('applySafariRules strips Safari-rejected request headers, persists them, and drops empty rules', async () => {
  const attempts = [];
  const harness = await createBackgroundHarness();
  const requestApi = {
    updateSessionRules: async ({addRules, removeRuleIds}) => {
      attempts.push({addRules, removeRuleIds});
      for (const rule of addRules) {
        if (rule.action.requestHeaders?.some(h => h.header.toLowerCase() === 'x-forwarded-for'))
          throw new Error('The header `X-Forwarded-For` is not recognized.');
      }
    }
  };

  const rules = [
    {
      id: 1,
      priority: 1,
      action: {
        type: 'modifyHeaders',
        requestHeaders: [
          {header: 'User-Agent', operation: 'set', value: 'bot'},
          {header: 'X-Forwarded-For', operation: 'set', value: '1.2.3.4'}
        ]
      },
      condition: {urlFilter: '||example.test'}
    },
    {
      id: 2,
      priority: 1,
      action: {
        type: 'modifyHeaders',
        requestHeaders: [
          {header: 'X-Forwarded-For', operation: 'set', value: '1.2.3.4'}
        ]
      },
      condition: {urlFilter: '||only-xff.test'}
    }
  ];

  harness.context._testRules = rules;
  harness.context._testRequestApi = requestApi;
  await vm.runInContext('applySafariRules(_testRequestApi, _testRules, [])', harness.context);

  assert.equal(attempts.length, 2);
  assert.equal(attempts[1].addRules.length, 1);
  assert.deepEqual(
    Array.from(attempts[1].addRules[0].action.requestHeaders, h => h.header),
    ['User-Agent']
  );
  assert.deepEqual(Array.from(harness.sessionStore.safariUnsupportedRequestHeaders), ['x-forwarded-for']);

  await assert.rejects(
    () => vm.runInContext(
      'applySafariRules({updateSessionRules: async () => { throw new Error("unexpected failure"); }}, _testRules, [])',
      harness.context
    ),
    /unexpected failure/
  );
});

test('syncEarlySiteScript manages excludeMatches and falls back when registration fails', async () => {
  const harness = await createBackgroundHarness({
    initialLocal: {sites_excluded: ['sub.lepoint.fr']}
  });
  let scripts = harness.getRegisteredScripts();
  assert.equal(scripts.length, 1);
  assert.equal(scripts[0].world, 'MAIN');
  assert.deepEqual(Array.from(scripts[0].excludeMatches), ['*://*.sub.lepoint.fr/*']);

  // Disable all sites and re-sync: should unregister the early script.
  const disabledRes = await harness.sendMessage(
    {request: 'save_site_selection', sites: {}},
    {url: harness.browserMock.runtime.getURL('options/options.html')}
  );
  assert.equal(disabledRes.ok, true);
  assert.equal(harness.getRegisteredScripts().length, 0);
  assert.ok(vm.runInContext('defaultSites["New York Post"].cs_param', harness.context));

  // When registerContentScripts rejects, fallback injects contentScript_once_var.js at tab load.
  const fallbackHarness = await createBackgroundHarness({
    registerContentScripts: async () => {
      throw new Error('registerContentScripts unsupported');
    }
  });
  assert.equal(fallbackHarness.getRegisteredScripts().length, 0);
  fallbackHarness.context._testTab = {id: 42, url: 'https://www.lepoint.fr/article.html'};
  vm.runInContext('runEarlySiteScriptFallback(_testTab)', fallbackHarness.context);
  assert.equal(fallbackHarness.executedScripts.length, 1);
  assert.equal(fallbackHarness.executedScripts[0].target.tabId, 42);
  assert.deepEqual(Array.from(fallbackHarness.executedScripts[0].files), ['contentScript_once_var.js']);
  assert.equal(fallbackHarness.executedScripts[0].world, 'MAIN');

  // If re-registration fails after unregistering, earlyScriptMatches must reset to [] so fallback still runs.
  let throwOnRegister = false;
  const partialFailureHarness = await createBackgroundHarness({
    initialLocal: {sites_excluded: ['sub.lepoint.fr']},
    registerContentScripts: async specs => {
      if (throwOnRegister)
        throw new Error('re-register failed');
      partialFailureHarness.getRegisteredScripts().push(...specs);
    }
  });
  throwOnRegister = true;
  await partialFailureHarness.sendMessage(
    {request: 'save_excluded_site_settings', entries: []},
    {url: partialFailureHarness.browserMock.runtime.getURL('options/options_excluded.html')}
  );
  assert.equal(partialFailureHarness.getRegisteredScripts().length, 0);
  assert.deepEqual(Array.from(vm.runInContext('earlyScriptMatches', partialFailureHarness.context)), []);
  partialFailureHarness.context._testTab = {id: 55, url: 'https://www.lepoint.fr/article.html'};
  vm.runInContext('runEarlySiteScriptFallback(_testTab)', partialFailureHarness.context);
  assert.equal(partialFailureHarness.executedScripts.length, 1);
  assert.equal(partialFailureHarness.executedScripts[0].target.tabId, 55);
});

test('message handlers enforce extension-page sender validation', async () => {
  const harness = await createBackgroundHarness();
  for (const [request, payload] of [
    ['save_site_selection', {sites: {}}],
    ['save_custom_site_settings', {sites: {}}],
    ['save_excluded_site_settings', {entries: ['example.test']}]
  ]) {
    const res = await harness.sendMessage({request, ...payload}, {url: 'https://evil.example/'});
    assert.equal(res, undefined, `${request} must ignore non-extension senders`);
    const wrongPage = await harness.sendMessage(
      {request, ...payload},
      {url: harness.browserMock.runtime.getURL('options/popup.html')}
    );
    assert.equal(wrongPage, undefined, `${request} must reject wrong extension pages`);
  }
});

test('save_custom_site_settings validates entries and rolls back if Safari rejects rules', async () => {
  let failNextUpdate = false;
  const harness = await createBackgroundHarness({
    updateSessionRules: async ({addRules = [], removeRuleIds = []}) => {
      if (failNextUpdate)
        throw new Error('Rule quota exceeded');
      return {addRules, removeRuleIds};
    }
  });
  const customSender = {url: harness.browserMock.runtime.getURL('options/options_custom.html')};

  const invalid = await harness.sendMessage(
    {request: 'save_custom_site_settings', sites: {BadSite: {domain: 'https://bad.example/path'}}},
    customSender
  );
  assert.equal(invalid.ok, false);
  assert.match(invalid.detail, /domain name/i);

  const valid = await harness.sendMessage(
    {request: 'save_custom_site_settings', sites: {GoodSite: {domain: 'good.example.test', allow_cookies: 1}}},
    customSender
  );
  assert.equal(valid.ok, true);
  assert.equal(vm.runInContext('customSites["GoodSite"].domain', harness.context), 'good.example.test');

  failNextUpdate = true;
  const rollbackRes = await harness.sendMessage(
    {request: 'save_custom_site_settings', sites: {BrokenSite: {domain: 'broken.example.test'}}},
    customSender
  );
  assert.equal(rollbackRes.ok, false);
  assert.equal(rollbackRes.ruleApplyFailed, true);
  assert.equal(vm.runInContext('Boolean(customSites["GoodSite"])', harness.context), true);
  assert.equal(vm.runInContext('Boolean(customSites["BrokenSite"])', harness.context), false);
});

test('save_excluded_site_settings normalizes valid domains and rejects invalid ones', async () => {
  const harness = await createBackgroundHarness();
  const excludedSender = {url: harness.browserMock.runtime.getURL('options/options_excluded.html')};

  const valid = await harness.sendMessage(
    {request: 'save_excluded_site_settings', entries: ['www.Example.test', 'other.test']},
    excludedSender
  );
  assert.equal(valid.ok, true);
  assert.deepEqual(Array.from(harness.localStore.sites_excluded), ['example.test', 'other.test']);

  const invalid = await harness.sendMessage(
    {request: 'save_excluded_site_settings', entries: ['https://bad.example/path']},
    excludedSender
  );
  assert.equal(invalid.ok, false);
  assert.match(invalid.detail, /domain name/i);
});

test('custom_domain activates a discovered flex domain and persists session state', async () => {
  const harness = await createBackgroundHarness();
  await harness.sendMessage(
    {
      request: 'custom_domain',
      data: {domain: 'blog.example.test', group: '###_medium'}
    },
    {tab: {id: 77}}
  );
  await vm.runInContext('ruleUpdates', harness.context);

  assert.equal(vm.runInContext('enabledSites.includes("blog.example.test")', harness.context), true);
  assert.ok(harness.sessionStore.safariFlexSites?.custom_flex?.['###_medium']?.includes('blog.example.test'));
  assert.equal(harness.reloadedTabs.length, 1);
  assert.equal(harness.reloadedTabs[0].tabId, 77);
});

test('getExtFetch and getExtSrc reject non-HTTP(S) URLs and sanitize fetched HTML', async () => {
  const fetchedUrls = [];
  const harness = await createBackgroundHarness({
    initialLocal: {
      ext_update_check: Date.now(),
      safariVersionAttemptAt: Date.now(),
      safariRulesAttemptAt: Date.now()
    },
    fetch: async url => {
      if (!String(url).startsWith('safari-web-extension://'))
        fetchedUrls.push(url);
      if (url === 'https://api.example.test/data.json')
        return {ok: true, text: async () => JSON.stringify({article: {body: 'hello'}})};
      if (url === 'https://article.example.test/post')
        return {
          ok: true,
          text: async () => '<div id="main" onclick="alert(1)"><script>evil()</script><p>Safe text</p></div>'
        };
      return {ok: false};
    },
    domQuerySelector: (selector, html) => ({
      outerHTML: `${selector}:${html}`
    })
  });

  // Non-HTTP(S) schemes must not reach fetch.
  await harness.sendMessage(
    {request: 'getExtFetch', data: {url: 'file:///etc/passwd'}},
    {tab: {id: 10}, frameId: 0}
  );
  await harness.sendMessage(
    {request: 'getExtSrc', data: {url: 'javascript:alert(1)'}},
    {tab: {id: 10}, frameId: 0}
  );
  assert.deepEqual(fetchedUrls, []);

  // Valid getExtFetch extracts nested JSON key.
  await harness.sendMessage(
    {request: 'getExtFetch', data: {url: 'https://api.example.test/data.json', json_key: 'article.body'}},
    {tab: {id: 11}, frameId: 2}
  );
  const fetchMsg = harness.sentTabMessages.find(m => m.payload.msg === 'showExtFetch' && m.tabId === 11);
  assert.equal(fetchMsg.payload.data.html, 'hello');
  assert.equal(fetchMsg.sendOptions?.frameId, 2);

  // Valid getExtSrc parses HTML and passes the selected markup through safariSanitizeHtml.
  await harness.sendMessage(
    {request: 'getExtSrc', data: {url: 'https://article.example.test/post', selector_source: '#main'}},
    {tab: {id: 12}, frameId: 0}
  );
  assert.equal(harness.parsedHtmlInputs.length, 2);
  const srcMsg = harness.sentTabMessages.find(m => m.payload.msg === 'showExtSrc' && m.tabId === 12);
  assert.ok(srcMsg.payload.data.html.includes('Safe text'));
});

test('set_rules guards nofix splice, tracks redefined custom group titles, and removes excluded duplicates', async () => {
  const harness = await createBackgroundHarness({
    initialLocal: {
      sites_excluded: ['nypost.com'],
      sites_custom: {
        'Custom DPG': {
          domain: '###_nl_dpg_media',
          group: 'demorgen.be,parool.nl',
          block_regex: '(invalid|unclosed'
        }
      }
    },
    declarativeNetRequest: undefined
  });

  // nypost.com must be completely absent from enabledSites when excluded.
  assert.equal(vm.runInContext('enabledSites.includes("nypost.com")', harness.context), false);

  // Guarded nofix splice must not drop the last enabled site when the nofix domain is excluded.
  const beforeLen = vm.runInContext('enabledSites.length', harness.context);
  const lastSite = vm.runInContext('enabledSites[enabledSites.length - 1]', harness.context);
  await vm.runInContext(`set_rules({"Test": "nypost.com"}, {"Test": {domain: "nypost.com", group: ["nypost.com"], nofix: 1}}, {}, false)`, harness.context);
  assert.equal(vm.runInContext('enabledSites.length', harness.context), beforeLen);
  assert.equal(vm.runInContext('enabledSites[enabledSites.length - 1]', harness.context), lastSite);
  // Check redefining a default group assigns customSiteTitle on generated rules.
  const customHarness = await createBackgroundHarness();
  const customRes = await customHarness.sendMessage(
    {
      request: 'save_custom_site_settings',
      sites: {
        'DPG Media': {
          domain: '###_nl_dpg_media',
          group: 'demorgen.be,parool.nl',
          block_regex: '\\\\.example\\\\.test/paywall\\\\.js'
        }
      }
    },
    {url: customHarness.browserMock.runtime.getURL('options/options_custom.html')}
  );
  assert.equal(customRes.ok, true);
  const trackedTitle = vm.runInContext('ruleSources.get(sesRules.find(r => r.condition.initiatorDomains?.includes("demorgen.be")))?.customSiteTitle', customHarness.context);
  assert.equal(trackedTitle, 'DPG Media');
});

test('custom_domain persists nofix flex domains across background wake-ups', async () => {
  const harness = await createBackgroundHarness();
  await harness.sendMessage(
    {request: 'custom_domain', data: {domain: 'ghost.example.test', group: '###_ghost', nofix: 1}},
    {tab: {id: 88}}
  );
  await vm.runInContext('ruleUpdates', harness.context);
  assert.equal(vm.runInContext('nofix_sites.includes("ghost.example.test")', harness.context), true);
  assert.ok(harness.sessionStore.safariFlexSites?.custom_flex?.['###_ghost']?.includes('ghost.example.test'));

  // Simulate Safari background wake-up with persisted session rules and flex state.
  const woken = await createBackgroundHarness({
    initialSession: harness.sessionStore,
    initialSessionRules: harness.getSessionRules()
  });
  assert.equal(vm.runInContext('nofix_sites.includes("ghost.example.test")', woken.context), true);
});

test('remove_cookies_fn avoids Chrome storeId 0 and clear_cookies_domain validates tab domain', async () => {
  const harness = await createBackgroundHarness({cookieStores: []});
  await harness.sendMessage(
    {request: 'clear_cookies_domain', data: {domain: 'other.example.test'}},
    {tab: {id: 5, url: 'https://www.mysite.test/article'}}
  );
  assert.equal(harness.cookieGetCalls.length, 0);

  await harness.sendMessage(
    {request: 'clear_cookies_domain', data: {domain: 'mysite.test'}},
    {tab: {id: 5, url: 'https://www.mysite.test/article'}}
  );
  assert.equal(harness.cookieGetCalls.length, 1);
  assert.equal(harness.cookieGetCalls[0].domain, 'mysite.test');
  assert.equal(Object.hasOwn(harness.cookieGetCalls[0], 'storeId'), false);
});

test('fetchArticleSource blocks archive.* redirects to non-archive hosts', async () => {
  const fetched = [];
  const harness = await createBackgroundHarness({
    initialLocal: {
      ext_update_check: Date.now(),
      safariVersionAttemptAt: Date.now(),
      safariRulesAttemptAt: Date.now()
    },
    fetch: async url => {
      if (!String(url).startsWith('safari-web-extension://'))
        fetched.push(url);
      return {
        ok: true,
        text: async () => '<div class="TEXT-BLOCK"><a href="https://evil.example.test/steal">go</a></div>'
      };
    }
  });
  await harness.sendMessage(
    {request: 'getExtSrc', data: {url: 'https://archive.is/https://news.example/story', selector_source: '#main'}},
    {tab: {id: 91}, frameId: 0}
  );
  assert.deepEqual(fetched, ['https://archive.is/https://news.example/story']);
});

test('safariSanitizeHtml strips dangerous tags, event attributes, and unsafe URLs via DOM traversal', () => {
  class MiniElement {
    constructor(tagName, attrs = {}, children = [], text = '') {
      this.nodeType = 1;
      this.tagName = tagName.toUpperCase();
      this._attrs = new Map(Object.entries(attrs));
      this.childNodes = children;
      this.parentNode = null;
      this._text = text;
      for (const child of this.childNodes)
        child.parentNode = this;
    }
    get attributes() {
      return [...this._attrs.entries()].map(([name, value]) => ({name, value}));
    }
    getAttribute(name) {
      return this._attrs.get(name) ?? null;
    }
    setAttribute(name, value) {
      this._attrs.set(name, String(value));
    }
    removeAttribute(name) {
      this._attrs.delete(name);
    }
    remove() {
      if (!this.parentNode)
        return;
      const idx = this.parentNode.childNodes.indexOf(this);
      if (idx !== -1)
        this.parentNode.childNodes.splice(idx, 1);
      this.parentNode = null;
    }
    get innerHTML() {
      return this.childNodes.map(c => c.outerHTML).join('') + this._text;
    }
    get outerHTML() {
      const attrs = [...this._attrs.entries()].map(([k, v]) => ` ${k}="${v}"`).join('');
      return `<${this.tagName.toLowerCase()}${attrs}>${this.innerHTML}</${this.tagName.toLowerCase()}>`;
    }
  }

  class TreeDOMParser {
    parseFromString() {
      const body = new MiniElement('body', {}, [
        new MiniElement('script', {}, [], 'evil()'),
        new MiniElement('SCRIPT', {}, [], 'EVIL()'),
        new MiniElement('svg', {onload: 'alert(1)'}),
        new MiniElement('img', {src: 'https://cdn.example/pic.jpg', onerror: 'alert(2)'}),
        new MiniElement('a', {href: 'javascript:alert(3)'}, [], 'bad'),
        new MiniElement('a', {href: 'https://example.test/ok'}, [], 'good'),
        new MiniElement('iframe', {src: 'https://player.example.test/embed', srcdoc: '<script>x</script>'}),
        new MiniElement('iframe', {src: 'javascript:alert(4)'})
      ]);
      return {body};
    }
  }

  const ctx = {URL, DOMParser: TreeDOMParser};
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(extRoot, 'lib/safari-dom-sanitizer.js'), 'utf8'), ctx);

  const defaultOut = vm.runInContext('safariSanitizeHtml("<dirty/>")', ctx);
  assert.equal(defaultOut.toLowerCase().includes('<script'), false);
  assert.equal(defaultOut.includes('svg'), false);
  assert.equal(defaultOut.includes('onerror'), false);
  assert.equal(defaultOut.includes('javascript:'), false);
  assert.equal(defaultOut.includes('<iframe'), false);
  assert.ok(defaultOut.includes('https://cdn.example/pic.jpg'));
  assert.ok(defaultOut.includes('https://example.test/ok'));

  const withIframeOut = vm.runInContext('safariSanitizeHtml("<dirty/>", {ADD_TAGS: ["iframe"]})', ctx);
  assert.ok(withIframeOut.includes('https://player.example.test/embed'));
  assert.equal(withIframeOut.includes('srcdoc'), false);
  assert.equal(withIframeOut.includes('javascript:alert(4)'), false);
});

test('runOnTab does not inject DOMPurify into MAIN world for MAIN-world sites', async () => {
  const executed = [];
  const harness = await createBackgroundHarness({
    initialLocal: {
      ext_update_check: Date.now(),
      safariVersionAttemptAt: Date.now(),
      safariRulesAttemptAt: Date.now()
    }
  });
  harness.browserMock.scripting.executeScript = async spec => {
    executed.push(spec);
  };
  harness.context._tabMain = {id: 201, url: 'https://www.ouest-france.fr/article'};
  vm.runInContext('dompurify_sites.push("ouest-france.fr"); runOnTab(_tabMain);', harness.context);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(executed.length, 1);
  assert.equal(executed[0].world, 'MAIN');
  assert.equal(executed[0].files[0], 'lib/empty.js');

  harness.context._tabIsolated = {id: 202, url: 'https://www.nytimes.com/article'};
  vm.runInContext('dompurify_sites.push("nytimes.com"); runOnTab(_tabIsolated);', harness.context);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(executed.length, 2);
  assert.equal(executed[1].world, 'ISOLATED');
  assert.equal(executed[1].files[0], 'lib/safari-dom-sanitizer.js');
});
