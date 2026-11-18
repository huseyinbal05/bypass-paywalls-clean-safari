'use strict';

function normalizeSiteDomain(value) {
  if (typeof value !== 'string')
    throw new Error('Enter a domain name.');
  const input = value.trim().replace(/^https?:\/\//i, '').replace(/\/$/, '');
  if (!input || /[/?#@%:\s\\]/.test(input))
    throw new Error('Enter a domain name only.');
  let hostname;
  try {
    hostname = new URL('https://' + input).hostname.replace(/\.$/, '');
  } catch {
    throw new Error('Enter a valid domain name.');
  }
  if (hostname.length > 253 || !hostname.split('.').every(label =>
    /^[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?$/.test(label)))
    throw new Error('Enter a valid domain name.');
  return hostname;
}

function parseExcludedSites(entries, onInvalid = invalid => { throw new Error(invalid); }) {
  if (!Array.isArray(entries))
    throw new Error('Enter a list of excluded domains.');
  const domains = new Set();
  for (const entry of entries) {
    if (typeof entry === 'string' && !entry.trim())
      continue;
    try {
      domains.add(normalizeSiteDomain(entry).replace(/^www\./, ''));
    } catch (error) {
      onInvalid(String(entry) + ' — ' + error.message);
    }
  }
  return [...domains];
}

function prep_regex_str(str, domain = '') {
  if (domain)
    str = str.replace(/{domain}/g, domain.replace(/\./g, '\\.'));
  return str.replace(/^\//, '').replace(/\/\//g, '/').replace(/([^\\])\/$/, "$1")
}

function parseCustomSites(entries, onInvalid = invalid => { throw new Error(invalid); }) {
  if (!entries || typeof entries !== 'object' || Array.isArray(entries))
    throw new Error('Custom sites must be a list of named rules.');

  const sites = [];
  for (const [title, entry] of Object.entries(entries)) {
    try {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry))
        throw new Error('Expected a site rule.');
      if (entry.add_ext_link && !entry.add_ext_link_type)
        continue;
      const marker = typeof entry.domain === 'string' && /^###(?:_[\w-]+)?$/.test(entry.domain);
      const rule = {...entry, domain: marker ? entry.domain : normalizeSiteDomain(entry.domain)};
      for (const key of ['group', 'block_host_perm_add']) {
        if (rule[key])
          rule[key] = rule[key].split(',').filter(domain => domain.trim()).map(normalizeSiteDomain).join(',');
      }
      if (rule.excluded_domains) {
        if (!Array.isArray(rule.excluded_domains))
          throw new Error('Excluded domains must be a list.');
        rule.excluded_domains = rule.excluded_domains.map(normalizeSiteDomain);
      }
      for (const key of ['block_regex', 'block_regex_general', 'block_js_inline', 'headers_filter']) {
        if (Object.hasOwn(rule, key) && rule[key] !== '')
          new RegExp(prep_regex_str(rule[key], rule.domain));
      }
      sites.push([title, rule]);
    } catch (error) {
      onInvalid(title + ' — ' + error.message, title);
    }
  }
  return Object.fromEntries(sites);
}

function sameSiteSetting(first, second) {
  if (first === second)
    return true;
  if (!first || !second || typeof first !== 'object' || typeof second !== 'object' ||
      Array.isArray(first) !== Array.isArray(second))
    return false;
  const keys = Object.keys(first);
  return keys.length === Object.keys(second).length &&
    keys.every(key => Object.hasOwn(second, key) && sameSiteSetting(first[key], second[key]));
}
