var ext_api = browser;
var manifestData = ext_api.runtime.getManifest();
var navigator_ua = navigator.userAgent;
var navigator_ua_mobile = navigator_ua.toLowerCase().includes('mobile');
var custom_switch = ((manifestData.optional_permissions && manifestData.optional_permissions.length) || (manifestData.optional_host_permissions && manifestData.optional_host_permissions.length));

var useragent_options = ['', 'googlebot', 'bingbot', 'facebookbot'];
var referer_options = ['', 'facebook', 'google', 'twitter'];
var random_ip_options = ['', 'all', 'eu', 'private_lan'];
var add_ext_link_type_options = ['', 'archive.is', 'freedium', 'google_search_tool', 'unwall.app'];

function capitalize(str) {
  return (typeof str === 'string') ? str.charAt(0).toUpperCase() + str.slice(1) : '';
}

function sortJson(json) {
  return Object.keys(json)
  .sort().reduce(function (Obj, key) {
    Obj[key] = json[key];
    return Obj;
  }, {});
}

function filterObject(obj, filterFn, mapFn = function (val, key) {
  return [key, val];
}) {
  return Object.fromEntries(Object.entries(obj).
    filter(([key, val]) => filterFn(val, key)).map(([key, val]) => mapFn(val, key)));
}

let customSavePending = false;

async function applyCustomSettings(sites, statusId, confirmation, afterSave) {
  if (customSavePending)
    return;
  const status = document.getElementById(statusId);
  status.textContent = 'Applying custom sites…';
  customSavePending = true;
  try {
    const result = await ext_api.runtime.sendMessage({request: 'save_custom_site_settings', sites});
    if (!result?.ok) {
      status.textContent = result?.detail || (result?.rejectedDomain
        ? 'Safari rejected a network rule for ' + result.rejectedDomain + '.'
        : 'Could not apply the custom sites.');
      return;
    }
    status.textContent = confirmation;
    afterSave();
  } catch {
    status.textContent = 'Could not apply the custom sites.';
  } finally {
    customSavePending = false;
  }
}

function save_options() {
  const text = document.querySelector('#bypass_sites textarea').value;
  let sites;
  try {
    sites = text.trim() ? JSON.parse(text) : {};
  } catch {
    document.getElementById('status').textContent = 'Enter valid JSON to save custom sites.';
    return;
  }
  return applyCustomSettings(sites, 'status', 'Custom sites saved.',
    () => setTimeout(() => { location.href = 'options.html'; }, 800));
}

// Sort json by key in textarea
function sort_options() {
  var textareaEl = document.querySelector('#bypass_sites textarea');
  if (textareaEl.value.trim()) {
    try {
      var sites_custom = JSON.parse(textareaEl.value);
      var sites_custom_sorted = sortJson(sites_custom);
      textareaEl.value = JSON.stringify(sites_custom_sorted);
    } catch {
      document.getElementById('status').textContent = 'Enter valid JSON to sort custom sites.';
    }
  }
}

// Export custom sites to file
function export_options() {
  ext_api.storage.local.get({
    sites_custom: {}
  }, function (items) {
    var result = JSON.stringify(items.sites_custom);
    var a = document.createElement("a");
    var file = new Blob([result], {type: "text/plain"});
    var url = window.URL.createObjectURL(file);
    a.href = url;
    let date = new Date();
    let dateStr = new Date(date.getTime() - (date.getTimezoneOffset() * 60000)).toISOString().split("T")[0];
    a.download = 'bypass_paywalls_clean_custom_' + dateStr + '.txt';
    a.click();
    setTimeout(() => window.URL.revokeObjectURL(url), 1000);
  });
}

