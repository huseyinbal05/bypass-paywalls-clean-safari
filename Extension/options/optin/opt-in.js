var ext_api = browser;
var manifestData = ext_api.runtime.getManifest();
var custom_switch = ((manifestData.optional_permissions && manifestData.optional_permissions.length) || (manifestData.optional_host_permissions && manifestData.optional_host_permissions.length));

window.addEventListener("load", function () {
    document.getElementById("button-close").addEventListener("click", function () {
        ext_api.storage.local.set({
            "optInShown": true,
            "customShown": true
        });
        window.close();
    });

    var opt_in_enabled = document.getElementById('opt-in-enabled');
    ext_api.storage.local.get("optIn", function (result) {
        opt_in_enabled.innerText = result.optIn ? 'YES' : 'NO';
    });

    document.getElementById("optin-enable").addEventListener("click", function () {
        ext_api.storage.local.set({
            "optIn": true,
            "optInShown": true
        });
        opt_in_enabled.innerText = 'YES';
    });

    document.getElementById("optin-disable").addEventListener("click", function () {
        ext_api.storage.local.set({
            "optIn": false,
            "optInShown": true
        });
        opt_in_enabled.innerText = 'NO';
    });

    var custom_enabled = document.getElementById('custom-enabled');
    var custom_status = document.getElementById('custom-status');
    ext_api.permissions.contains({
        origins: ["*://*/*"]
    }, function (result) {
        if (result) {
            custom_enabled.innerText = 'YES';
        } else {
            custom_enabled.innerText = 'NO';
        }
    });

    if (custom_switch) {

    document.querySelector('#custom-enable').addEventListener('click', function (event) {
        custom_status.textContent = '';
        ext_api.permissions.request({
            origins: ["*://*/*"]
        }, function (granted) {
            if (granted) {
                custom_enabled.innerText = 'YES';
                ext_api.storage.local.set({
                    "customOptIn": true
                });
            } else {
                custom_enabled.innerText = 'NO';
                custom_status.textContent = 'Allow access to All Websites in Safari’s extension settings to enable custom sites.';
            }
            ext_api.storage.local.set({
                "customShown": true
            });
        });
    });

    document.querySelector('#custom-disable').addEventListener('click', function (event) {
        custom_status.textContent = '';
        ext_api.permissions.remove({
            origins: ["*://*/*"]
        }, function (removed) {
            if (removed) {
                custom_enabled.innerText = 'NO';
                ext_api.storage.local.set({
                    "customOptIn": false
                });
            } else {
                custom_status.textContent = 'Revoke All Websites access in Safari → Settings → Extensions if needed.';
            }
            ext_api.storage.local.set({
                "customShown": true
            });
        });
    });

    }// custom_switch

    const helperEnabled = document.getElementById('helper-enabled');
    const helperStatus = document.getElementById('helper-status');
    const helperEnable = document.getElementById('helper-enable');
    const helperDisable = document.getElementById('helper-disable');

    function refreshHelperAccess() {
        return ext_api.permissions.contains({origins: safariHelperOrigins}).then(granted => {
            helperEnabled.textContent = granted ? 'YES' : 'NO';
        }).catch(() => {
            helperEnabled.textContent = 'NO';
        });
    }
    refreshHelperAccess();

    helperEnable.addEventListener('click', async () => {
        helperStatus.textContent = '';
        try {
            const granted = await requestHelperOriginsAccess();
            helperEnabled.textContent = granted ? 'YES' : 'NO';
            if (!granted)
                helperStatus.textContent = 'Allow access to these helper domains (or All Websites) in Safari’s extension settings.';
        } catch {
            helperStatus.textContent = 'Could not request helper site permissions.';
        }
    });

    helperDisable.addEventListener('click', async () => {
        helperStatus.textContent = '';
        try {
            const removed = await ext_api.permissions.remove({origins: safariHelperOrigins});
            if (removed)
                helperEnabled.textContent = 'NO';
            else
                helperStatus.textContent = 'Revoke helper site access in Safari → Settings → Extensions if needed.';
        } catch {
            helperStatus.textContent = 'Revoke helper site access in Safari → Settings → Extensions if needed.';
        }
    });

    const updateEnabled = document.getElementById('update-enabled');
    const updateStatus = document.getElementById('update-status');
    const updateEnable = document.getElementById('update-enable');
    const updateDisable = document.getElementById('update-disable');

    function showUpdatePreference(enabled) {
        updateEnabled.textContent = enabled ? 'YES' : 'NO';
    }

    function setUpdateButtonsDisabled(disabled) {
        updateEnable.disabled = disabled;
        updateDisable.disabled = disabled;
    }

    async function saveUpdatePreference(enabled) {
        setUpdateButtonsDisabled(true);
        updateStatus.textContent = '';
        try {
            if (enabled && !await requestUpstreamAccess()) {
                updateStatus.textContent = 'Allow access to gitflic.ru in Safari’s extension settings to check for updates.';
                return;
            }
            await ext_api.storage.local.set({optInUpdate: enabled});
            showUpdatePreference(enabled);
        } catch {
            updateStatus.textContent = 'Could not save the update preference.';
        } finally {
            setUpdateButtonsDisabled(false);
        }
    }

    Promise.all([
        ext_api.storage.local.get({optInUpdate: true}),
        ext_api.permissions.contains({origins: ['https://gitflic.ru/*']}).catch(() => false)
    ]).then(([{optInUpdate}, hasUpstreamAccess]) => {
        showUpdatePreference(optInUpdate);
        if (optInUpdate && !hasUpstreamAccess)
            updateStatus.textContent = 'Click Enable or allow access to gitflic.ru in Safari’s extension settings to run update checks.';
        setUpdateButtonsDisabled(false);
    }).catch(() => {
        updateStatus.textContent = 'Could not load the update preference.';
    });

    updateEnable.addEventListener('click', () => saveUpdatePreference(true));
    updateDisable.addEventListener('click', () => saveUpdatePreference(false));
});
