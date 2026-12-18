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
