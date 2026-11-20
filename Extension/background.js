'use strict';
var ext_api = browser;
var manifestData = ext_api.runtime.getManifest();
var ext_version = manifestData.version;
var ext_manifest_version = manifestData.manifest_version;

var dompurify_sites = [];
var optin_setcookie = false;
var blocked_referer = false;
var domain;

// defaultSites are loaded from sites.js at installation extension

var restrictions = {
  'anandabazar.com': /^((?!\/epaper\.anandabazar\.com\/).)*$/,
  'autohebdo.fr': /\/www\.autohebdo\.fr\//,
  'bloomberg.com': /^((?!(\.bloomberg\.com\/news\/terminal\/|(blinks|mercury)\.bloomberg\.com)).)*$/,
  'dailymail.com': /^((?!\/newspaper\.dailymail\.com\/).)*$/,
  'dn.no': /^((?!\.dn\.no\/dn\/epaper\/).)*$/,
  'economictimes.com': /\.economictimes\.com($|\/($|(__assets|prime)(\/.+)?|.+\.cms))/,
  'espn.com': /^((?!\.espn\.com\/watch).)*$/,
  'esquire.com': /^((?!\/classic\.esquire\.com\/).)*$/,
  'expresso.pt': /^((?!\/tribuna\.expresso\.pt\/).)*$/,
  'faz.net': /^((?!\/zeitung\.faz\.net\/).)*$/,
  'foreignaffairs.com': /^((?!\/reader\.foreignaffairs\.com\/).)*$/,
  'ft.com': /^((?!\/cn\.ft\.com\/).)*$/,
  'hindustantimes.com': /^((?!\/epaper\.hindustantimes\.com\/).)*$/,
  'iai.tv': /^((?!\/iai\.tv\/video\/).)*$/,
  'ilmanifesto.it': /^((?!\/ilmanifesto\.it\/edizioni\/).)*$/,
  'ilsole24ore.com': /^((?!\/ntplus.+\.ilsole24ore\.com\/).)*$/,
  'la-croix.com': /^((?!\/kiosque\.la-croix\.com\/).)*$/,
  'lasegunda.com': /^((?!\/digital\.lasegunda\.com\/).)*$/,
  'leparisien.fr': /^((?!\/l\.leparisien\.fr\/).)*$/,
  'livemint.com': /^((?!\/epaper\.livemint\.com\/).)*$/,
  'lopinion.fr': /^((?!\.lopinion\.fr\/lejournal).)*$/,
  'mid-day.com': /^((?!\/epaper\.mid-day\.com\/).)*$/,
  'newyorker.com': /^((?!\/archives\.newyorker\.com\/).)*$/,
  'nytimes.com': /^((?!(\/(help|myaccount|timesmachine)\.nytimes\.com\/)|\.nytimes\.com\/games\/).)*$/,
  'quora.com': /^((?!\.quora\.com\/search\?q=).)*$/,
  'science.org': /^((?!\.science\.org\/doi\/).)*$/,
  'scmp.com': /^((?!\.scmp\.com\/plus).)*$/,
  'sky.it': /\/(sport|tg24)\.sky\.it\//,
  'standardmedia.co.ke': /^((?!epaper\.standardmedia\.co\.ke).)*$/,
  'study.com': /\/study\.com\/.+\/lesson\//,
  'sueddeutsche.de': /^((?!zeitung\.sueddeutsche\.de).)*$/,
  'tagesspiegel.de': /^((?!\/(background|checkpoint)\.tagesspiegel\.de\/).)*$/,
  'techinasia.com': /\.techinasia\.com\/.+/,
  'thehindu.com': /^((?!epaper\.thehindu\.com).)*$/,
  'thehindubusinessline.com': /^((?!epaper\.thehindubusinessline\.com).)*$/,
  'uol.com.br': /^((?!(conta|email)\.uol\.com\.br).)*$/,
}

for (let domain of grouped_sites['###_fr_be_groupe_rossel'])
  restrictions[domain] = new RegExp('^((?!journal\\.' + domain.replace(/\./g, '\\.') + '\\/).)*$');

for (let domain of grouped_sites['###_il_haaretz_group'])
  restrictions[domain] = /\/(ty-article(-\w+)?\/|hblocked)/;

// Don't remove cookies before/after page load
var allow_cookies = [];
var remove_cookies = [];
// select specific cookie(s) to hold/drop from remove_cookies domains
var remove_cookies_select_hold, remove_cookies_select_drop;

// Set User-Agent/headers
var use_google_bot, use_bing_bot, use_facebook_bot, use_useragent_custom, use_useragent_custom_obj, use_headers_custom, use_headers_custom_obj, use_headers_filter, use_headers_filter_obj;
// Set Referer
var use_facebook_referer, use_google_referer, use_twitter_referer, use_referer_custom, use_referer_custom_obj;
// Set random IP-address
var random_ip = {};
var use_random_ip = [];
// concat all sites with change of headers (useragent, referer or random ip)
var change_headers;

// block paywall-scripts
var blockedRegexes = {};
var blockedRegexesDomains = [];
var blockedRegexesGeneral = {};
var blockedJsInline = {};
var blockedJsInlineDomains = [];

// unhide text on amp-page
var amp_unhide;
// redirect to amp-page
var amp_redirect;
// load contentScript in all frames
var cs_all_frames;
// block contentScript
var cs_block;
// clear localStorage in contentScript
var cs_clear_lclstrg;
// code for contentScript
var cs_code;
// parameters for contentScript (default)
var cs_param;
// load text from json (script[type="application/ld+json"])
var ld_json;
// load text from json (script#__NEXT_DATA__)
var ld_json_next;
// load text from json (script source)
var ld_json_source;
// load text from json (link[rel="alternate"][type="application/json"][href])
var ld_json_url;
// load text from archive.is
var ld_archive_is;
// load audio from audio[src]
var ld_audio;
// add external link to article
var add_ext_link;

// custom: block javascript
var block_js_custom = [];
var block_js_custom_ext = [];

// manifest v3
var gpw_domains;
var rule_excluded_base_domains;

function initSetRules() {
  allow_cookies = [];
  remove_cookies = [];
  remove_cookies_select_drop = {};
  remove_cookies_select_hold = {};
  use_google_bot = [];
  use_bing_bot = [];
  use_facebook_bot = [];
  use_useragent_custom = [];
  use_useragent_custom_obj = {};
  use_headers_custom = [];
  use_headers_custom_obj = {};
  use_headers_filter = [];
  use_headers_filter_obj = {};
  use_facebook_referer = [];
  use_google_referer = [];
  use_twitter_referer = [];
  use_referer_custom = [];
  use_referer_custom_obj = {};
  random_ip = {};
  change_headers = [];
  amp_unhide = [];
  amp_redirect = {};
  cs_all_frames = [];
  cs_block = {};
  cs_clear_lclstrg = [];
  cs_code = {};
  cs_param = {};
  dompurify_sites = [];
  ld_json = {};
  ld_json_next = {};
  ld_json_source = {};
  ld_json_url = {};
  ld_archive_is = {};
  ld_audio = {};
  add_ext_link = {};
  block_js_custom = [];
  block_js_custom_ext = [];
  blockedRegexes = {};
  blockedRegexesDomains = [];
  blockedRegexesGeneral = {};
  blockedJsInline = {};
  blockedJsInlineDomains = [];
  init_custom_flex_domains();
  nofix_sites = [...bundledNofixSites];
}

const userAgentDesktopG = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
const userAgentMobileG = "Chrome/150.0.0.0 Mobile Safari/537.36 (compatible ; Googlebot/2.1 ; +http://www.google.com/bot.html)";

const userAgentDesktopB = "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)";
const userAgentMobileB = "Chrome/150.0.0.0 Mobile Safari/537.36 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)";

const userAgentDesktopF = 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)';

var enabledSites = [];
var disabledSites = [];
var optionSites = {};
var customSites = {};
var customSites_grouped_domains = [];
var customSites_domains = [];
var updatedSites = {};
var updatedSites_domains_new = [];
let seenUpdatedSiteDomains = new Set();
var excludedSites = [];

const upstreamOrigin = 'https://gitflic.ru/*';
const upstreamFeed = 'https://gitflic.ru/project/magnolia1234/bpc_updates/blob/raw?file=';
const updateInterval = 3 * 60 * 60 * 1000;
let ruleUpdates = Promise.resolve();
let ruleFeedRevision = 0;
const ruleSources = new WeakMap();
let settingProblems = {custom: [], excluded: []};
const inactiveCustomSites = new Map();
let versionCheck;
let upstreamVersionAvailable = '';
const bundledGroups = {...grouped_sites};
const bundledNofixSites = [...nofix_sites];

async function sessionConfigKey(sites, rules, custom, excluded) {
  const payload = JSON.stringify([ext_version, sites, rules, custom, excluded]);
  if (globalThis.crypto?.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload));
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  }
  return payload;
}

async function readSessionState() {
  if (!ext_api.storage?.session)
    return {};
  try {
    return await ext_api.storage.session.get([
      'safariSessionConfigKey', 'safariUnsupportedRequestHeaders', 'safariFlexSites'
    ]);
  } catch {
    return {};
  }
}

async function writeSessionState(values) {
  if (!ext_api.storage?.session)
    return;
  try {
    await ext_api.storage.session.set(values);
  } catch {}
}

function saveFlexSessionState() {
  return writeSessionState({
    safariFlexSites: {
      custom_flex,
      custom_flex_domains,
      custom_flex_not_domains,
      nofix_groups
    }
  });
}

function flexGroupRule(group, custom_domain) {
  let rules = Object.values(updatedSites).find(x => x.domain === group) ||
    Object.values(defaultSites).find(x => x.domain === group);
  if (rules) {
    if (rules.hasOwnProperty('exception')) {
      const exception_rule = rules.exception.filter(x =>
        custom_domain === x.domain || (typeof x.domain !== 'string' && x.domain.includes(custom_domain)));
      if (exception_rule.length)
        rules = exception_rule[0];
    }
  } else {
    rules = Object.values(customSites).find(x => x.domain === group);
  }
  return rules;
}

function restoreFlexSessionState(saved) {
  if (!saved || typeof saved !== 'object')
    return;
  if (Array.isArray(saved.nofix_groups)) {
    for (const group of saved.nofix_groups) {
      if (typeof group === 'string' && group && !nofix_groups.includes(group))
        nofix_groups.push(group);
    }
  }
  if (Array.isArray(saved.custom_flex_not_domains)) {
    for (const host of saved.custom_flex_not_domains) {
      if (typeof host === 'string' && host && !custom_flex_not_domains.includes(host))
        custom_flex_not_domains.push(host);
    }
  }
  if (saved.custom_flex && typeof saved.custom_flex === 'object') {
    for (const [group, domains] of Object.entries(saved.custom_flex)) {
      if (!Array.isArray(domains))
        continue;
      const list = [];
      for (const host of domains) {
        if (typeof host !== 'string' || !host || list.includes(host))
          continue;
        list.push(host);
        if (!custom_flex_domains.includes(host))
          custom_flex_domains.push(host);
        if (nofix_groups.includes(group)) {
          if (!nofix_sites.includes(host))
            nofix_sites.push(host);
        } else if (enabledSites.includes(group) && !matchDomain(excludedSites, host)) {
          if (!enabledSites.includes(host))
            enabledSites.push(host);
          const rule = flexGroupRule(group, host);
          if (rule) {
            addRules(host, rule, false, true);
            if (blockedRegexes[host] && !blockedRegexesDomains.includes(host))
              blockedRegexesDomains.push(host);
            if (blockedJsInline[host] && !blockedJsInlineDomains.includes(host))
              blockedJsInlineDomains.push(host);
            if ((rule.useragent || rule.useragent_custom || rule.headers_custom || rule.referer || rule.referer_custom || rule.random_ip) &&
                !change_headers.includes(host))
              change_headers.push(host);
            if (rule.random_ip && !use_random_ip.includes(host))
              use_random_ip.push(host);
          }
        } else if (disabledSites.includes(group)) {
          if (!disabledSites.includes(host))
            disabledSites.push(host);
        }
      }
      if (list.length)
        custom_flex[group] = list;
    }
  }
}

