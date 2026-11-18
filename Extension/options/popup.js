var ext_api = browser;
var manifestData = ext_api.runtime.getManifest();
var ext_manifest_version = manifestData.manifest_version;
var navigator_ua = navigator.userAgent;
var navigator_ua_mobile = navigator_ua.toLowerCase().includes('mobile');
var custom_switch = ((manifestData.optional_permissions && manifestData.optional_permissions.length) || (manifestData.optional_host_permissions && manifestData.optional_host_permissions.length));

// htmlviewer: clean layout
ext_api.tabs.query({
  active: true,
  currentWindow: true
}, function (tabs) {
  let tab = tabs && tabs[0];
  if (tab && ((tab.url && ((tab.url === 'about:blank' && tab.title !== 'about:blank') || tab.url.startsWith('https://codebeautify.org/htmlviewer'))))) {
    let tabId = tab.id;
    if (ext_manifest_version === 2) {
      ext_api.tabs.executeScript(tabId, {
        file: '/options/htmlviewer.js'
      }, function (res) {
        if (ext_api.runtime.lastError || res[0]) {
          return;
        }
      });
    } else if (ext_manifest_version === 3) {
      ext_api.scripting.executeScript({
        target: {tabId: tabId},
        files: ["/options/htmlviewer.js"]
      }).catch(err => false);
    }
  }
});

function renderActiveSite(status) {
  const panel = document.getElementById('active-site');
  const summary = document.getElementById('active-site-summary');
  const details = document.getElementById('active-site-details');
  if (!status?.available) {
    summary.textContent = 'Current site';
    details.textContent = 'Safari did not provide an active web page.';
    panel.hidden = false;
    return;
  }
  const {host, domain, access, excluded, selected, enabled, rules} = status;
  const state = excluded ? 'Excluded' : enabled ? 'Enabled' : selected ? 'Off for this page' : domain ? 'Disabled' : 'Unlisted';
  summary.textContent = host + ' · ' + state;
  const parts = [];
  if (access === true)
    parts.push('Safari access granted');
  else if (access === false)
    parts.push('Safari access not granted for this host');
  else
    parts.push('Safari access could not be checked');
  if (rules.registered)
    parts.push(rules.registered + (rules.registered === 1 ? ' site rule registered' : ' site rules registered'));
  if (rules.headersSkipped)
    parts.push(rules.headersSkipped + ' skipped due to unsupported headers');
  if (rules.skipped > rules.headersSkipped)
    parts.push((rules.skipped - rules.headersSkipped) + ' skipped due to URL filters or rule limits');
  if (rules.reduced)
    parts.push(rules.reduced + ' partly applied');
  details.textContent = parts.join(' · ');
  panel.hidden = false;

  const switchContainer = document.getElementById('site_switch_span');
  switchContainer.replaceChildren();
  if (!domain || excluded)
    return;
  const label = document.createElement('label');
  label.className = 'switch';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.id = 'site_switch';
  input.checked = selected;
  input.setAttribute('aria-label', 'Enable rules for this site or group');
  const slider = document.createElement('span');
  slider.className = 'slider round';
  label.append(input, slider);
  switchContainer.append(label);
  input.addEventListener('change', async () => {
    input.disabled = true;
    try {
      const result = await ext_api.runtime.sendMessage({request: 'site_switch'});
      if (!result?.ok)
        throw new Error('Could not change site selection.');
      await showActiveSite();
    } catch {
      input.checked = selected;
      details.textContent = 'Could not change site selection.';
    } finally {
      input.disabled = false;
    }
  });
}

async function showActiveSite() {
  try {
    renderActiveSite(await ext_api.runtime.sendMessage({request: 'get_active_site_status'}));
  } catch {
    renderActiveSite();
  }
}

showActiveSite();

var cookie_domain;
ext_api.tabs.query({
  active: true,
  currentWindow: true
}, function (tabs) {
  if (tabs && tabs[0] && /^http/.test(tabs[0].url)) {
    let hostname = new URL(tabs[0].url).hostname;
    cookie_domain = getCookiePermDomain(hostname);
  }
});

document.getElementById("clear_cookies").addEventListener('click', function () {
if (!cookie_domain)
  return;
if (custom_switch)
  ext_api.permissions.request({
    origins: ["*://*." + cookie_domain + "/*"]
  }, function (granted) {
    if (granted) {
      ext_api.runtime.sendMessage({
        request: 'clear_cookies'
      });
    }
  });
else
  ext_api.permissions.contains({
    origins: ["*://*." + cookie_domain + "/*"]
  }, function (result) {
    if (result) {
      ext_api.runtime.sendMessage({
        request: 'clear_cookies'
      });
    }
  });
});

function showArchiveLinks() {
  ext_api.tabs.query({
    active: true,
    currentWindow: true
  }, function (tabs) {
    if (tabs && tabs[0] && /^http/.test(tabs[0].url)) {
      let url = tabs[0].url;
      let hostname = urlHost(url);
      let url_enc = encodeURIComponent(url);
      let archive_array = {
        'Archive.today': 'https://archive.today?run=1&url=' + url_enc,
        'Google Search Tool\n(see help - troubleshooting)': 'https://search.google.com/test/rich-results?url=' + url_enc
      };
      let archive_id = document.querySelector('span#archive');
      if (archive_id) {
        archive_id.appendChild(document.createTextNode('Open tab in:'));
        for (let key in archive_array) {
          let elem_div = document.createElement('div');
          let elem = document.createElement('a');
          elem.innerText = key;
          if (!(matchDomain(['google.com'], hostname) || hostname.match(/^archive\.\w{2}$/))) {
            elem.href = archive_array[key];
            elem.title = elem.href;
            elem.target = '_blank';
            elem_div.appendChild(elem);
            archive_id.appendChild(elem_div);
          }
        }
      }
    }
  });
}
showArchiveLinks();

function matchDomain(domains, hostname = window.location.hostname) {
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

function closeButton() {
  window.close();
}

function getCookiePermDomain(hostname) {
  let domain = hostname.replace(/^(www|amp(html)?|m|wap)(\d)?\./, '');
  let domain_split = domain.split('.');
  let num = 2;
  if (domain_split.length > 2 && domain.match(/(\w){2,4}\.(\w){2}$/))
    num = 3;
  domain = domain_split.slice(-num).join('.');
  return domain;
}

function new_tab(url) {
  if (url) {
    window.close();
    ext_api.tabs.create({url: url});
    return false;
  }
}

window.setTimeout(function () {
  if (navigator_ua_mobile) {
    let ext_links = document.querySelectorAll('a[href^="https"]');
    for (let elem of ext_links)
      elem.onclick = x => new_tab(elem.href);
  }
}, 500);

document.getElementById("button-close").addEventListener('click', closeButton);
