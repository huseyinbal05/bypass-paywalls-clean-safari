var ext_api = browser;

// Confirm the rule change before reporting a saved exclusion.
async function save_options() {
  const textarea = document.querySelector('#excluded_sites textarea');
  if (!textarea)
    return;
  const entries = textarea.value.split(',');
  const button = document.getElementById('save');
  const status = document.getElementById('status');
  const error = document.getElementById('error');
  button.disabled = true;
  status.textContent = 'Applying exclusions…';
  error.textContent = '';
  try {
    const result = await ext_api.runtime.sendMessage({request: 'save_excluded_site_settings', entries});
    if (!result?.ok) {
      error.textContent = result?.detail || 'Safari could not apply these exclusions.';
      status.textContent = '';
      return;
    }
    status.textContent = 'Excluded sites saved.';
    renderOptions();
  } catch {
    error.textContent = 'Could not save exclusions.';
    status.textContent = '';
  } finally {
    button.disabled = false;
  }
}

// Sort json by key in textarea
function sort_options() {
    var textareaEl = document.querySelector('#excluded_sites textarea');
    if (!textareaEl)
        return;
    var status = document.getElementById('status');
    var error = document.getElementById('error');
    if (error)
        error.textContent = '';
    var cleaned = [...new Set(
        textareaEl.value.split(',').map(x => x.trim().replace(/^www\./i, '')).filter(Boolean)
    )].sort();
    textareaEl.value = cleaned.join();
    status.textContent = cleaned.length ? 'Excluded sites sorted (not saved yet)' : '';
}

function renderOptions() {
    ext_api.storage.local.get({
        sites_excluded: []
    }, function (items) {
        var sites_excluded = items.sites_excluded;
        var sitesEl = document.getElementById('excluded_sites');
        sitesEl.innerHTML = '';
        var labelEl = document.createElement('label');
        var textareaEl = document.createElement('textarea');
        textareaEl.placeholder = 'example1.com,example2.com';
        textareaEl.value = sites_excluded.join();
        textareaEl.rows = 12;
        textareaEl.cols = 40;
        labelEl.appendChild(textareaEl);
        sitesEl.appendChild(labelEl);
    });
}

document.addEventListener('DOMContentLoaded', renderOptions);
document.getElementById('save').addEventListener('click', save_options);
document.getElementById('sort').addEventListener('click', sort_options);