async function import_json(result) {
  let imported;
  try {
    imported = JSON.parse(result);
    if (!imported || typeof imported !== 'object' || Array.isArray(imported))
      throw new Error('Expected named custom site rules.');
  } catch (error) {
    document.getElementById('status').textContent = 'Could not import custom sites. ' + error.message;
    return;
  }
  const {sites_custom: saved} = await ext_api.storage.local.get({sites_custom: {}});
  const entries = new Map(Object.entries(saved));
  const remove = imported['###_remove_sites']?.cs_code;
  const removalDomains = typeof remove === 'string' ? remove.split(/,\s*/) : [];
  for (const [title, rule] of Object.entries(imported)) {
    if (!rule || typeof rule.domain !== 'string' || (rule.group && typeof rule.group !== 'string')) {
      document.getElementById('status').textContent = 'Could not import ' + title + '. Check its domain and group.';
      return;
    }
    const group = rule.group ? rule.group.split(',').map(domain => domain.trim()) : [];
    for (const [key, savedRule] of entries) {
      if (key !== title && (savedRule?.domain === rule.domain || group.includes(savedRule?.domain)))
        entries.delete(key);
    }
    entries.set(title, rule);
  }
  const sites = Object.fromEntries([...entries].filter(([, rule]) => !removalDomains.includes(rule?.domain)));
  return applyCustomSettings(sortJson(sites), 'status', 'Custom sites imported.', () => {
    importInput.value = '';
    renderOptions();
  });
}

function randomInt(max) {
  return Math.floor(Math.random() * Math.floor(max));
}

// Import custom sites from local/online
async function import_url_options(e, online) {
  const status = document.getElementById('status');
  const url = online
    ? 'https://gitflic.ru/project/magnolia1234/bpc_updates/blob/raw?file=sites_custom.json'
    : ext_api.runtime.getURL('custom/sites_custom.json');
  try {
    if (online && !await requestUpstreamAccess()) {
      status.textContent = 'Allow access to gitflic.ru in Safari’s extension settings to import online custom sites.';
      return;
    }
    const response = await fetch(url, online ? {credentials: 'omit', signal: AbortSignal.timeout(15000)} : undefined);
    if (!response.ok)
      throw new Error('HTTP ' + response.status);
    const result = await response.text();
    return import_json(result);
  } catch {
    status.textContent = online
      ? 'Could not download online custom sites.'
      : 'Could not load the bundled custom sites.';
  }
}

// Import custom sites from file
function import_options(e) {
  var files = e.target.files;
  if (!files || !files.length)
    return;
  var reader = new FileReader();
  reader.onload = _imp;
  reader.readAsText(files[0]);
}

function _imp() {
  var result = this.result;
  import_json(result);
}

// Add custom site to ext_api.storage
function add_options() {
  var inputEls = document.querySelectorAll('#add_site input, #add_site select, #add_site textarea');
  var sites_custom = {};
  var rawTitle = '';
  
  for (let elem of inputEls) {
    if (elem.dataset.key === 'title') {
      rawTitle = elem.value.trim();
      var title = capitalize(rawTitle);
      if (!title)
        break;
      sites_custom[title] = {};
    } else {
      if (elem.dataset.value) {
        if (elem.checked)
          sites_custom[title][elem.dataset.key] = parseInt(elem.dataset.value);
      } else if (elem.value) {
        if (['block_host_perm_add', 'group'].includes(elem.dataset.key))
          elem.value = elem.value.replace(/\s+/g, '').replace(/,{2,}/g, ',').replace(/(^|,)www\./gi, '$1').replace(/,$/, '');
        sites_custom[title][elem.dataset.key] = elem.value;
      }
    }
  }
  
  if (title && sites_custom[title]['domain']) {
    sites_custom[title]['domain'] = sites_custom[title]['domain'].trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/$/, '').replace(/^(www|amp(html)?|m|wap)(\d)?\./, '');
  }
  if (!title || !sites_custom[title]?.domain) {
    document.getElementById('status_add').textContent = 'Enter both a site title and domain to add a custom site.';
    return;
  }
  ext_api.storage.local.get({sites_custom: {}}).then(({sites_custom: saved}) => {
    const existingKey = Object.hasOwn(saved, rawTitle) ? rawTitle : title;
    const entry = sites_custom[title];
    return applyCustomSettings({...saved, [existingKey]: entry}, 'status_add', 'Site added.', renderOptions);
  });
}

