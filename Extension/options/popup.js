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

async function showSiteToggle() {
  let site;
  try {
    site = await ext_api.runtime.sendMessage({request: 'popup_show_toggle'});
  } catch {
    return;
  }
  if (!site?.ok)
    return;

  const label = document.createElement('label');
  label.className = 'switch';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.id = 'site_switch';
  input.checked = site.selected;
  input.setAttribute('aria-label', 'Enable rules for this site or group');
  const slider = document.createElement('span');
  slider.className = 'slider round';
  label.append(input, slider);
  document.getElementById('site_switch_span').append(label);

  const error = document.getElementById('site-switch-error');
  input.addEventListener('change', async () => {
    const requested = input.checked;
    input.disabled = true;
    error.textContent = '';
    try {
      const result = await ext_api.runtime.sendMessage({request: 'site_switch'});
      if (!result?.ok)
        throw new Error(result?.detail || 'Could not change site selection.');
    } catch (failure) {
      input.checked = !requested;
      error.textContent = failure?.message || 'Could not change site selection.';
    } finally {
      input.disabled = false;
    }
  });
}

showSiteToggle();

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

async function getActiveCookieDomain() {
  if (cookie_domain)
    return cookie_domain;
  const tabs = await ext_api.tabs.query({active: true, currentWindow: true}).catch(() => []);
  if (tabs && tabs[0] && /^http/.test(tabs[0].url)) {
    cookie_domain = getCookiePermDomain(new URL(tabs[0].url).hostname);
    return cookie_domain;
  }
  return '';
}

document.getElementById("clear_cookies").addEventListener('click', async function () {
  const domain = await getActiveCookieDomain();
  const error = document.getElementById('site-switch-error');
  if (error)
    error.textContent = '';
  if (!domain)
    return;
  const origin = "*://*." + domain + "/*";
  const granted = custom_switch
    ? await ext_api.permissions.request({origins: [origin]}).catch(() => false)
    : await ext_api.permissions.contains({origins: [origin]}).catch(() => false);
  if (!granted) {
    if (error)
      error.textContent = 'Allow access to ' + domain + ' in Safari’s extension settings to clear its cookies.';
    return;
  }
  await ext_api.runtime.sendMessage({request: 'clear_cookies'}).catch(() => {});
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
