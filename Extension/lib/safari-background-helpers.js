'use strict';

const SAFARI_UPDATE_METADATA_URL =
  'https://raw.githubusercontent.com/huseyinbal05/bypass-paywalls-clean-safari/main/update-metadata.json';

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
      if (typeof writeSessionState === 'function')
        await writeSessionState({safariUnsupportedRequestHeaders: [...unsupportedRequestHeaders]});
      console.info('Safari rejected the request header ' + header + '.');
    }
  }
}

async function fetchSafariRepoVersion(fetchImpl = fetch) {
  try {
    const options = {credentials: 'omit', cache: 'no-store'};
    if (typeof AbortSignal?.timeout === 'function')
      options.signal = AbortSignal.timeout(15000);
    const response = await fetchImpl(SAFARI_UPDATE_METADATA_URL, options);
    if (!response.ok)
      return '';
    const metadata = await response.json();
    const version = metadata?.version;
    return typeof version === 'string' && /^\d+(?:\.\d+){0,3}$/.test(version) ? version : '';
  } catch {
    return '';
  }
}

const earlySiteScriptId = 'early-site-script';
const earlySiteScriptFile = 'contentScript_once_var.js';
let earlyScriptMatches;

function getEarlySiteDomains() {
  const base = typeof set_var_sites !== 'undefined' && Array.isArray(set_var_sites) ? set_var_sites : [];
  const arena = typeof grouped_sites !== 'undefined' && Array.isArray(grouped_sites['###_za_arena'])
    ? grouped_sites['###_za_arena']
    : [];
  return Array.from(new Set(base.concat(arena)));
}

async function syncEarlySiteScript() {
  const earlySiteDomains = getEarlySiteDomains();
  const domains = earlySiteDomains.filter(domain =>
    enabledSites.includes(domain) && !matchDomain(excludedSites, domain));
  const pattern = domain => '*://*.' + domain + '/*';
  const matches = domains.map(pattern).sort();
  const excludeMatches = excludedSites.filter(domain => matchDomain(domains, domain)).map(pattern).sort();
  const scripting = ext_api.scripting;
  try {
    const registered = await scripting.getRegisteredContentScripts();
    const staleIds = registered.map(script => script.id).filter(id => id !== earlySiteScriptId);
    if (staleIds.length)
      await scripting.unregisterContentScripts({ids: staleIds});
    const current = registered.find(script => script.id === earlySiteScriptId);
    earlyScriptMatches = current?.matches ? [...current.matches] : [];
    const scriptSpec = {
      id: earlySiteScriptId,
      matches,
      js: [earlySiteScriptFile],
      runAt: 'document_start',
      world: 'MAIN',
      persistAcrossSessions: true
    };
    if (excludeMatches.length)
      scriptSpec.excludeMatches = excludeMatches;
    if (current && !matches.length) {
      await scripting.unregisterContentScripts({ids: [earlySiteScriptId]});
      earlyScriptMatches = [];
    } else if (!current && matches.length) {
      await scripting.registerContentScripts([scriptSpec]);
    } else if (current && (
      [...(current.matches ?? [])].sort().join() !== matches.join() ||
      [...(current.excludeMatches ?? [])].sort().join() !== excludeMatches.join() ||
      current.world !== 'MAIN' ||
      current.runAt !== 'document_start' ||
      (current.js ?? []).join() !== earlySiteScriptFile
    )) {
      if (!excludeMatches.length && current.excludeMatches?.length) {
        await scripting.unregisterContentScripts({ids: [earlySiteScriptId]});
        earlyScriptMatches = [];
        await scripting.registerContentScripts([scriptSpec]);
      } else {
        const update = excludeMatches.length
          ? {id: earlySiteScriptId, matches, excludeMatches}
          : {id: earlySiteScriptId, matches};
        await scripting.updateContentScripts([update]);
      }
    }
    earlyScriptMatches = matches;
  } catch (error) {
    console.warn('Could not register the early Safari site script:', error);
    if (earlyScriptMatches?.length) {
      try {
        await scripting.unregisterContentScripts({ids: [earlySiteScriptId]});
      } catch (unregisterError) {
        console.warn('Could not clear the previous early Safari site script:', unregisterError);
      }
    }
    earlyScriptMatches = [];
  }
}

function runEarlySiteScriptFallback(tab) {
  const domain = matchUrlDomain(getEarlySiteDomains(), tab.url);
  if (earlyScriptMatches && domain && enabledSites.includes(domain) && isSiteEnabled(tab) &&
      !earlyScriptMatches.includes('*://*.' + domain + '/*')) {
    ext_api.scripting.executeScript({
      target: {tabId: tab.id}, files: [earlySiteScriptFile], world: 'MAIN'
    }).catch(() => {});
  }
}