async function delete_options() {
  const title = document.querySelector('#custom_sites select').value;
  if (!title)
    return;
  const {sites_custom: saved} = await ext_api.storage.local.get({sites_custom: {}});
  delete saved[title];
  return applyCustomSettings(saved, 'status_delete', 'Site deleted.', renderOptions);
}

async function delete_default_options() {
  const {sites_custom: saved} = await ext_api.storage.local.get({sites_custom: {}});
  const sites = filterObject(saved, rule => !defaultSites_domains.includes(rule?.domain));
  return applyCustomSettings(sites, 'status_delete', 'Default sites deleted.', renderOptions);
}

// Edit custom site (copy to add)
function edit_options() {
  var selectEl = document.querySelector('#custom_sites select');
  var sites_custom = {};
  var title = selectEl.value;
  if (!title)
    return false;
  
  // copy site to add-fields
  ext_api.storage.local.get({
    sites_custom: {}
  }, function (items) {
    sites_custom = items.sites_custom;
    var edit_site = sites_custom?.[title];
    if (!edit_site || typeof edit_site !== 'object')
      return;
    document.querySelector('input[data-key="title"]').value = title;
    document.querySelector('input[data-key="domain"]').value = edit_site.domain || '';
    document.querySelector('textarea[data-key="group"]').value = edit_site.group || '';
    document.querySelector('input[data-key="allow_cookies"]').checked = (edit_site.allow_cookies > 0);
    document.querySelector('input[data-key="remove_cookies"]').checked = (edit_site.remove_cookies > 0);
    document.querySelector('input[data-key="remove_cookies_select_drop"]').value = edit_site.remove_cookies_select_drop || '';
    document.querySelector('input[data-key="cs_clear_lclstrg"]').checked = (edit_site.cs_clear_lclstrg > 0);
    document.querySelector('select[data-key="useragent"]').selectedIndex = Math.max(0, useragent_options.indexOf(edit_site.useragent || ''));
    document.querySelector('textarea[data-key="useragent_custom"]').value = edit_site.useragent_custom || '';
    document.querySelector('select[data-key="referer"]').selectedIndex = Math.max(0, referer_options.indexOf(edit_site.referer || ''));
    document.querySelector('textarea[data-key="referer_custom"]').value = edit_site.referer_custom || '';
    document.querySelector('select[data-key="random_ip"]').selectedIndex = Math.max(0, random_ip_options.indexOf(edit_site.random_ip || ''));
    document.querySelector('input[data-key="block_js"]').checked = (edit_site.block_js > 0);
    document.querySelector('input[data-key="block_js_ext"]').checked = (edit_site.block_js_ext > 0);
    document.querySelector('input[data-key="block_js_inline"]').value = edit_site.block_js_inline || '';
    document.querySelector('input[data-key="block_regex"]').value = edit_site.block_regex || '';
    document.querySelector('input[data-key="block_regex_ignore_default"]').checked = (edit_site.block_regex_ignore_default > 0);
    document.querySelector('input[data-key="block_host_perm_add"]').value = edit_site.block_host_perm_add || '';
    document.querySelector('input[data-key="amp_unhide"]').checked = (edit_site.amp_unhide > 0);
    document.querySelector('input[data-key="amp_redirect"]').value = edit_site.amp_redirect || '';
    document.querySelector('input[data-key="ld_json"]').value = edit_site.ld_json || '';
    document.querySelector('input[data-key="ld_json_next"]').value = edit_site.ld_json_next || '';
    document.querySelector('input[data-key="ld_json_source"]').value = edit_site.ld_json_source || '';
    document.querySelector('input[data-key="ld_json_url"]').value = edit_site.ld_json_url || '';
    document.querySelector('input[data-key="ld_archive_is"]').value = edit_site.ld_archive_is || '';
    document.querySelector('input[data-key="ld_audio"]').value = edit_site.ld_audio || '';
    document.querySelector('input[data-key="nofix_msg"]').value = edit_site.nofix_msg || '';
    document.querySelector('input[data-key="add_ext_link"]').value = edit_site.add_ext_link || '';
    document.querySelector('select[data-key="add_ext_link_type"]').selectedIndex = Math.max(0, add_ext_link_type_options.indexOf(edit_site.add_ext_link_type || ''));
    document.querySelector('input[data-key="cs_block"]').checked = (edit_site.cs_block > 0);
    document.querySelector('textarea[data-key="cs_code"]').value = typeof edit_site.cs_code === 'string'
      ? edit_site.cs_code
      : (edit_site.cs_code ? JSON.stringify(edit_site.cs_code) : '');
  });
}