function isExtensionPage(sender, path) {
  return sender.url?.split(/[?#]/)[0] === ext_api.runtime.getURL(path);
}

async function hasOriginAccess(url) {
  try {
    const origin = new URL(url).origin + '/*';
    return await ext_api.permissions.contains({origins: [origin]});
  } catch {
    return false;
  }
}

function compareVersions(first, second) {
  const a = first.split('.').map(Number);
  const b = second.split('.').map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const difference = (a[i] ?? 0) - (b[i] ?? 0);
    if (difference)
      return Math.sign(difference);
  }
  return 0;
}

function isVersion(value) {
  return typeof value === 'string' && /^\d+(?:\.\d+){0,3}$/.test(value);
}

async function readUpdateJson(url) {
  const response = await fetch(url, {
    credentials: 'omit',
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok)
    throw new Error('HTTP ' + response.status);
  return response.json();
}

async function canAccessUpstream() {
  return ext_api.permissions.contains({origins: [upstreamOrigin]});
}

function queueSiteRuleUpdate(operation) {
  ruleUpdates = ruleUpdates.then(() => siteSettingsReady).then(operation).catch(error => {
    console.warn('Could not update site settings:', error);
    return {ok: false};
  });
  return ruleUpdates;
}

async function check_sites_updated(online = false) {
  const revision = ++ruleFeedRevision;
  try {
    if (online && !await canAccessUpstream())
      return {ok: false, needsPermission: true};
    const url = online ? upstreamFeed + 'sites_updated.json' : ext_api.runtime.getURL('sites_updated.json');
    const data = await readUpdateJson(url);
    if (!data || typeof data !== 'object' || Array.isArray(data))
      throw new Error('Expected a site-rule object');
    const sites = filterObject(data, site => site && typeof site.domain === 'string' &&
      (!site.upd_version || (isVersion(site.upd_version) && compareVersions(site.upd_version, ext_version) > 0)) &&
      (!site.upd_version_min || (isVersion(site.upd_version_min) && compareVersions(site.upd_version_min, ext_version) <= 0)));
    const rules = expandUpdatedRules(sites);
    return queueSiteRuleUpdate(() => revision === ruleFeedRevision
      ? replaceUpdatedSites(rules, {ext_update_check: Date.now()}) : {ok: false, superseded: true});
  } catch (error) {
    console.warn('Could not load site updates:', error);
    return {ok: false};
  }
}

function expandUpdatedRules(sites) {
  const expanded = Object.fromEntries(Object.entries(sites).map(([title, rule]) => {
    const parent = rule.group_rule && Object.hasOwn(sites, rule.group_rule) ? sites[rule.group_rule] : {};
    const result = {...rule, ...parent, domain: rule.domain, group_rule_domains: rule.group_rule_domains};
    if ((result.group && !Array.isArray(result.group)) ||
        (result.exception && !Array.isArray(result.exception)) ||
        (result.group_rule_domains && !Array.isArray(result.group_rule_domains)) ||
        result.group?.some(domain => typeof domain !== 'string' || !domain) ||
        result.exception?.some(exception => !exception || !exception.domain))
      throw new Error('Invalid site rule group');
    return [title, result];
  }));

  for (const rule of Object.values(expanded)) {
    const {group_rule_domains: domains, ...override} = rule;
    for (const domain of domains || []) {
      const title = Object.keys(defaultSites).find(key => defaultSites[key].domain === domain);
      if (title && !Object.hasOwn(expanded, title))
        expanded[title] = {...defaultSites[title], ...override, domain};
    }
  }
  return expanded;
}

function useUpdatedSites(sites) {
  updatedSites = sites;
  updatedSites_domains_new = Object.values(sites).flatMap(rule =>
    [rule.domain, ...(rule.group || [])].filter(domain => domain && !defaultSites_domains.includes(domain)));
  grouped_sites = {...bundledGroups};
  for (const rule of Object.values(sites)) {
    if (rule.group)
      grouped_sites[rule.domain] = rule.group;
  }
}

function updatedSiteChoices(rules) {
  return Object.entries(rules).filter(([title, rule]) =>
    title !== '###_remove_sites' && rule.domain && !/^(###$|#options_)/.test(rule.domain) &&
    !rule.nofix && !defaultSites_domains.includes(rule.domain));
}

async function replaceUpdatedSites(rules, extraChanges = {}) {
  const seen = new Set(seenUpdatedSiteDomains);
  const autoEnable = Object.values(optionSites).includes('#options_enable_new_sites');
  const additions = [];
  for (const [title, {domain}] of updatedSiteChoices(rules)) {
    if (autoEnable && !seen.has(domain) && !customSites_domains.includes(domain) && !Object.hasOwn(optionSites, title))
      additions.push([title, domain]);
    seen.add(domain);
  }

  const sites = additions.length ? {...optionSites, ...Object.fromEntries(additions)} : optionSites;
  const changes = {...extraChanges, sites_updated: rules, safariSeenUpdatedSiteDomains: [...seen]};
  if (additions.length)
    changes.sites = sites;

  const result = await applySiteConfiguration(sites, rules, changes);
  if (result.ok)
    seenUpdatedSiteDomains = seen;
  return result;
}

function useCustomSites(sites) {
  customSites = sites;
  customSites_grouped_domains = Object.values(sites).map(site => site.domain);
  customSites_domains = customSites_grouped_domains.concat(Object.values(sites)
    .flatMap(site => site.group ? site.group.split(',') : []));
}

async function applySiteConfiguration(sites, rules, changes, activeCustomSites = changes.sites_custom) {
  const previous = {rules: updatedSites, custom: customSites, excluded: excludedSites};
  let applied = false;
  let committed = false;
  try {
    if (rules !== updatedSites)
      useUpdatedSites(rules);
    if (activeCustomSites)
      useCustomSites(activeCustomSites);
    if (changes.sites_excluded)
      excludedSites = changes.sites_excluded;
    updateSiteSelection(sites);
    const result = await set_rules(sites, rules, customSites);
    if (!result.ok)
      return result;
    applied = true;

    await ext_api.storage.local.set(changes);
    optionSites = sites;
    if (changes.safariSettingProblems)
      settingProblems = changes.safariSettingProblems;
    committed = true;
    const hasInactiveCustom = changes.safariSettingProblems
      ? changes.safariSettingProblems.custom.length > 0
      : inactiveCustomSites.size > 0;
    await writeSessionState({
      safariSessionConfigKey: hasInactiveCustom
        ? ''
        : await sessionConfigKey(sites, rules, customSites, excludedSites),
      safariFlexSites: null
    });
    await syncEarlySiteScript();
    return {ok: true};
  } finally {
    if (!committed) {
      if (updatedSites !== previous.rules)
        useUpdatedSites(previous.rules);
      if (customSites !== previous.custom)
        useCustomSites(previous.custom);
      excludedSites = previous.excluded;
      updateSiteSelection(optionSites);
      await set_rules(optionSites, updatedSites, customSites, applied);
    }
  }
}

function saveCustomSiteSettings(entries) {
  return queueSiteRuleUpdate(async () => {
    const {sites_custom: saved} = await ext_api.storage.local.get({sites_custom: {}});
    const retained = new Map([...inactiveCustomSites].filter(([title]) =>
      entries && Object.hasOwn(entries, title) &&
      sameSiteSetting(entries[title], saved?.[title])));
    let custom;
    try {
      const active = retained.size ? Object.fromEntries(Object.entries(entries).filter(([title]) => !retained.has(title))) : entries;
      custom = parseCustomSites(active);
    } catch (error) {
      return {ok: false, detail: error.message};
    }
    const sites = {...optionSites};
    for (const [title, rule] of Object.entries(custom)) {
      if (Object.hasOwn(defaultSites, title) || defaultSites_domains.includes(rule.domain))
        continue;
      if (!Object.hasOwn(customSites, title) || Object.hasOwn(sites, title))
        sites[title] = rule.domain;
    }
    for (const [title, rule] of Object.entries(customSites)) {
      if (!Object.hasOwn(custom, title) && !Object.hasOwn(defaultSites, title) &&
          !defaultSites_domains.includes(rule.domain))
        delete sites[title];
    }
    for (const title of inactiveCustomSites.keys()) {
      if (!Object.hasOwn(entries, title) && !Object.hasOwn(defaultSites, title))
        delete sites[title];
    }
    const stored = {...Object.fromEntries([...retained.keys()].map(title => [title, saved[title]])), ...custom};
    const result = await applySiteConfiguration(sites, updatedSites, {
      sites, sites_custom: stored, safariSettingProblems: {...settingProblems, custom: [...retained.values()]}
    }, custom);
    if (result.ok) {
      for (const title of inactiveCustomSites.keys()) {
        if (!retained.has(title))
          inactiveCustomSites.delete(title);
      }
    }
    return result;
  });
}

function saveExcludedSiteSettings(entries) {
  return queueSiteRuleUpdate(() => {
    let exclusions;
    try {
      exclusions = parseExcludedSites(entries);
    } catch (error) {
      return {ok: false, detail: error.message};
    }
    return applySiteConfiguration(optionSites, updatedSites, {sites_excluded: exclusions, safariSettingProblems: {...settingProblems, excluded: []}});
  });
}

function clear_sites_updated() {
  ++ruleFeedRevision;
  return queueSiteRuleUpdate(() => replaceUpdatedSites({}, {ext_update_check: Date.now()}));
}

function checkUpstreamVersion() {
  if (versionCheck)
    return versionCheck;
  versionCheck = (async () => {
    if (!await canAccessUpstream())
      return {ok: false, needsPermission: true};
    const metadata = await readUpdateJson(upstreamFeed + 'manifest.json');
    if (!isVersion(metadata?.version))
      throw new Error('Invalid upstream version');
    const newerVersion = compareVersions(metadata.version, ext_version) > 0 ? metadata.version : '';
    upstreamVersionAvailable = newerVersion;
    const updates = {safariUpstreamVersion: newerVersion};
    if (isVersion(metadata.sites_custom_upd_version))
      updates.sites_custom_upd_version = metadata.sites_custom_upd_version;
    await ext_api.storage.local.set(updates);
    return {ok: true, newerVersion};
  })().catch(error => {
    console.warn('Could not check the upstream version:', error);
    return {ok: false};
  }).finally(() => { versionCheck = undefined; });
  return versionCheck;
}

async function checkUpstreamVersionWhenDue() {
  const settings = await ext_api.storage.local.get({optInUpdate: true, safariVersionAttemptAt: 0});
  if (!settings.optInUpdate || Date.now() - settings.safariVersionAttemptAt < updateInterval ||
      !await canAccessUpstream())
    return;
  await ext_api.storage.local.set({safariVersionAttemptAt: Date.now()});
  return checkUpstreamVersion();
}

async function checkForStartupUpdates(items) {
  if (!items.ext_update_check && !ruleFeedRevision)
    await check_sites_updated();
  const checkRules = Object.values(optionSites).includes('#options_optin_update_rules') &&
    Date.now() - items.safariRulesAttemptAt >= updateInterval;
  const checkVersion = items.optInUpdate && Date.now() - items.safariVersionAttemptAt >= updateInterval;
  if ((!checkRules && !checkVersion) || !await canAccessUpstream())
    return;
  const now = Date.now();
  if (checkRules) {
    await ext_api.storage.local.set({safariRulesAttemptAt: now});
    await check_sites_updated(true);
  }
  if (checkVersion) {
    await ext_api.storage.local.set({safariVersionAttemptAt: now});
    await checkUpstreamVersion();
  }
}

var add_session_rule;
var init_session_rules;
var push_session_rule;
var sessionRulesUpdate = Promise.resolve();
// Safari rejects the entire batch on an unknown header. Remember only the names WebKit rejects.
const unsupportedRequestHeaders = new Set();

async function applySafariRules(requestApi, rules, removeRuleIds) {
  while (true) {
    const addRules = filterSafariRequestHeaderRules(rules, unsupportedRequestHeaders);
    if (!addRules.length && !removeRuleIds.length)
      return;
    try {
      await requestApi.updateSessionRules({addRules, removeRuleIds});
      return;
    } catch (error) {
      const header = /The header `([^`]+)` is not recognized\./i.exec(error?.message ?? '')?.[1]?.toLowerCase();
      if (!header || unsupportedRequestHeaders.has(header) ||
          !addRules.some(rule => rule.action.requestHeaders?.some(entry => entry.header.toLowerCase() === header)))
        throw error;
      unsupportedRequestHeaders.add(header);
      writeSessionState({safariUnsupportedRequestHeaders: [...unsupportedRequestHeaders]});
      console.info('Safari rejected the request header ' + header + '.');
    }
  }
}

function updateSessionRules(rules, replaceAll = false) {
  sessionRulesUpdate = sessionRulesUpdate.then(async () => {
    const requestApi = ext_api.declarativeNetRequest;
    const existingRules = await requestApi.getSessionRules();
    const sourceIds = new Set(rules.map(rule => rule.id));
    const retainedRules = [];
    const removeRuleIds = [];
    for (const rule of existingRules) {
      if (replaceAll || sourceIds.has(safariSourceRuleId(rule.id)))
        removeRuleIds.push(rule.id);
      else
        retainedRules.push(rule);
    }
    const {addRules, skippedRules} = await prepareSafariSessionRules(rules, requestApi, retainedRules);
    const skippedCustomRule = skippedRules.find(({rule}) => ruleSources.get(rule)?.customSiteTitle !== undefined);
    if (skippedCustomRule) {
      const {rule, reason} = skippedCustomRule;
      const {domain, customSiteTitle} = ruleSources.get(rule);
      const explanation = reason === 'ruleLimit' ? 'Safari reached its network rule limit.' :
        'Safari could not apply this URL filter: ' + rule.condition.regexFilter;
      return {
        ok: false, ruleApplyFailed: true, rejectedDomain: domain, rejectedCustomSite: customSiteTitle,
        detail: customSiteTitle + ' (' + domain + ') — ' + explanation
      };
    }
    await applySafariRules(requestApi, addRules, removeRuleIds);
    return {ok: true};
  }).catch(error => {
    console.warn('Could not apply Safari network rules:', error);
    const failedId = /rule with id (\d+)/i.exec(error?.message ?? '')?.[1];
    const failedRule = failedId && rules.find(rule => rule.id === safariSourceRuleId(Number(failedId)));
    const source = ruleSources.get(failedRule);
    return {
      ok: false, ruleApplyFailed: true, rejectedDomain: source?.domain, rejectedCustomSite: source?.customSiteTitle
    };
  });
  return sessionRulesUpdate;
}

if (ext_manifest_version === 3) {

init_session_rules = function (counters = true, rules = true) {
  if (counters) {
    rule_id = 0;
  }
  if (rules) {
    sesRules = [];
  }
}

push_session_rule = function (rule, domain) {
  const excluded = excludedSites.filter(host => matchDomain(domain, host));
  if (excluded.length) {
    if (rule.condition.initiatorDomains)
      rule.condition.excludedInitiatorDomains = excluded;
    if (rule.action.type === 'modifyHeaders')
      rule.condition.excludedRequestDomains = excluded;
  }
  ruleSources.set(rule, {domain});
  sesRules.push(rule);
};

add_session_rule = function (domain, rule, blockedRegexes_rule = '', blockedRegexesGeneral_rule = '', blockedJsInline_rule = '', use_headers_filter_obj_rule = '') {
  function regexToUrlFilter(rule, regex, domain) {
    let urlFilter;
    if (!(regex.match(/([([|*{$\^]|\\[a-z\?])/) || regex.match(/([^\.]|\\\.)\+/))) {
      let match_domain = gpw_domains.concat(['tinypass.com', 'wallkit.net', domain]).find(x => regex.replace(/\\/g, '').match(new RegExp(x.replace(/\./, '\\.'))));
      urlFilter = regex.replace(/\\/g, '').replace(/\.\+/g, '*');
      if (match_domain)
        urlFilter = '||' + urlFilter.replace(/^[\.\/]/g, '');
      delete rule.condition.regexFilter;
      rule.condition.urlFilter = urlFilter;
    }
  }
  if (block_js_custom.includes(domain) || block_js_custom_ext.includes(domain)) {
    rule_id++;
    let rule_regex;
    let url_filter;
    let allow = false;
    if (block_js_custom.includes(domain)) {
      rule_regex = "[\\/\\.]" + domain.replace(/\./g, '\\.') + "\\/";
      url_filter = '||' + domain;
      if (block_js_custom_ext.includes(domain))
        url_filter = '*';
    } else if (block_js_custom_ext.includes(domain)) {
      url_filter = '*';
      allow = true;
    }
    
    let block_rule = {
      "id": rule_id,
      "priority": 1,
      "action": {
        "type": "block"
      },
      "condition": {
        "initiatorDomains": [domain],
        "urlFilter": url_filter,
        "resourceTypes": ["script"]
      }
    };
    push_session_rule(block_rule, domain);

    if (allow) {
      rule_id++;
      let allow_rule = {
        "id": rule_id,
        "priority": 2,
        "action": {
          "type": "allow"
        },
        "condition": {
          "initiatorDomains": [domain],
          "urlFilter": '||' + domain,
          "resourceTypes": ["script"]
        }
      };
      push_session_rule(allow_rule, domain);
    }
    
  } else if (blockedRegexes_rule) {
    rule_id++;
    let rule_regex = blockedRegexes_rule;
    if (rule_regex instanceof RegExp)
      rule_regex = rule_regex.source;

    let block_rule = {
      "id": rule_id,
      "priority": 1,
      "action": {
        "type": "block"
      },
      "condition": {
        "initiatorDomains": [domain],
        "regexFilter": rule_regex,
        "resourceTypes": ["script", "xmlhttprequest"]
      }
    };
    if (domain === 'bloomberg.com')
      block_rule.condition.resourceTypes = block_rule.condition.resourceTypes.concat(["stylesheet"]);  
    else if (domain === 'thehindu.com')
      block_rule.condition.initiatorDomains = ['www.thehindu.com'];
    regexToUrlFilter(block_rule, rule_regex, domain);
    push_session_rule(block_rule, domain);
  }
  
  if (blockedRegexesGeneral_rule) {
    rule_id++;
    let rule_regex = blockedRegexesGeneral_rule.block_regex;
    if (rule_regex instanceof RegExp)
      rule_regex = rule_regex.source;
    let rule_excluded_domains = excludedSites.concat(rule_excluded_base_domains, blockedRegexesGeneral_rule.excluded_domains);
    
    let block_rule = {
      "id": rule_id,
      "priority": 1,
      "action": {
        "type": "block"
      },
      "condition": {
        "regexFilter": rule_regex,
        "resourceTypes": ["script", "xmlhttprequest"]
      }
    };
    // WebKit rejects an explicitly empty domain condition.
    if (rule_excluded_domains.length)
      block_rule.condition.excludedInitiatorDomains = rule_excluded_domains;
    regexToUrlFilter(block_rule, rule_regex, domain);
    push_session_rule(block_rule, domain);
  }
  
  let header_rule = {};
  if (!rule.allow_cookies || rule.useragent || rule.useragent_custom || rule.headers_custom || rule.referer || rule.referer_custom || rule.random_ip) {
    rule_id++;
    header_rule = {
      "id": rule_id,
      "priority": 1,
      "action": {
        "type": "modifyHeaders",
        "requestHeaders": []
      },
      "condition": {
        "urlFilter": "||" + domain,
        "resourceTypes": ["main_frame", "sub_frame", "xmlhttprequest", "script"]
      }
    };

    if (!allow_cookies.includes(domain)) {
      header_rule.action.requestHeaders.push({
        "header": "Cookie",
        "operation": "set",
        "value": ""
      });
    }
    
    let mobile = navigator.userAgent.toLowerCase().includes('mobile');
    let useUserAgentMobile = mobile && ![].includes(domain);
    
    let userAgentG = useUserAgentMobile ? userAgentMobileG : userAgentDesktopG;
    let userAgentB = useUserAgentMobile ? userAgentMobileB : userAgentDesktopB;
    
    if (rule.useragent || rule.useragent_custom || rule.headers_custom) {
      if (rule.headers_filter) {
        header_rule.condition.initiatorDomains = [domain]; // not working consistently (for all other sites)
        let filter_regex = use_headers_filter_obj_rule;
        if (filter_regex instanceof RegExp)
          filter_regex = filter_regex.source;
        delete header_rule.condition.urlFilter;
        header_rule.condition.regexFilter = filter_regex;
        regexToUrlFilter(header_rule, filter_regex, domain);
      }
      if (rule.useragent === 'googlebot') {
        let googlebotEnabled = true;
        if (googlebotEnabled) {
          header_rule.action.requestHeaders.push({
            "header": "User-Agent",
            "operation": "set",
            "value": userAgentG
          });
          header_rule.action.requestHeaders.push({
            "header": "Referer",
            "operation": "set",
            "value": "https://www.google.com/"
          });
          header_rule.action.requestHeaders.push({
            "header": "X-Forwarded-For",
            "operation": "set",
            "value": "66.249.66.1"
          });
        }
      } else if (rule.useragent === 'bingbot') {
        header_rule.action.requestHeaders.push({
          "header": "User-Agent",
          "operation": "set",
          "value": userAgentB
        });
      } else if (rule.useragent === 'facebookbot') {
        header_rule.action.requestHeaders.push({
          "header": "User-Agent",
          "operation": "set",
          "value": userAgentDesktopF
        });
      } else {
        if (rule.useragent_custom) {
          if (grouped_sites['###_il_haaretz_group'].includes(domain))
            header_rule.condition.urlFilter = '||' + domain + '/*/ty-article*';
          header_rule.action.requestHeaders.push({
            "header": "User-Agent",
            "operation": "set",
            "value": use_useragent_custom_obj[domain]
          });
        }
        if (rule.headers_custom) {
          for (let header in use_headers_custom_obj[domain]) {
            header_rule.action.requestHeaders.push({
              "header": header,
              "operation": "set",
              "value": use_headers_custom_obj[domain][header]
            });
          }
        }
      }
    } else if (rule.referer || rule.referer_custom) {
      if (use_google_referer.includes(domain)) {
        header_rule.action.requestHeaders.push({
          "header": "Referer",
          "operation": "set",
          "value": "https://www.google.com/"
        });
      } else if (use_facebook_referer.includes(domain)) {
        header_rule.action.requestHeaders.push({
          "header": "Referer",
          "operation": "set",
          "value": "https://www.facebook.com/"
        });
      } else if (use_twitter_referer.includes(domain)) {
        header_rule.action.requestHeaders.push({
          "header": "Referer",
          "operation": "set",
          "value": "https://t.co/"
        });
      }
      if (rule.referer_custom) {
        header_rule.action.requestHeaders.push({
          "header": "Referer",
          "operation": "set",
          "value": use_referer_custom_obj[domain]
        });
      }
    }
    
    if (rule.random_ip) {
      let randomIP_val;
      if (rule.random_ip === 'eu')
        randomIP_val = randomIP(185, 185);
      else if (rule.random_ip === 'private_lan')
        randomIP_val = randomIP(10, 10);
      else
        randomIP_val = randomIP();
      header_rule.action.requestHeaders.push({
        "header": "X-Forwarded-For",
        "operation": "set",
        "value": randomIP_val
      });
    }
    if (header_rule.action.requestHeaders.length)
      push_session_rule(header_rule, domain);
    else
      rule_id--;
  }
  
  if (blockedJsInline_rule) {
    rule_id++;
    let rule_regex = blockedJsInline_rule.source;
    let block_inline_rule = {
      "id": rule_id,
      "priority": 1,
      "action": {
        "type": "modifyHeaders",
        "responseHeaders": [{
            "header": "Content-Security-Policy",
            "operation": "set",
            "value": "script-src *;"
          }
        ]
      },
      "condition": {
        "requestDomains": [domain],
        "regexFilter": rule_regex,
        "resourceTypes": ["main_frame", "sub_frame"]
      }
    }
    regexToUrlFilter(block_inline_rule, rule_regex, domain);
    push_session_rule(block_inline_rule, domain);
  }
}

} // manifest v3

function addRules(domain, rule, flex = false, skipDnr = false) {
  if (rule.remove_cookies > 0 || rule.hasOwnProperty('remove_cookies_select_hold') || !(rule.hasOwnProperty('allow_cookies') || rule.hasOwnProperty('remove_cookies_select_drop')) || rule.cs_clear_lclstrg)
    cs_clear_lclstrg.push(domain);
  if (rule.hasOwnProperty('remove_cookies_select_drop') || rule.hasOwnProperty('remove_cookies_select_hold')) {
    rule.allow_cookies = 1;
    rule.remove_cookies = 1;
  }
  if (rule.allow_cookies > 0 && !allow_cookies.includes(domain))
    allow_cookies.push(domain);
  if (rule.remove_cookies > 0 && !remove_cookies.includes(domain))
    remove_cookies.push(domain);
  if (rule.hasOwnProperty('remove_cookies_select_drop'))
    remove_cookies_select_drop[domain] = (typeof rule.remove_cookies_select_drop === 'string') ? rule.remove_cookies_select_drop.split(/,\s*/) : rule.remove_cookies_select_drop;
  if (rule.hasOwnProperty('remove_cookies_select_hold'))
    remove_cookies_select_hold[domain] = rule.remove_cookies_select_hold;
  if (rule.hasOwnProperty('block_regex')) {
    if (rule.block_regex instanceof RegExp)
      blockedRegexes[domain] = rule.block_regex;
    else {
      try {
        blockedRegexes[domain] = new RegExp(prep_regex_str(rule.block_regex, domain));
      } catch (e) {
        console.log(`regex not valid, error: ${e}`);
      }
    }
  }
  if (rule.hasOwnProperty('block_regex_general')) {
    if (rule.block_regex_general instanceof RegExp)
      blockedRegexesGeneral[domain] = {block_regex: rule.block_regex_general};
    else {
      try {
        blockedRegexesGeneral[domain] = {block_regex: new RegExp(prep_regex_str(rule.block_regex_general, domain))};
      } catch (e) {
        console.log(`regex not valid, error: ${e}`);
      }
    }
    blockedRegexesGeneral[domain]['excluded_domains'] = rule.excluded_domains ? rule.excluded_domains : [];
  }
  if (rule.hasOwnProperty('block_js_inline')) {
    if (rule.block_js_inline instanceof RegExp)
      blockedJsInline[domain] = rule.block_js_inline;
    else {
      try {
        blockedJsInline[domain] = new RegExp(prep_regex_str(rule.block_js_inline, domain));
      } catch (e) {
        console.log(`regex not valid, error: ${e}`);
      }
    }
  }
  if (rule.useragent) {
    switch (rule.useragent) {
    case 'googlebot':
      if (!use_google_bot.includes(domain))
        use_google_bot.push(domain);
      break;
    case 'bingbot':
      if (!use_bing_bot.includes(domain))
        use_bing_bot.push(domain);
      break;
    case 'facebookbot':
      if (!use_facebook_bot.includes(domain))
        use_facebook_bot.push(domain);
      break;
    }
  } else if (rule.useragent_custom || rule.headers_custom) {
    if (rule.useragent_custom && !use_useragent_custom.includes(domain)) {
      use_useragent_custom.push(domain);
      use_useragent_custom_obj[domain] = rule.useragent_custom;
    }
    if (rule.headers_custom && !use_headers_custom.includes(domain)) {
      use_headers_custom.push(domain);
      use_headers_custom_obj[domain] = rule.headers_custom;
    }
  }
  if (rule.headers_filter) {
    if (!use_headers_filter.includes(domain)) {
      use_headers_filter.push(domain);
      if (rule.headers_filter instanceof RegExp)
        use_headers_filter_obj[domain] = rule.headers_filter;
      else {
        try {
          use_headers_filter_obj[domain] = new RegExp(prep_regex_str(rule.headers_filter, domain));
        } catch (e) {
          console.log(`regex not valid, error: ${e}`);
        }
      }
    }
  }
  if (rule.referer) {
    switch (rule.referer) {
    case 'facebook':
      if (!use_facebook_referer.includes(domain))
        use_facebook_referer.push(domain);
      break;
    case 'google':
      if (!use_google_referer.includes(domain))
        use_google_referer.push(domain);
      break;
    case 'twitter':
      if (!use_twitter_referer.includes(domain))
        use_twitter_referer.push(domain);
      break;
    }
  } else if (rule.referer_custom) {
    if (!use_referer_custom.includes(domain)) {
      use_referer_custom.push(domain);
      use_referer_custom_obj[domain] = rule.referer_custom;
    }
  }
  if (rule.random_ip) {
    random_ip[domain] = rule.random_ip;
  }
  if (rule.amp_unhide > 0 && !amp_unhide.includes(domain))
    amp_unhide.push(domain);
  if (rule.amp_redirect)
    amp_redirect[domain] = rule.amp_redirect;
  if (rule.cs_all_frames)
    cs_all_frames.push(domain);
  if (rule.cs_block)
    cs_block[domain] = 1;
  if (rule.cs_code) {
    if (typeof rule.cs_code === 'string') {
      try {
        rule.cs_code = JSON.parse(rule.cs_code);
      } catch (e) {
        console.log(`cs_code not valid: ${rule.cs_code} error: ${e}`);
      }
    }
    if (typeof rule.cs_code === 'object')
      cs_code[domain] = rule.cs_code;
  }
  if (rule.cs_param)
    cs_param[domain] = rule.cs_param;
  if (rule.ld_json)
    ld_json[domain] = rule.ld_json;
  if (rule.ld_json_next)
    ld_json_next[domain] = rule.ld_json_next;
  if (rule.ld_json_source)
    ld_json_source[domain] = rule.ld_json_source;
  if (rule.ld_json_url)
    ld_json_url[domain] = rule.ld_json_url;
  if (rule.ld_archive_is)
    ld_archive_is[domain] = rule.ld_archive_is;
  if (rule.ld_audio)
    ld_audio[domain] = rule.ld_audio;
  if (rule.ld_json || rule.ld_json_next || rule.ld_json_source || rule.ld_json_url || rule.ld_archive_is || rule.cs_dompurify)
    if (!dompurify_sites.includes(domain))
      dompurify_sites.push(domain);
  if (rule.add_ext_link && rule.add_ext_link_type)
    add_ext_link[domain] = {css: rule.add_ext_link, type: rule.add_ext_link_type};

  // custom
  if (rule.block_js > 0)
    block_js_custom.push(domain);
  if (rule.block_js_ext > 0)
    block_js_custom_ext.push(domain);

  if (ext_manifest_version === 3 && !skipDnr) {
    init_session_rules(false, flex);
    add_session_rule(domain, rule, blockedRegexes[domain], blockedRegexesGeneral[domain], blockedJsInline[domain], use_headers_filter_obj[domain]);
    if (flex && sesRules.length)
      return updateSessionRules(sesRules);
  }
  return Promise.resolve({ok: true});
}

async function customFlexAddRules(custom_domain, rule, tabId) {
  const result = await addRules(custom_domain, rule, true);
  if (blockedRegexes[custom_domain])
    blockedRegexesDomains.push(custom_domain);
  if (blockedJsInline[custom_domain]) {
    blockedJsInlineDomains.push(custom_domain);
    if (ext_manifest_version === 2)
      disableJavascriptInline();
  }
  if (rule.useragent || rule.useragent_custom || rule.headers_custom || rule.referer || rule.referer_custom || rule.random_ip)
    change_headers.push(custom_domain);
  if (rule.random_ip)
    use_random_ip.push(custom_domain);
  if (result?.ok) {
    const reload = tabId !== undefined
      ? ext_api.tabs.reload(tabId, {bypassCache: true})
      : ext_api.tabs.reload({bypassCache: true});
    await Promise.resolve(reload).catch(() => {});
  }
}

// manifest v3
var rule_id = 0;
var sesRules = [];

function set_rules(sites, sites_updated, sites_custom, install = true) {
  initSetRules();
  if (ext_manifest_version === 3)
    init_session_rules();
  for (let site in sites) {
    let site_domain = sites[site].toLowerCase();
    let custom = false;
    if (!site_domain.match(/^(###$|#options_)/)) {
      let rule = {};
      let site_default = defaultSites.hasOwnProperty(site) ? site : Object.keys(defaultSites).find(default_key => compareKey(default_key, site));
      if (site_default) {
        rule = defaultSites[site_default];
        let site_updated = Object.keys(sites_updated).find(updated_key => compareKey(updated_key, site));
        if (site_updated) {
          rule = sites_updated[site_updated];
          if (rule.nofix && rule.group) {
            enabledSites.splice(enabledSites.indexOf(site_domain), 1);
            nofix_sites.push(site_domain);
          }
        }
      } else if (sites_updated.hasOwnProperty(site)) { // updated (new) sites
        rule = sites_updated[site];
      } else if (sites_custom.hasOwnProperty(site)) { // custom (new) sites
        rule = sites_custom[site];
        custom = true;
      } else
        continue;
      let domains = [site_domain];
      let group = false;
      if (rule.hasOwnProperty('group')) {
        domains = (typeof rule.group !== 'string') ? rule.group : rule.group.split(',');
        group = true;
      }
      let rule_default = {};
      if (rule.hasOwnProperty('exception')) {
        for (let key in rule)
          rule_default[key] = rule[key];
      }
      for (let domain of domains) {
        let customSiteTitle = custom ? site : undefined;
        if (rule_default.hasOwnProperty('exception')) {
          let exception_rule = rule_default.exception.filter(x => domain === x.domain || (typeof x.domain !== 'string' && x.domain.includes(domain)));
          if (exception_rule.length > 0)
            rule = exception_rule[0];
          else
            rule = rule_default;
        }
        // custom domain for default site(group)
        if (!custom) {
          let isCustomSite = matchDomain(customSites_domains, domain);
          let customSite_title = isCustomSite ? Object.keys(customSites).find(key => customSites[key].domain === isCustomSite) : '';
          if (customSite_title && !customSitesExt_remove.includes(isCustomSite)) {
            // add default block_regex
            let block_regex_default = '';
            if (rule.hasOwnProperty('block_regex'))
              block_regex_default = rule.block_regex;
            rule = {};
            for (let key in sites_custom[customSite_title])
              rule[key] = sites_custom[customSite_title][key];
            if (block_regex_default && !rule.block_regex_ignore_default) {
              if (rule.hasOwnProperty('block_regex')) {
                if (block_regex_default instanceof RegExp)
                  block_regex_default = block_regex_default.source;
                rule.block_regex = '(' + block_regex_default + '|' + prep_regex_str(rule.block_regex, domain) + ')';
              } else
                rule.block_regex = block_regex_default;
            }
            customSiteTitle = customSite_title;
            if (!group)
              custom = true;
          } else {
            if (rule.nofix) {
              enabledSites.splice(enabledSites.indexOf(domain), 1);
              nofix_sites.push(domain);
            } else {
              let group_site_updated = Object.keys(sites_updated).find(updated_key => group && sites_updated[updated_key].domain === domain);
              if (group_site_updated)
                rule = sites_updated[group_site_updated];
            }
          }
        }
        if (!matchDomain(excludedSites, domain)) {
          const firstRule = sesRules.length;
          addRules(domain, rule);
          if (customSiteTitle !== undefined) {
            for (let index = firstRule; index < sesRules.length; index++)
              ruleSources.get(sesRules[index]).customSiteTitle = customSiteTitle;
          }
        }
      }
    }
  }
  blockedRegexesDomains = Object.keys(blockedRegexes);
  blockedJsInlineDomains = Object.keys(blockedJsInline);
  if (ext_manifest_version === 2)
    disableJavascriptInline();
  use_random_ip = Object.keys(random_ip);
  change_headers = use_google_bot.concat(use_bing_bot, use_facebook_bot, use_useragent_custom, use_headers_custom, use_facebook_referer, use_google_referer, use_twitter_referer, use_referer_custom, use_random_ip);
  return install && ext_manifest_version === 3 ? updateSessionRules(sesRules, true) : Promise.resolve({ok: true});
}

// add grouped sites to en/disabledSites (and exclude sites)
function add_grouped_enabled_domains(groups) {
  for (let key in groups) {
    if (enabledSites.includes(key))
      enabledSites = enabledSites.concat(groups[key]);
    else
      disabledSites = disabledSites.concat(groups[key]);
  }
  // custom
  for (let site in customSites) {
    let group = customSites[site].group;
    if (group) {
      let group_array = group.split(',');
      if (enabledSites.includes(customSites[site].domain))
        enabledSites = enabledSites.concat(group_array);
      else
        disabledSites = disabledSites.concat(group_array);
    }
  }
    for (let site of excludedSites) {
      if (enabledSites.includes(site)) {
        enabledSites.splice(enabledSites.indexOf(site), 1);
        disabledSites.push(site);
      }
    }
}

function updateSiteSelection(sites) {
  const knownDomains = new Set([...defaultSites_domains, ...customSites_domains, ...updatedSites_domains_new]);
  enabledSites = Object.values(sites).filter(domain => domain !== '###' && knownDomains.has(domain))
    .map(domain => domain.toLowerCase());
  disabledSites = defaultSites_grouped_domains.concat(customSites_grouped_domains, updatedSites_domains_new)
    .filter(domain => domain && !enabledSites.includes(domain));
  add_grouped_enabled_domains(grouped_sites);
  gpw_domains = Object.values({...defaultSites, ...updatedSites})
    .filter(rule => rule.block_regex_general && !rule.domain.startsWith('###')).map(rule => rule.domain);
  rule_excluded_base_domains = disabledSites.filter(domain => !domain.match(/(^###|_)/) && !gpw_domains.includes(domain));
}

async function loadSavedSiteRules(sites) {
  const sessionState = await readSessionState();
  if (Array.isArray(sessionState.safariUnsupportedRequestHeaders)) {
    for (const header of sessionState.safariUnsupportedRequestHeaders) {
      if (typeof header === 'string' && header)
        unsupportedRequestHeaders.add(header.toLowerCase());
    }
  }
  updateSiteSelection(sites);
  const configKey = await sessionConfigKey(sites, updatedSites, customSites, excludedSites);
  if (ext_manifest_version === 3 &&
      !settingProblems.custom.length && !settingProblems.excluded.length &&
      sessionState.safariSessionConfigKey === configKey) {
    await set_rules(sites, updatedSites, customSites, false);
    const existingRules = await ext_api.declarativeNetRequest.getSessionRules().catch(() => []);
    if (sesRules.length === 0 ? existingRules.length === 0 : existingRules.length > 0) {
      for (const rule of existingRules)
        rule_id = Math.max(rule_id, safariSourceRuleId(rule.id));
      restoreFlexSessionState(sessionState.safariFlexSites);
      await syncEarlySiteScript();
      return;
    }
  }
  let result = await set_rules(sites, updatedSites, customSites);
  // A custom rule saved by an older build can still fail WebKit validation.
  while (!result.ok && result.rejectedCustomSite !== undefined && Object.hasOwn(customSites, result.rejectedCustomSite)) {
    const title = result.rejectedCustomSite;
    const problem = result.detail || title + ' — Safari rejected the network rule.';
    settingProblems.custom.push(problem);
    inactiveCustomSites.set(title, problem);
    const active = {...customSites};
    delete active[title];
    useCustomSites(active);
    updateSiteSelection(sites);
    result = await set_rules(sites, updatedSites, customSites);
  }
  if (result.ok) {
    await writeSessionState({
      safariSessionConfigKey: inactiveCustomSites.size ? '' : configKey
    });
  }
  await ext_api.storage.local.set({safariSettingProblems: settingProblems});
  await syncEarlySiteScript();
}

// Load saved preferences before handling rule changes requested by the UI.
const siteSettingsReady = ext_api.storage.local.get({
  sites: null,
  sites_default: Object.keys(defaultSites).filter(x => defaultSites[x].domain && !defaultSites[x].domain.match(/^(#options_|###$)/)),
  sites_custom: {},
  sites_updated: {},
  safariSeenUpdatedSiteDomains: [],
  sites_excluded: [],
  ext_version_old: '2.3.9.0',
  ext_update_check: 0,
  optInUpdate: true,
  safariRulesAttemptAt: 0,
  safariVersionAttemptAt: 0,
  safariUpstreamVersion: '',
  optIn: false
}).then(async items => {
  upstreamVersionAvailable = isVersion(items.safariUpstreamVersion) &&
    compareVersions(items.safariUpstreamVersion, ext_version) > 0
    ? items.safariUpstreamVersion : '';
  var sites = items.sites === null ? defaultSiteSettings() : restoreLegacySiteTitles(items.sites);
  const changes = {};
  if (sites !== items.sites)
    changes.sites = sites;
  optionSites = sites;
  var sites_default = items.sites_default;
  const skippedCustom = (problem, title) => {
    settingProblems.custom.push(problem);
    if (title !== undefined)
      inactiveCustomSites.set(title, problem);
  };
  try {
    useCustomSites(parseCustomSites(items.sites_custom, skippedCustom));
  } catch (error) {
    skippedCustom(error.message);
  }
  // Normalize the runtime selection of a saved internationalized custom domain.
  for (const [title, rule] of Object.entries(customSites)) {
    if (sites[title] === items.sites_custom[title].domain && sites[title] !== rule.domain) {
      sites[title] = rule.domain;
      changes.sites = sites;
    }
  }
  useUpdatedSites(items.sites_updated);
  seenUpdatedSiteDomains = new Set(items.safariSeenUpdatedSiteDomains);
  for (const [, {domain}] of updatedSiteChoices(updatedSites))
    seenUpdatedSiteDomains.add(domain);
  var ext_version_old = items.ext_version_old;
  optin_setcookie = items.optIn;
  excludedSites = Array.isArray(items.sites_excluded) ? parseExcludedSites(items.sites_excluded, problem => settingProblems.excluded.push(problem)) : [];

  if (compareVersions(ext_version, ext_version_old) > 0) {
    if (Object.values(sites).includes('#options_enable_new_sites')) {
      const sites_new = Object.entries(defaultSiteSettings()).filter(([title, domain]) =>
        !domain.startsWith('#options_') && !sites_default.some(key => compareKey(key, title)));
      for (const [title, domain] of sites_new)
        sites[title] = domain;
      let sites_old = ['NHST Media Group'];
      for (let site_old of sites_old)
        if (sites[site_old])
          delete sites[site_old];
      // reset ungrouped sites
      let new_domain_sites = {
        'Medium (opt-in to custom sites for custom domains)': '###_medium',
        'The Baltimore Banner': 'thebanner.com',
        'The Times Literary Supplement': 'the-tls.com'
      };
      for (let key in new_domain_sites) {
        if (sites[key] && sites[key] !== new_domain_sites[key])
          sites[key] = new_domain_sites[key];
      }
      changes.sites = sites;
    }
    changes.sites_default = Object.keys(defaultSites).filter(title => defaultSites[title].domain &&
      !/^(#options_|###$)/.test(defaultSites[title].domain));
    changes.ext_version_old = ext_version;
  }

  if (Object.keys(changes).length)
    await ext_api.storage.local.set(changes);
  await loadSavedSiteRules(sites);
  return items;
});

siteSettingsReady.then(items => {
  check_sites_custom_ext();
  return checkForStartupUpdates(items);
}).catch(error => console.warn('Could not initialize site rules:', error));

// Other opt-ins are independent from the network-rule configuration.
ext_api.storage.onChanged.addListener(function (changes, namespace) {
  if (namespace !== 'local')
    return;
  if (changes.optIn)
    optin_setcookie = changes.optIn.newValue;
  if (changes.safariUpstreamVersion) {
    const next = changes.safariUpstreamVersion.newValue;
    upstreamVersionAvailable = isVersion(next) && compareVersions(next, ext_version) > 0 ? next : '';
  }
});

ext_api.runtime.onInstalled.addListener(function (details) {
  if (details.reason === 'install') {
    ext_api.runtime.openOptionsPage();
  } else if (details.reason === 'update') {
    siteSettingsReady.then(() => {
      if (enabledSites.includes('#options_on_update'))
        ext_api.runtime.openOptionsPage();
    }).catch(() => {});
  }
});

if (ext_manifest_version === 2) {

// Google AMP cache redirect
ext_api.webRequest.onBeforeRequest.addListener(function (details) {
  var url = details.url.split('?')[0];
  var updatedUrl;
  if (matchUrlDomain('cdn.ampproject.org', url))
    updatedUrl = 'https://' + url.split(/cdn\.ampproject\.org\/[a-z]\/s\//)[1];
  else if (matchUrlDomain('google.com', url))
    updatedUrl = 'https://' + url.split(/\.google\.com\/amp\/s\//)[1];
  return { redirectUrl: decodeURIComponent(updatedUrl) };
},
{urls:["*://*.cdn.ampproject.org/*/s/*", "*://*.google.com/amp/s/*"], types:["main_frame"]},
["blocking"]
);

// inkl bypass
ext_api.webRequest.onBeforeRequest.addListener(function (details) {
  if (!isSiteEnabled(details)) {
    return;
  }
  var updatedUrl = details.url.replace(/etok=[\w]*&/, '');
  if (details.url.includes('/signin?') && details.url.includes('redirect_to='))
    updatedUrl = 'https://www.inkl.com' + decodeURIComponent(updatedUrl.split('redirect_to=')[1]);
  return { redirectUrl: updatedUrl };
},
{urls:["*://*.inkl.com/*"], types:["main_frame"]},
["blocking"]
);

// fix nytimes x-frame-options (hidden iframe content)
ext_api.webRequest.onHeadersReceived.addListener(function (details) {
  if (!isSiteEnabled(details)) {
    return;
  }
  var headers = details.responseHeaders;
  headers = headers.map(function (header) {
      if (header.name === 'x-frame-options')
        header.value = 'SAMEORIGIN';
      return header;
    });
  return {
    responseHeaders: headers
  };
}, {
  urls: ["*://*.nytimes.com/*"]
},
  ['blocking', 'responseHeaders']);

}// manifest v2

function blockJsInlineListener(details) {
  let domain = matchUrlDomain(blockedJsInlineDomains, details.url);
  let matched = domain && details.url.match(blockedJsInline[domain]);
  if (matched && optin_setcookie && [].includes(domain))
    matched = false;
  if (!isSiteEnabled(details) || !matched)
    return;
  var headers = details.responseHeaders;
  headers.push({
    'name': 'Content-Security-Policy',
    'value': "script-src *;"
  });
  return {
    responseHeaders: headers
  };
}

function disableJavascriptInline() {
  // block inline script
  ext_api.webRequest.onHeadersReceived.removeListener(blockJsInlineListener);
  var block_js_inline_urls = [];
  for (let domain in blockedJsInline)
    block_js_inline_urls.push("*://*." + domain + "/*");
  if (block_js_inline_urls.length)
    ext_api.webRequest.onHeadersReceived.addListener(blockJsInlineListener, {
      'types': ['main_frame', 'sub_frame'],
      'urls': block_js_inline_urls
    },
      ['blocking', 'responseHeaders']);
}

  function runOnTab(tab, isUrlChange = false) {
    let tabId = tab.id;
    let url = tab.url;
    let rc_domain = matchUrlDomain(remove_cookies, url);
    let rc_domain_enabled = rc_domain && enabledSites.includes(rc_domain);
    let lib_file = 'lib/empty.js';
    if (matchUrlDomain(dompurify_sites, url))
      lib_file = 'lib/purify.min.js';
    var bg2csData = {};
    if (optin_setcookie && matchUrlDomain(['###'], url))
      bg2csData.optin_setcookie = 1;
    if (matchUrlDomain(amp_unhide, url))
      bg2csData.amp_unhide = 1;
    let amp_redirect_domain = matchUrlDomain(Object.keys(amp_redirect), url);
    if (amp_redirect_domain)
      bg2csData.amp_redirect = amp_redirect[amp_redirect_domain];
    let cs_block_domain = matchUrlDomain(Object.keys(cs_block), url);
    if (cs_block_domain)
      bg2csData.cs_block = 1;
    let cs_clear_lclstrg_domain = matchUrlDomain(cs_clear_lclstrg, url);
    if (cs_clear_lclstrg_domain)
      bg2csData.cs_clear_lclstrg = 1;
    let cs_code_domain = matchUrlDomain(Object.keys(cs_code), url);
    if (cs_code_domain)
      bg2csData.cs_code = cs_code[cs_code_domain];
    let cs_param_domain = matchUrlDomain(Object.keys(cs_param), url);
    if (cs_param_domain)
      bg2csData.cs_param = cs_param[cs_param_domain];
    let ld_json_domain = matchUrlDomain(Object.keys(ld_json), url);
    if (ld_json_domain)
      bg2csData.ld_json = ld_json[ld_json_domain];
    let ld_json_next_domain = matchUrlDomain(Object.keys(ld_json_next), url);
    if (ld_json_next_domain)
      bg2csData.ld_json_next = ld_json_next[ld_json_next_domain];
    let ld_json_source_domain = matchUrlDomain(Object.keys(ld_json_source), url);
    if (ld_json_source_domain)
      bg2csData.ld_json_source = ld_json_source[ld_json_source_domain];
    let ld_json_url_domain = matchUrlDomain(Object.keys(ld_json_url), url);
    if (ld_json_url_domain)
      bg2csData.ld_json_url = ld_json_url[ld_json_url_domain];
    let ld_archive_is_domain = matchUrlDomain(Object.keys(ld_archive_is), url);
    if (ld_archive_is_domain)
      bg2csData.ld_archive_is = ld_archive_is[ld_archive_is_domain];
    let ld_audio_domain = matchUrlDomain(Object.keys(ld_audio), url);
    if (ld_audio_domain)
      bg2csData.ld_audio = ld_audio[ld_audio_domain];
    let add_ext_link_domain = matchUrlDomain(Object.keys(add_ext_link), url);
    if (add_ext_link_domain)
      bg2csData.add_ext_link = add_ext_link[add_ext_link_domain];
    let use_cs_all_frames = !!matchUrlDomain(cs_all_frames, url);
    let tab_runs = 5;
    let cs_local = 'en';
    let hostname = urlHost(url).replace(/^www\./, '');
    if (hostname.match(/^thelocal\.\w{2}/))
      cs_local = 'en';
    else if (hostname.match(/\.(ar|br|cl|mx|pe|uy)$/) || matchUrlDomain(['abcmais.com', 'clarin.com', 'cronista.com', 'elespectador.com', 'elmercurio.com', 'eltiempo.com', 'eltribuno.com', 'eluniverso.com', 'exame.com', 'globo.com', 'lasegunda.com', 'latercera.com', 'milenio.com', 'nacion.com', 'revistaoeste.com', 'semana.com'], url))
      cs_local = 'es.pt';
    else if ((hostname.match(/\.(de|at|ch)$/) && !matchUrlDomain(grouped_sites['###_ch_esh_medias'].concat(['letemps.ch']), url)) || matchUrlDomain(['diepresse.com', 'faz.net', 'handelsblatt.com', 'ostdeutscheallgemeine.com', 'wochenblatt.com'], url))
      cs_local = 'de';
    else if (hostname.match(/\.(dk|fi|se)$/))
      cs_local = 'fi.se';
    else if (hostname.match(/\.(es|pt|cat)$/) || matchUrlDomain(['diariocordoba.com', 'diariovasco.com', 'elconfidencial.com', 'elcorreo.com', 'elespanol.com', 'elpais.com', 'elperiodico.com', 'elperiodicodearagon.com', 'elperiodicoextremadura.com', 'elperiodicomediterraneo.com', 'emporda.info', 'expansion.com', 'larioja.com', 'lavanguardia.com', 'levante-emv.com', 'marca.com', 'mundodeportivo.com', 'politicaexterior.com'], url))
      cs_local = 'es.pt';
    else if (hostname.endsWith('.fr') || matchUrlDomain(['aoc.media', 'bienpublic.com', 'connaissancedesarts.com', 'courrierinternational.com', 'journaldunet.com', 'la-croix.com', 'lecho.be', 'ledauphine.com', 'legrandcontinent.eu', 'lejsl.com', 'lerevenu.com', 'lesinrocks.com', 'lesoir.be', 'letemps.ch', 'loeildelaphotographie.com', 'macg.co', 'parismatch.com', 'philomag.com', 'philonomist.com', 'pourleco.com', 'reforme.net', 'science-et-vie.com', 'sudinfo.be', 'valeursactuelles.com'].concat(grouped_sites['###_be_groupe_ipm'], grouped_sites['###_ch_esh_medias'], grouped_sites['###_fr_groupe_nice_matin']), url))
      cs_local = 'fr';
    else if (hostname.endsWith('.it') || matchUrlDomain(['eastwest.eu', 'ilsole24ore.com', 'italian.tech', 'quotidiano.net', 'tuttosport.com'], url))
      cs_local = 'it';
    else if (hostname.match(/\.(nl|be)$/) || matchUrlDomain(['projectcargojournal.com', 'railfreight.cn', 'railfreight.com', 'railtech.com'], url))
      cs_local = 'nl';
    else if (hostname.match(/\.(bg|cz|hr|pl|ua)$/) || matchUrlDomain(['oko.press', 'parkiet.com', 'wyborcza.biz'], url))
      cs_local = 'pl';
    let cs_local_file = 'cs_local/contentScript' + '_' + cs_local + '.js';
    for (let n = 0; n < tab_runs; n++) {
      setTimeout(function () {
        if (n < 1) {
        // send bg2csData to contentScript.js
        function sendBg2csData() {
          if (ext_manifest_version === 3)
            return ext_api.tabs.sendMessage(tabId, {msg: "bg2cs", data: bg2csData}).catch(err => false);
          else
            ext_api.tabs.sendMessage(tabId, {msg: "bg2cs", data: bg2csData});
        }
        // run contentScript.js on page
        if (ext_manifest_version === 2) {
          ext_api.tabs.executeScript(tabId, {
            file: lib_file,
            runAt: 'document_start',
            allFrames: use_cs_all_frames
          }, function (res) {
            if (ext_api.runtime.lastError)
              return;
            ext_api.tabs.executeScript(tabId, {
              file: 'contentScript.js',
              runAt: 'document_start',
              allFrames: use_cs_all_frames
            }, function (res) {
              if (ext_api.runtime.lastError)
                return;
              ext_api.tabs.executeScript(tabId, {
                file: cs_local_file,
                runAt: 'document_start',
                allFrames: use_cs_all_frames
              }, function (res) {
                if (ext_api.runtime.lastError || res[0]) {
                  return;
                }
                sendBg2csData();
              })
            })
          });
        } else if (ext_manifest_version === 3) {
          let script_world = "ISOLATED";
          const mainWorldDomain = matchUrlDomain(mainWorldEnDomains.concat(mainWorldFrDomains), url);
          if (mainWorldDomain)
            script_world = "MAIN";
          const alreadyRegisteredMain = mainWorldDomain && !isUrlChange &&
            registeredMainMatches.includes('*://*.' + mainWorldDomain + '/*');
          if (!alreadyRegisteredMain) {
            ext_api.scripting.executeScript({
              target: {
                tabId: tabId,
                allFrames: use_cs_all_frames
              },
              files: [lib_file, "contentScript.js", cs_local_file],
              world: script_world
            }).then(sendBg2csData).catch(err => false);
          }
        }
        } // run cs once
        // remove cookies after page load
        if (rc_domain_enabled && !['enotes.com', 'investors.com'].includes(rc_domain)) {
          remove_cookies_fn(rc_domain, true, tabId);
        }
      }, n * 200);
    }
  }

  function runOnTab_once(tab) {
    let tabId = tab.id;
    let url = tab.url;
    ext_api.scripting.executeScript({
      target: {tabId},
      files: ['options/toggleIcon.js']
    }).catch(() => {});

    // load contentScript_once.js to identify custom site (flex) of group
    if (!(matchUrlDomain(custom_flex_domains.concat(custom_flex_not_domains, customSites_domains, updatedSites_domains_new, excludedSites, nofix_sites), url) || matchUrlDomain(defaultSites_domains, url))) {
      if (ext_manifest_version === 2) {
        ext_api.tabs.executeScript(tabId, {
          file: 'contentScript_once.js',
          runAt: 'document_start'
        }, function (res) {
          if (ext_api.runtime.lastError || res[0]) {
            return;
          }
        });
      } else if (ext_manifest_version === 3) {
        ext_api.scripting.executeScript({
          target: {
            tabId: tabId
          },
          files: ["contentScript_once.js"]
        }).catch(err => false);
      }
    }
  }

const earlySiteScriptId = 'early-site-script';
const earlySiteScriptFile = 'contentScript_once_var.js';
const earlySiteDomains = ['automobilwoche.de', 'journaldemontreal.com', 'journaldequebec.com', 'lepoint.fr', 'nzherald.co.nz'];
const mainWorldEnScriptId = 'main-world-site-script-en';
const mainWorldFrScriptId = 'main-world-site-script-fr';
const mainWorldEnDomains = ['businesspost.ie'];
const mainWorldFrDomains = ['la-croix.com', 'ouest-france.fr'].concat(grouped_sites['###_fr_groupe_ebra']);
let earlyScriptMatches;
let registeredMainMatches = [];

async function syncRegisteredMainScript(id, sourceDomains, js, runAt, extraExcludeMatches = []) {
  const domains = sourceDomains.filter(domain =>
    enabledSites.includes(domain) && !matchDomain(excludedSites, domain));
  const pattern = domain => '*://*.' + domain + '/*';
  const matches = domains.map(pattern);
  const excludeMatches = [...new Set(
    excludedSites.filter(domain => matchDomain(domains, domain)).map(pattern)
      .concat(extraExcludeMatches)
  )];
  const scripting = ext_api.scripting;
  let activeMatches = [];
  try {
    const [current] = await scripting.getRegisteredContentScripts({ids: [id]});
    activeMatches = current?.matches ?? [];
    if (current && !matches.length) {
      await scripting.unregisterContentScripts({ids: [id]});
    } else if (!current && matches.length) {
      await scripting.registerContentScripts([{
        id, matches, excludeMatches, js, runAt, world: 'MAIN', persistAcrossSessions: true
      }]);
    } else if (current && (current.matches.join() !== matches.join() ||
                           (current.excludeMatches ?? []).join() !== excludeMatches.join() ||
                           (current.js ?? []).join() !== js.join() ||
                           current.runAt !== runAt)) {
      await scripting.updateContentScripts([{id, matches, excludeMatches, js, runAt}]);
    }
    return matches;
  } catch (error) {
    console.warn('Could not register Safari site script ' + id + ':', error);
    if (activeMatches.length) {
      try {
        await scripting.unregisterContentScripts({ids: [id]});
      } catch (unregisterError) {
        console.warn('Could not clear previous Safari site script ' + id + ':', unregisterError);
      }
    }
    return [];
  }
}

async function syncEarlySiteScript() {
  earlyScriptMatches = await syncRegisteredMainScript(
    earlySiteScriptId, earlySiteDomains, [earlySiteScriptFile], 'document_start'
  );
  const mainEn = await syncRegisteredMainScript(
    mainWorldEnScriptId, mainWorldEnDomains,
    ['lib/purify.min.js', 'contentScript.js', 'cs_local/contentScript_en.js'], 'document_end'
  );
  const mainFrExcludes = enabledSites.includes('la-croix.com') ? ['*://kiosque.la-croix.com/*'] : [];
  const mainFr = await syncRegisteredMainScript(
    mainWorldFrScriptId, mainWorldFrDomains,
    ['contentScript.js', 'cs_local/contentScript_fr.js'], 'document_end', mainFrExcludes
  );
  registeredMainMatches = mainEn.concat(mainFr);
}

function runEarlySiteScriptFallback(tab) {
  const domain = matchUrlDomain(earlySiteDomains, tab.url);
  if (earlyScriptMatches && domain && enabledSites.includes(domain) && isSiteEnabled(tab) &&
      !earlyScriptMatches.includes('*://*.' + domain + '/*')) {
    ext_api.scripting.executeScript({
      target: {tabId: tab.id}, files: [earlySiteScriptFile], world: 'MAIN'
    }).catch(() => {});
  }
}

var runOnTab_sites = [];
ext_api.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  let tab_status = changeInfo.status;
  if (/^http/.test(tab.url)) {
    siteSettingsReady.then(() => {
      if ((tab_status && (tab_status === 'complete' || matchUrlDomain(runOnTab_sites, tab.url))) || (!tab_status && changeInfo.url)) {
        let isUrlChange = Boolean(!tab_status && changeInfo.url);
        let timeout = changeInfo.url ? 500 : 0;
        setTimeout(function () {
          if (isSiteEnabled(tab)) {
            runOnTab(tab, isUrlChange);
          }
          runOnTab_once(tab);
        }, timeout);
      }
      runEarlySiteScriptFallback(tab);
    }).catch(() => {});
  }
});

if (ext_manifest_version === 2) {

var extraInfoSpec = ['blocking', 'requestHeaders'];
if (ext_api.webRequest.OnBeforeSendHeadersOptions.hasOwnProperty('EXTRA_HEADERS'))
  extraInfoSpec.push('extraHeaders');

ext_api.webRequest.onBeforeSendHeaders.addListener(function(details) {
  var requestHeaders = details.requestHeaders;

  var header_referer = '';
  if (details.originUrl)
    header_referer = details.originUrl;
  else {
    for (let n in requestHeaders) {
      if (requestHeaders[n].name.toLowerCase() == 'referer') {
        header_referer = requestHeaders[n].value;
        break;
      }
    }
    var blocked_referer_domains = [];
    if (!header_referer && details.initiator) {
      header_referer = details.initiator;
      if (!blocked_referer && matchUrlDomain(blocked_referer_domains, details.url) && ['script', 'xmlhttprequest'].includes(details.type)) {
        for (let domain of blocked_referer_domains)
          restrictions[domain] = new RegExp('((\\/|\\.)' + domain.replace(/\./g, '\\.') + '($|\\/$)|' + restrictions[domain].toString().replace(/(^\/|\/$)/g, '') + ')');
        blocked_referer = true;
      }
    }
  }

  // block external javascript for custom sites (optional)
  if (['script'].includes(details.type)) {
    let domain_blockjs_ext = matchUrlDomain(block_js_custom_ext, header_referer);
    if (domain_blockjs_ext && !matchUrlDomain(domain_blockjs_ext, details.url) && isSiteEnabled({url: header_referer}))
      return { cancel: true };
  }

  // check for blocked regular expression: domain enabled, match regex, block on an internal or external regex
  var block_resourcetypes = ['script', 'xmlhttprequest'];
  if (matchUrlDomain('bloomberg.com', header_referer) && matchUrlDomain('bwbx.io', details.url) && details.type === 'stylesheet')
    block_resourcetypes = block_resourcetypes.concat(['stylesheet']);
  if (block_resourcetypes.includes(details.type)) {
    let domain = matchUrlDomain(blockedRegexesDomains, header_referer);
    if (domain && details.url.match(blockedRegexes[domain]) && isSiteEnabled({url: header_referer}))
      return { cancel: true };
  }

  // block general paywall scripts
  if (['script', 'xmlhttprequest'].includes(details.type)) {
    for (let domain in blockedRegexesGeneral) {
      if (details.url.match(blockedRegexesGeneral[domain].block_regex) && !(matchUrlDomain(excludedSites.concat(disabledSites, blockedRegexesGeneral[domain].excluded_domains), header_referer)))
        return { cancel: true };
    }
  }

  if (!isSiteEnabled(details)) {
    return;
  }

  // block javascript of (sub)domain for custom sites (optional)
  var domain_blockjs = matchUrlDomain(block_js_custom, details.url);
  if (domain_blockjs && details.type === 'script') {
    return { cancel: true };
  }

  var useUserAgentMobile = false;
  var setReferer = false;
  var setUserAgent = false;

var ignore_types = ['font', 'image', 'stylesheet'];

if (matchUrlDomain(change_headers, details.url) && !ignore_types.includes(details.type)) {
  var mobile = details.requestHeaders.filter(x => x.name.toLowerCase() === "user-agent" && x.value.toLowerCase().includes("mobile")).length;
  var headers_filter_domain = matchUrlDomain(use_headers_filter, details.url);
  var googlebotEnabled = matchUrlDomain(use_google_bot, details.url) && 
    !(matchUrlDomain('nytimes.com', details.url) && details.url.includes('.nytimes.com/live/')) &&
    !(headers_filter_domain && !details.url.match(use_headers_filter_obj[headers_filter_domain]));
  var bingbotEnabled = matchUrlDomain(use_bing_bot, details.url);
  var facebookbotEnabled = matchUrlDomain(use_facebook_bot, details.url);
  var useragent_customEnabled = matchUrlDomain(use_useragent_custom, details.url);
  var headers_customEnabled = matchUrlDomain(use_headers_custom, details.url);

  // if referer exists, set it
  requestHeaders = requestHeaders.map(function (requestHeader) {
    if (requestHeader.name === 'Referer') {
      if (googlebotEnabled || matchUrlDomain(use_google_referer, details.url)) {
        requestHeader.value = 'https://www.google.com/';
      } else if (matchUrlDomain(use_facebook_referer, details.url)) {
        requestHeader.value = 'https://www.facebook.com/';
      } else if (matchUrlDomain(use_twitter_referer, details.url)) {
        requestHeader.value = 'https://t.co/';
      } else if (domain = matchUrlDomain(use_referer_custom, details.url)) {
        requestHeader.value = use_referer_custom_obj[domain];
      }
      setReferer = true;
    }
    if (requestHeader.name === 'User-Agent') {
      useUserAgentMobile = requestHeader.value.toLowerCase().includes("mobile") && !matchUrlDomain([], details.url);
      if (googlebotEnabled)
        requestHeader.value = useUserAgentMobile ? userAgentMobileG : userAgentDesktopG;
      else if (bingbotEnabled)
        requestHeader.value = useUserAgentMobile ? userAgentMobileB : userAgentDesktopB;
      else if (facebookbotEnabled)
        requestHeader.value = userAgentDesktopF;
      else {
        if (domain = useragent_customEnabled)
          requestHeader.value = use_useragent_custom_obj[domain];
      }
      setUserAgent = true;
    }
    return requestHeader;
  });

  // otherwise add it
  if (!setReferer) {
    if (googlebotEnabled || matchUrlDomain(use_google_referer, details.url)) {
      requestHeaders.push({
        name: 'Referer',
        value: 'https://www.google.com/'
      });
    } else if (matchUrlDomain(use_facebook_referer, details.url)) {
      requestHeaders.push({
        name: 'Referer',
        value: 'https://www.facebook.com/'
      });
    } else if (matchUrlDomain(use_twitter_referer, details.url)) {
      requestHeaders.push({
        name: 'Referer',
        value: 'https://t.co/'
      });
    } else if (domain = matchUrlDomain(use_referer_custom, details.url)) {
      requestHeaders.push({
        name: 'Referer',
        value: use_referer_custom_obj[domain]
      });
    }
  }

  // override User-Agent to use Googlebot
  if (googlebotEnabled) {
    if (!setUserAgent) {
      requestHeaders.push({
        "name": "User-Agent",
        "value": useUserAgentMobile ? userAgentMobileG : userAgentDesktopG
      })
    }
    requestHeaders.push({
      "name": "X-Forwarded-For",
      "value": "66.249.66.1"
    })
  }

  // override User-Agent to use Bingbot
  else if (!setUserAgent && bingbotEnabled) {
    requestHeaders.push({
      "name": "User-Agent",
      "value": useUserAgentMobile ? userAgentMobileB : userAgentDesktopB
    })
  }

  // override User-Agent to use Facebookbot
  else if (!setUserAgent && facebookbotEnabled) {
    requestHeaders.push({
      "name": "User-Agent",
      "value": userAgentDesktopF
    })
  }

  // override User-Agent/headers to custom
  else {
    if (!setUserAgent && (domain = useragent_customEnabled)) {
      requestHeaders.push({
        "name": "User-Agent",
        "value": use_useragent_custom_obj[domain]
      });
    }
    if (domain = headers_customEnabled) {
      for (let header in use_headers_custom_obj[domain]) {
        requestHeaders.push({
          "name": header,
          "value": use_headers_custom_obj[domain][header]
        })
      }
    }
  }
 
  // random IP for sites in use_random_ip
  let domain_random = matchUrlDomain(use_random_ip, details.url);
  if (domain_random && !googlebotEnabled) {
    let randomIP_val;
    if (random_ip[domain_random] === 'eu')
      randomIP_val = randomIP(185, 185);
    else if (random_ip[domain_random] === 'private_lan')
      randomIP_val = randomIP(10, 10);
    else
      randomIP_val = randomIP();
    requestHeaders.push({
      "name": "X-Forwarded-For",
      "value": randomIP_val
    })
  }
}

  // remove cookies before page load
  if (!matchUrlDomain(allow_cookies, details.url)) {
    requestHeaders = requestHeaders.map(function(requestHeader) {
      if (requestHeader.name === 'Cookie') {
        requestHeader.value = '';
      }
      return requestHeader;
    });
  }
  return { requestHeaders: requestHeaders };
}, {
  urls: ['*://*/*']
}, extraInfoSpec);
// extraInfoSpec is ['blocking', 'requestHeaders'] + possible 'extraHeaders'

}// manifest v2

function check_sites_custom_ext() {
  fetch(sites_custom_ext_json)
  .then(response => {
    if (response.ok) {
      response.json().then(json => {
        customSitesExt = Object.values(json).map(x => x.domain);
        const removeSites = json['###_remove_sites']?.cs_code;
        if (removeSites) {
          customSitesExt_remove = removeSites.split(/,\s*/);
          const version = customSitesExt_remove.find(site => site.startsWith('###_custom_'));
          if (version)
            ext_api.storage.local.set({sites_custom_upd_version: version.replace('###_custom_', '')});
        }
      })
    }
  }).catch(err => false);
}

var customSitesExt = [];
var customSitesExt_remove = [];
var sites_custom_ext_json = ext_api.runtime.getURL('custom/sites_custom.json');

ext_api.tabs.onUpdated.addListener(function (tabId, info, tab) {
  siteSettingsReady.then(() => updateBadge(tab)).catch(() => {});
});
ext_api.tabs.onActivated.addListener(function (activeInfo) {
  if (activeInfo.tabId)
    siteSettingsReady.then(() => ext_api.tabs.get(activeInfo.tabId, updateBadge)).catch(() => {});
});

var gpw_no_badge_domains = Object.values(defaultSites).filter(x => x.block_regex_general && !x.domain.startsWith('###') && x.excluded_domains && x.excluded_domains.includes(x.domain)).map(x => x.domain);
function updateBadge(activeTab) {
  if (ext_api.runtime.lastError || !activeTab)
    return;
  const tabId = activeTab.id;
  let badgeText = '';
  let color = 'red';
  let currentUrl = activeTab.url;
  function applyBadge(text) {
    if (color && text)
      ext_api.action.setBadgeBackgroundColor({tabId, color}).catch(() => {});
    ext_api.action.setBadgeText({tabId, text}).catch(() => {});
  }
  if (currentUrl) {
    if (isSiteEnabled({url: currentUrl})) {
      badgeText = 'ON';
      color = 'red';
    } else if (matchUrlDomain(enabledSites, currentUrl)) {
      badgeText = 'ON-';
      color = 'orange';
    } else if (matchUrlDomain(disabledSites, currentUrl)) {
      badgeText = 'OFF';
      color = 'blue';
    } else if (matchUrlDomain(nofix_sites, currentUrl)) {
      badgeText = 'X';
      color = 'silver';
    }
    if (matchUrlDomain(gpw_no_badge_domains, currentUrl))
      badgeText = '';
    if (upstreamVersionAvailable && compareVersions(upstreamVersionAvailable, ext_version) > 0)
      badgeText = '^' + badgeText;
    let isDefaultSite = matchUrlDomain(defaultSites_domains, currentUrl);
    let isCustomSite = matchUrlDomain(customSites_domains, currentUrl);
    let isUpdatedSite = matchUrlDomain(updatedSites_domains_new, currentUrl);
    if (!isDefaultSite && (isCustomSite || isUpdatedSite)) {
      ext_api.permissions.contains({
        origins: ['*://*.' + (isCustomSite || isUpdatedSite) + '/*']
      }, function (result) {
        if (!result)
          badgeText = enabledSites.includes(isCustomSite || isUpdatedSite) ? 'C' : '';
        applyBadge(badgeText);
      });
    } else {
      if (!badgeText && matchUrlDomain(customSitesExt, currentUrl))
        badgeText = '+C';
      applyBadge(badgeText);
    }
  } else
    applyBadge(badgeText);
}

async function activeSiteSelection(toggle = false) {
  const [tab] = await ext_api.tabs.query({active: true, currentWindow: true});
  const currentUrl = tab?.url;
  if (!currentUrl || !/^https?:/.test(currentUrl))
    return {ok: false};
  await siteSettingsReady;
  await ruleUpdates;
  if (matchUrlDomain(excludedSites, currentUrl))
    return {ok: false};
  let isDefaultSite = matchUrlDomain(defaultSites_grouped_domains, currentUrl);
  if (!isDefaultSite) {
    let isDefaultSiteGroup = matchUrlDomain(defaultSites_domains, currentUrl);
    if (isDefaultSiteGroup)
      isDefaultSite = Object.keys(grouped_sites).find(key => grouped_sites[key].includes(isDefaultSiteGroup));
  }
  if (!isDefaultSite) {
    let sites_updated_domains_new = Object.values(updatedSites).filter(x => x.domain && !defaultSites_domains.includes(x.domain)).map(x => x.domain);
    let isUpdatedSite = matchUrlDomain(sites_updated_domains_new, currentUrl);
    if (!isUpdatedSite) {
      let sites_updated_group_domains_new = Object.values(updatedSites).filter(x => x.group).map(x => x.group.filter(y => !defaultSites_domains.includes(y))).flat();
      let isUpdatedSite_group = matchUrlDomain(sites_updated_group_domains_new, currentUrl);
      if (isUpdatedSite_group)
        isUpdatedSite = Object.values(updatedSites).filter(x => x.group && x.group.includes(isUpdatedSite_group)).map(x => x.domain)[0];
    }
    if (isUpdatedSite)
      isDefaultSite = isUpdatedSite;
  }
  let defaultSite_title = isDefaultSite ? Object.keys(defaultSites).find(key => defaultSites[key].domain === isDefaultSite) : '';
  let isCustomSite = matchUrlDomain(customSites_domains, currentUrl);
  let customSite_title = isCustomSite ? Object.keys(customSites).find(key => customSites[key].domain === isCustomSite || (customSites[key].group && customSites[key].group.split(',').includes(isCustomSite))) : '';
  if (isCustomSite && customSite_title && customSites[customSite_title].domain !== isCustomSite)
    isCustomSite = customSites[customSite_title].domain;
  let isCustomFlexSite = matchUrlDomain(custom_flex_domains, currentUrl);
  let isCustomFlexGroupSite = isCustomFlexSite ? Object.keys(custom_flex).find(key => custom_flex[key].includes(isCustomFlexSite)) : '';
  let customFlexSite_title = isCustomFlexGroupSite ? Object.keys(defaultSites).find(key => defaultSites[key].domain === isCustomFlexGroupSite) : '';
  const updatedSiteTitle = Object.keys(updatedSites).find(title => updatedSites[title].domain === isDefaultSite);
  const site_title = defaultSite_title || updatedSiteTitle || customSite_title || customFlexSite_title;
  let domain = isDefaultSite || isCustomSite || isCustomFlexGroupSite;
  if (domain && site_title) {
    if (!toggle)
      return {ok: true, selected: enabledSites.includes(domain)};
    return queueSiteRuleUpdate(async () => {
      const sites = {...optionSites};
      if (enabledSites.includes(domain)) {
        const title = Object.keys(sites).find(key => compareKey(key, site_title));
        if (title)
          delete sites[title];
      } else {
        sites[site_title] = domain;
      }
      const result = await applySiteConfiguration(sites, updatedSites, {sites});
      if (result.ok)
        await ext_api.tabs.reload(tab.id, {bypassCache: true}).catch(() => {});
      return result;
    });
  }
  return {ok: false};
}

async function remove_cookies_fn(domainVar, exclusions = false, tabId) {
  try {
    const cookieStores = await ext_api.cookies.getAllCookieStores();
    let targetTabId = tabId;
    if (targetTabId === undefined) {
      const tabs = await ext_api.tabs.query({active: true, currentWindow: true});
      if (!tabs?.[0] || !/^http/.test(tabs[0].url))
        return;
      targetTabId = tabs[0].id;
    }
    let storeId = '0';
    for (let store of cookieStores) {
      if (store.tabIds.includes(targetTabId))
        storeId = store.id;
    }
    storeId = storeId.toString();
    if (domainVar === 'asia.nikkei.com')
      domainVar = 'nikkei.com';
    const cookie_get_options = {domain: domainVar};
    if (storeId !== 'null')
      cookie_get_options.storeId = storeId;
    const cookies = await ext_api.cookies.getAll(cookie_get_options);
    const removals = [];
    for (let cookie of cookies) {
      if (exclusions) {
        var rc_domain = cookie.domain.replace(/^(\.?www\.|\.)/, '');
        // hold specific cookie(s) from remove_cookies domains
        if (remove_cookies_select_hold && (rc_domain in remove_cookies_select_hold) && remove_cookies_select_hold[rc_domain].includes(cookie.name)) {
          continue; // don't remove specific cookie
        }
        // drop only specific cookie(s) from remove_cookies domains
        if (remove_cookies_select_drop && (rc_domain in remove_cookies_select_drop) && !(remove_cookies_select_drop[rc_domain].includes(cookie.name))) {
          continue; // only remove specific cookie
        }
        // hold on to consent-cookie
        if (cookie.name.match(/(consent|^optanon)/i)) {
          continue;
        }
      }
      const cookieDomain = cookie.domain.replace(/^\./, '');
      const cookie_remove_options = {
        url: (cookie.secure ? "https://" : "http://") + cookieDomain + cookie.path,
        name: cookie.name
      };
      if (storeId !== 'null')
        cookie_remove_options.storeId = storeId;
      removals.push(ext_api.cookies.remove(cookie_remove_options).catch(() => {}));
    }
    await Promise.all(removals);
  } catch (error) {
    console.warn('Could not remove cookies:', error);
  }
}

async function clear_cookies() {
  const [tab] = await ext_api.tabs.query({active: true, currentWindow: true});
  if (!tab || !/^http/.test(tab.url))
    return;
  const results = await ext_api.scripting.executeScript({
    target: {tabId: tab.id},
    files: ['options/clearCookies.js']
  }).catch(() => []);
  const domain = results?.[0]?.result || urlHost(tab.url).replace(/^www\./, '');
  await siteSettingsReady.catch(() => {});
  await remove_cookies_fn(domain, true, tab.id);
  await ext_api.tabs.reload(tab.id, {bypassCache: true}).catch(() => {});
}

ext_api.runtime.onMessage.addListener(function (message, sender, sendResponse) {
  if (message.request === 'update_toolbar_icon' && sender.tab) {
    const icon = message.dark || sender.tab.incognito ? 'bypass-dark.png' : 'bypass.png';
    ext_api.action.setIcon({tabId: sender.tab.id, path: {'128': icon}}).catch(() => {});
    return;
  }
  if (message.request === 'clear_cookies' && isExtensionPage(sender, 'options/popup.html')) {
    clear_cookies().then(() => sendResponse(true), () => sendResponse(false));
    return true;
  }
  // clear cookies for domain
  if (message.request === 'clear_cookies_domain' && message.data && sender.tab) {
    siteSettingsReady.then(() => remove_cookies_fn(message.data.domain, true, sender.tab.id))
      .then(() => sendResponse(true), () => sendResponse(false));
    return true;
  }
  if (message.request === 'custom_domain' && message.data && message.data.domain && sender.tab) {
    siteSettingsReady.then(async () => {
      let custom_domain = message.data.domain;
      let group = message.data.group;
      let nofix = message.data.nofix;
      if (group) {
        if (!custom_flex_domains.includes(custom_domain)) {
          if (nofix && !nofix_groups.includes(group))
            nofix_groups.push(group);
          if (!nofix_groups.includes(group)) {
            if (custom_flex[group])
              custom_flex[group].push(custom_domain);
            else
              custom_flex[group] = [custom_domain];
            custom_flex_domains.push(custom_domain);
            if (enabledSites.includes(group)) {
              if (!enabledSites.includes(custom_domain))
                enabledSites.push(custom_domain);
              let rules = flexGroupRule(group, custom_domain);
              await saveFlexSessionState();
              if (rules) {
                return customFlexAddRules(custom_domain, rules, sender.tab.id);
              }
              return;
            } else if (disabledSites.includes(group)) {
              if (!disabledSites.includes(custom_domain))
                disabledSites.push(custom_domain);
            }
          } else if (!nofix_sites.includes(custom_domain)) {
            nofix_sites.push(custom_domain);
          }
          await saveFlexSessionState();
        }
      } else if (!custom_flex_not_domains.includes(custom_domain)) {
        custom_flex_not_domains.push(custom_domain);
        await saveFlexSessionState();
      }
    }).catch(() => {});
  }
  if (['popup_show_toggle', 'site_switch'].includes(message.request) &&
      isExtensionPage(sender, 'options/popup.html')) {
    activeSiteSelection(message.request === 'site_switch').then(sendResponse, () => sendResponse({ok: false}));
    return true;
  }
  if (message.request === 'save_custom_site_settings' &&
      isExtensionPage(sender, 'options/options_custom.html')) {
    saveCustomSiteSettings(message.sites).then(sendResponse);
    return true;
  }
  if (message.request === 'save_excluded_site_settings' &&
      isExtensionPage(sender, 'options/options_excluded.html')) {
    saveExcludedSiteSettings(message.entries).then(sendResponse);
    return true;
  }
  if (message.request === 'save_site_selection' &&
      isExtensionPage(sender, 'options/options.html')) {
    queueSiteRuleUpdate(() => {
      const sites = {...message.sites};
      for (const [title, rule] of Object.entries(customSites)) {
        if (Object.hasOwn(sites, title) && !Object.hasOwn(defaultSites, title))
          sites[title] = rule.domain;
      }
      return applySiteConfiguration(sites, updatedSites, {sites});
    }).then(sendResponse);
    return true;
  }
  if (message.request === 'check_sites_updated' && isExtensionPage(sender, 'options/options.html')) {
    check_sites_updated(true).then(sendResponse);
    return true;
  }
  if (message.request === 'clear_sites_updated' && isExtensionPage(sender, 'options/options.html')) {
    clear_sites_updated().then(sendResponse);
    return true;
  }
  if (message.request === 'check_upstream_version_when_due' &&
      isExtensionPage(sender, 'options/options.html')) {
    checkUpstreamVersionWhenDue().then(sendResponse, () => sendResponse({ok: false}));
    return true;
  }
  if (message.request === 'refreshCurrentTab' && sender.tab) {
    ext_api.tabs.reload(sender.tab.id, {bypassCache: true});
  }

  if (message.request === 'getExtFetch' && message.data && sender.tab) {
    fetchExternalData(message.data).then(async (data) => {
      await ext_api.tabs.sendMessage(sender.tab.id, {msg: 'showExtFetch', data});
      sendResponse(true);
    }).catch(() => sendResponse(false));
    return true;
  }

  if (message.request === 'getExtSrc' && message.data && sender.tab) {
    fetchArticleSource(message.data).then(async (data) => {
      await ext_api.tabs.sendMessage(sender.tab.id, {msg: 'showExtSrc', data});
      sendResponse(true);
    }).catch(() => sendResponse(false));
    return true;
  }
});

async function fetchExternalData(data) {
  data.html = '';
  const options = {};
  if (data.options?.headers)
    options.headers = data.options.headers;
  if (data.options?.method)
    options.method = data.options.method;
  if (data.options?.body)
    options.body = data.options.body;
  try {
    if (!await hasOriginAccess(data.url)) {
      console.info('Safari needs website access for ' + urlHost(data.url) + ' (enable external helper sites in Options → Opt-in).');
      return data;
    }
    const response = await fetch(data.url, options);
    if (!response.ok)
      return data;
    const html = await response.text();
    if (data.json_key) {
      try {
        const json = JSON.parse(html);
        if (json)
          data.html = getNestedKeys(json, data.json_key);
      } catch (err) {
        console.log(err);
      }
    } else {
      data.html = html;
    }
  } catch (error) {
    console.warn('Could not fetch external data:', error);
  }
  return data;
}

async function fetchArticleSource(data) {
  data.html = '';
  try {
    let url = data.url_src || data.url;
    if (!await hasOriginAccess(url)) {
      data.blocked = true;
      data.text_fail = 'BPC > Safari needs website access for ' + urlHost(url) + ' (enable external helper sites in Options → Opt-in):\r\n';
      return data;
    }
    let response = await fetch(url, {headers: data.headers});
    if (!response.ok) {
      data.blocked = true;
      return data;
    }
    let html = await response.text();
    if (data.url.startsWith('https://archive.') && url.includes('/https')) {
      const link = html.split('<div class="TEXT-BLOCK"')[1]?.split('</div>')[0].split('href="')[1]?.split('"')[0];
      if (!link)
        return data;
      if (!await hasOriginAccess(link)) {
        data.url_src = '';
        data.blocked = true;
        data.text_fail = 'BPC > Safari needs website access for ' + urlHost(link) + ' (enable external helper sites in Options → Opt-in):\r\n';
        return data;
      }
      data.url_src = link;
      response = await fetch(link, {headers: data.headers});
      if (!response.ok) {
        data.blocked = true;
        return data;
      }
      html = await response.text();
    }
    if (data.base64) {
      html = decode_utf8(atob(html));
      data.selector_source = 'body';
    }
    // MV3 uses a nonpersistent background page in Safari, with a native DOMParser.
    html = html.replace(/<script[^>]*>/g, '<!--').replace(/<\/script>/g, '-->').replace(/onclick="[^"]+"/g, '');
    const document = new DOMParser().parseFromString(html, 'text/html');
    data.html = document.querySelector(data.selector_source)?.outerHTML || '';
  } catch (error) {
    console.warn('Could not load article source:', error);
  }
  return data;
}

function filterObject(obj, filterFn, mapFn = function (val, key) {
  return [key, val];
}) {
  return Object.fromEntries(Object.entries(obj).
    filter(([key, val]) => filterFn(val, key)).map(([key, val]) => mapFn(val, key)));
}

function compareKey(firstStr, secondStr) {
  return firstStr.toLowerCase().replace(/\s\(.*\)/, '') === secondStr.toLowerCase().replace(/\s\(.*\)/, '');
}

function isSiteEnabled(details) {
  var enabledSite = matchUrlDomain(enabledSites, details.url);
  if (matchUrlDomain(excludedSites, details.url))
    return false;
  if (enabledSite in restrictions) {
    return restrictions[enabledSite].test(details.url);
  }
  return !!enabledSite;
}

function matchDomain(domains, hostname = '') {
  if (typeof domains === 'string')
    domains = [domains];
  return domains.find(domain => hostname === domain || hostname.endsWith('.' + domain)) || false;
}

function urlHost(url) {
  if (/^http/.test(url)) {
    try {
      return new URL(url).hostname;
    } catch (e) {
      console.log(`url not valid: ${url} error: ${e}`);
    }
  }
  return url;
}

function matchUrlDomain(domains, url) {
  return matchDomain(domains, urlHost(url));
}

function prepHostname(hostname) {
  return hostname.replace(/^(www|m|account|amp(\d)?|edition|eu|mobil|wap)\./, '');
}

function getParameterByName(name, url) {
  name = name.replace(/[\[\]]/g, '\\$&');
  var regex = new RegExp('[?&]' + name + '(=([^&#]*)|&|#|$)'),
  results = regex.exec(url);
  if (!results) return null;
  if (!results[2]) return '';
  return decodeURIComponent(results[2].replace(/\+/g, ' '));
}

function stripUrl(url) {
  return url.split(/[\?#]/)[0];
}

function decode_utf8(str) {
  return decodeURIComponent(escape(str));
}

function randomInt(max) {
  return Math.floor(Math.random() * Math.floor(max));
}

function randomIP(range_low = 0, range_high = 223) {
  let rndmIP = [];
  for (let n = 0; n < 4; n++) {
    if (n === 0)
      rndmIP.push(range_low + randomInt(range_high - range_low + 1));
    else
      rndmIP.push(randomInt(255) + 1);
  }
  return rndmIP.join('.');
}

function getNestedKeys(obj, key) {
  if (key in obj)
    return obj[key];
  let keys = key.split('.');
  let value = obj;
  for (let i = 0; i < keys.length; i++) {
    value = value[keys[i]];
    if (value === undefined)
      break;
  }
  return value;
}

// Refresh the current tab (http)
function refreshCurrentTab() {
  ext_api.tabs.query({
    active: true,
    currentWindow: true
  }, function (tabs) {
    if (tabs && tabs[0] && /^http/.test(tabs[0].url)) {
      if (ext_api.runtime.lastError)
        return;
      ext_api.tabs.update(tabs[0].id, {
        url: tabs[0].url
      });
    }
  });
}