function compareCustomVersions(left, right) {
  const a = String(left || '').split(/[._]/).map(Number);
  const b = String(right || '').split(/[._]/).map(Number);
  if (a.some(Number.isNaN) || b.some(Number.isNaN))
    return 0;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] || 0) - (b[i] || 0);
    if (diff)
      return Math.sign(diff);
  }
  return 0;
}

// request permissions for custom sites (in list only)
async function request_permissions() {
  const statusDelete = document.getElementById('status_delete');
  if (statusDelete)
    statusDelete.textContent = '';
  if (!perm_origins?.length) {
    if (statusDelete)
      statusDelete.textContent = 'No custom or updated domains require extra permissions.';
    return;
  }
  var perm_custom = document.getElementById('perm-custom');
  const granted = await ext_api.permissions.request({origins: perm_origins}).catch(() => false);
  if (granted) {
    perm_custom.innerText = 'YES';
    return;
  }
  const hasAll = await ext_api.permissions.contains({origins: perm_origins}).catch(() => false);
  perm_custom.innerText = hasAll ? 'YES' : 'NO';
  if (!hasAll && statusDelete)
    statusDelete.textContent = 'Allow access in Safari’s extension settings to grant these permissions.';
}

// remove permissions for custom sites
async function remove_permissions() {
  const statusDelete = document.getElementById('status_delete');
  if (statusDelete)
    statusDelete.textContent = '';
  if (!perm_origins?.length) {
    if (statusDelete)
      statusDelete.textContent = 'No custom or updated domains have extra permissions.';
    return;
  }
  var perm_custom = document.getElementById('perm-custom');
  const removed = await ext_api.permissions.remove({origins: perm_origins}).catch(() => false);
  if (removed) {
    perm_custom.innerText = 'NO';
  } else if (statusDelete) {
    statusDelete.textContent = 'Revoke permissions in Safari → Settings → Extensions if needed.';
  }
}

var perm_origins;
// Restores checkbox input states using the preferences stored in ext_api.storage.
function renderOptions() {
  var custom_update = document.getElementById('custom-update');
  if (custom_update)
    custom_update.textContent = '';
  ext_api.storage.local.get({
    sites_custom: {},
    sites_updated: {},
    sites_custom_upd_version: ''
  }, function (items) {
    var rawSitesCustom = (items.sites_custom && typeof items.sites_custom === 'object' && !Array.isArray(items.sites_custom))
      ? items.sites_custom
      : {};
    var sites_custom = sortJson(rawSitesCustom);
    // Render the raw JSON editor before inspecting entries so broken JSON can always be edited.
    var sitesEl = document.getElementById('bypass_sites');
    sitesEl.innerHTML = '';
    var labelEl = document.createElement('label');
    var textareaEl = document.createElement('textarea');
    textareaEl.value = JSON.stringify(sites_custom);
    textareaEl.rows = 12;
    textareaEl.cols = 40;
    labelEl.appendChild(textareaEl);
    sitesEl.appendChild(labelEl);

    var sites_custom_domains_new = Object.values(sites_custom).filter(x => x && typeof x === 'object' && typeof x.domain === 'string' && !defaultSites_domains.includes(x.domain)).map(x => typeof x.group === 'string' ? x.group.split(',').filter(x => x).map(x => x.trim()) : x.domain).flat();
    var sites_custom_perm_domains_new = Object.values(sites_custom).filter(x => x && typeof x === 'object' && typeof x.block_host_perm_add === 'string').map(x => x.block_host_perm_add.split(',').filter(x => x).map(x => x.trim())).flat();
    var sites_updated = filterObject(items.sites_updated || {}, function (val, key) {
      return val && typeof val === 'object' && !val.nofix;
    });
    var sites_updated_domains_new = Object.values(sites_updated).filter(x => (typeof x.domain === 'string' && !defaultSites_domains.includes(x.domain)) || Array.isArray(x.group)).map(x => Array.isArray(x.group) ? x.group.filter(y => typeof y === 'string' && !defaultSites_domains.includes(y)) : x.domain).flat();
    var sites_updated_perm_domains_new = Object.values(sites_updated).filter(x => typeof x.block_host_perm_add === 'string').map(x => x.block_host_perm_add.split(',').filter(x => x).map(x => x.trim())).flat();
    
    // add site
    var add_sitesEl = document.getElementById('add_site');
    add_sitesEl.innerHTML = '';
    var inputEl;
    var add_checkboxes = {
      'title': 0,
      'domain': 0,
      'group': 0,
      'allow_cookies': 1,
      'remove_cookies': 1,
      'remove_cookies_select_drop': 0,
      'cs_clear_lclstrg (clear localStorage)': 1,
      'useragent': 0,
      'useragent_custom': 0,
      'referer': 0,
      'referer_custom': 0,
      'random_ip': 0,
      'block_js (domain)': 1,
      'block_js_ext': 1,
      'block_js_inline': 0,
      'block_regex (add to default)': 0,
      'block_regex_ignore_default': 1,
      'block_host_perm_add': 0,
      'amp_unhide': 1,
      'amp_redirect': 0,
      'ld_json': 0,
      'ld_json_next': 0,
      'ld_json_source': 0,
      'ld_json_url': 0,
      'ld_archive_is': 0,
      'ld_audio': 0,
      'nofix_msg': 0,
      'add_ext_link': 0,
      'add_ext_link_type': 0,
      'cs_block (no default cs)': 1,
      'cs_code': 0,
    };
    var add_options = {
      useragent: useragent_options,
      referer: referer_options,
      random_ip: random_ip_options,
      add_ext_link_type: add_ext_link_type_options
    };
    for (var key in add_checkboxes) {
      if (add_checkboxes[key]) {
        inputEl = document.createElement('input');
        inputEl.type = 'checkbox';
        inputEl.dataset.value = 1;
      } else {
        if (add_options[key]) {
          inputEl = document.createElement('select');
          for (let elem of add_options[key]) {
            let option = document.createElement("option");
            option.value = elem;
            option.text = elem;
            inputEl.appendChild(option);
          }
        } else {
          if (!['cs_code', 'group', 'referer_custom', 'useragent_custom'].includes(key)) {
            inputEl = document.createElement('input');
            inputEl.size = 35;
          } else {
            inputEl = document.createElement('textarea');
            inputEl.rows = 5;
            inputEl.cols = 35;
          }
          let placeholders = {
            title: 'Example',
            domain: 'example.com',
            group: 'example1.com,example2.com',
            remove_cookies_select_drop: 'cookie1,cookie2',
            block_js_inline: '\\.example\\.com\\/article\\/',
            block_regex: '\\.example\\.com\\/js\\/',
            block_host_perm_add: 'example1.com,example2.com',
            amp_redirect: 'div.paywall|amp_url',
            ld_json: 'div.paywall|div.article',
            ld_json_next: 'div.paywall|div.article',
            ld_json_source: 'div.paywall|div.article|filter|json_key',
            ld_json_url: 'div.paywall|div.article',
            ld_archive_is: 'div.paywall|div.art|div.art_src|div.art_link',
            ld_audio: 'div.paywall|div.audio',
            nofix_msg: 'div.paywall|div.article',
            add_ext_link: 'div.paywall|div.article',
            cs_code: 'for dev: check imported examples',
          };
          if (placeholders[key])
            inputEl.placeholder = placeholders[key];
        }
      }
      labelEl = document.createElement('label');
      labelEl.style = 'margin: 2px 0px;';
      inputEl.dataset.key = key.split(' (')[0];
      labelEl.appendChild(inputEl);
      labelEl.appendChild(document.createTextNode(' ' + key));
      add_sitesEl.appendChild(labelEl);
    }
    
    // list of custom sites
    var custom_sitesEl = document.getElementById('custom_sites');
    custom_sitesEl.innerHTML = '';
    labelEl = document.createElement('label');
    var selectEl = document.createElement('select');
    selectEl.id = 'sites';
    selectEl.size = 6;
    var optionEl;
    
    for (let key in sites_custom) {
      let rule = sites_custom[key];
      if (!rule || typeof rule !== 'object')
        continue;
      optionEl = document.createElement('option');
      let domain = typeof rule['domain'] === 'string' ? rule['domain'] : '';
      let isDefaultSite = defaultSites_domains.includes(domain);
      optionEl.text = isDefaultSite ? '*' : '';
      optionEl.text += key;
      if (!navigator_ua_mobile) {
        optionEl.text += ': ' + (domain || '(invalid)') +
        (rule['allow_cookies'] > 0 ? ' | allow_cookies' : '') +
        (rule['remove_cookies'] > 0 ? ' | remove_cookies' : '') +
        (rule['remove_cookies_select_drop'] ? ' | remove_cookies_select_drop' : '') +
        (rule['cs_clear_lclstrg'] > 0 ? ' | cs_clear_lclstrg' : '') +
        (rule['useragent'] ? ' | useragent: ' + rule['useragent'] : '') +
        (rule['useragent_custom'] ? ' | useragent_custom' : '') +
        (rule['googlebot'] > 0 ? ' | googlebot' : '') +
        (rule['referer'] ? ' | referer: ' + rule['referer'] : '') +
        (rule['referer_custom'] ? ' | referer_custom' : '') +
        (rule['random_ip'] ? ' | random_ip: ' + rule['random_ip'] : '') +
        ((rule['block_js'] > 0) ? ' | block_js' : '') +
        ((rule['block_js_ext'] > 0) ? ' | block_js_ext' : '') +
        (rule['block_js_inline'] ? ' | block_js_inline' : '') +
        (rule['block_regex'] ? ' | block_regex' : '') +
        (rule['amp_unhide'] > 0 ? ' | amp_unhide' : '') +
        (rule['amp_redirect'] ? ' | amp_redirect' : '') +
        (rule['ld_json'] ? ' | ld_json' : '') +
        (rule['ld_json_next'] ? ' | ld_json_next' : '') +
        (rule['ld_json_source'] ? ' | ld_json_source' : '') +
        (rule['ld_json_url'] ? ' | ld_json_url' : '') +
        (rule['ld_archive_is'] ? ' | ld_archive_is' : '') +
        (rule['ld_audio'] ? ' | ld_audio' : '') +
        (rule['add_ext_link'] && rule['add_ext_link_type'] ? ' | add_ext_link' : '') +
        (rule['cs_code'] ? ' | cs_code' : '');
      }
      optionEl.value = key;
      selectEl.add(optionEl);
    }
    labelEl.appendChild(selectEl);
    custom_sitesEl.appendChild(labelEl);
    
    if (sites_updated_domains_new.length > 0) {
      labelEl = document.createElement('p');
      labelEl.appendChild(document.createElement('label'));
      labelEl.appendChild(document.createTextNode('Updated sites: ' + sites_updated_domains_new.concat(sites_updated_perm_domains_new).join(', ')));
      custom_sitesEl.appendChild(labelEl);
    }
    
    perm_origins = [...new Set(sites_custom_domains_new.concat(sites_updated_domains_new, sites_custom_perm_domains_new, sites_updated_perm_domains_new)
      .filter(x => typeof x === 'string' && !x.includes('###') && /^[a-z0-9_.-]+$/i.test(x)))]
      .map(x => '*://*.' + x + '/*');
    var perm_custom = document.getElementById('perm-custom');
    if (!perm_origins.length) {
      perm_custom.innerText = 'YES';
    } else {
      ext_api.permissions.contains({
        origins: perm_origins
      }, function (result) {
        if (result) {
          perm_custom.innerText = 'YES';
        } else {
          perm_custom.innerText = 'NO';
        }
      });
    }

    var sites_custom_upd_version = items.sites_custom_upd_version;
    if (typeof sites_custom['###_remove_sites']?.cs_code === 'string') {
      let custom_version = '';
      let match = sites_custom['###_remove_sites'].cs_code.split(/,\s*/).filter(x => x.match(/^###_custom_/));
      if (match.length)
        custom_version = match[0].replace('###_custom_', '');
      if (custom_version && sites_custom_upd_version && compareCustomVersions(custom_version, sites_custom_upd_version) < 0) {
        if (custom_update) {
          custom_update.style = 'font-weight: bold; color: red; margin: 20px 0px;';
          custom_update.innerText = 'Custom sites updated (import from local/online)!\r\n';
        }
      }
    }
  });
  
  var custom_enabled = document.getElementById('custom-enabled');
  ext_api.permissions.contains({
    origins: ["*://*/*"]
  }, function (result) {
    if (result) {
      custom_enabled.innerText = 'YES';
    } else {
      custom_enabled.innerText = 'NO';
    }
  });
}

function handleSearch() {
  let search = document.getElementById('search').value.toLowerCase().replace('www.', '');
  let listItems = document.querySelectorAll('select#sites > option');
  ext_api.storage.local.get({
    sites_custom: {}
  }, function (items) {
    let sites_custom = items.sites_custom || {};
    let grouped_sites = filterObject(sites_custom, function (val, key) {
      return val && typeof val.domain === 'string' && typeof val.group === 'string';
    }, function (val, key) {
      return [val.domain, val.group.split(',').map(x => x.trim())];
    });
    for (let item of listItems) {
      let rule = sites_custom[item.value];
      let itemDomain = typeof rule?.domain === 'string' ? rule.domain : '';
      let itemText = item.value.toLowerCase();
      let itemGroup = itemDomain ? grouped_sites[itemDomain] : '';
      let groupMatched = Array.isArray(itemGroup) && itemGroup.some(domain => domain.includes(search));
      if (itemText.includes(search) || itemDomain.includes(search) || groupMatched)
        item.style.display = 'block';
      else
        item.style.display = 'none';
    }
  });
}

document.addEventListener('DOMContentLoaded', renderOptions);
document.getElementById('save').addEventListener('click', save_options);
document.getElementById('sort').addEventListener('click', sort_options);
document.getElementById('export').addEventListener('click', export_options);
document.getElementById('import').onclick = function () {importInput.click()}
document.getElementById('importInput').addEventListener("change", import_options, false);
document.getElementById('import_local').addEventListener('click', e => import_url_options(e, false));
document.getElementById('import_online').addEventListener('click', e => import_url_options(e, true));
document.getElementById('add').addEventListener('click', add_options);
document.getElementById('delete').addEventListener('click', delete_options);
document.getElementById('delete_default').addEventListener('click', delete_default_options);
document.getElementById('edit').addEventListener('click', edit_options);
document.getElementById('search').addEventListener('input', handleSearch);
if (custom_switch) {
  document.getElementById('perm_request').addEventListener('click', request_permissions);
  document.getElementById('perm_remove').addEventListener('click', remove_permissions);
}
