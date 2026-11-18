var ext_api = browser;
var manifestData = ext_api.runtime.getManifest();
var custom_switch = ((manifestData.optional_permissions && manifestData.optional_permissions.length) || (manifestData.optional_host_permissions && manifestData.optional_host_permissions.length));

window.addEventListener("load", function () {
    document.getElementById("button-close").addEventListener("click", function () {
        ext_api.storage.local.set({
            "optInShown": true,
            "customShown": true,
            "fetchShown": true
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
            }
            ext_api.storage.local.set({
                "customShown": true
            });
        });
    });

    document.querySelector('#custom-disable').addEventListener('click', function (event) {
        ext_api.permissions.remove({
            origins: ["*://*/*"]
        }, function (removed) {
            if (removed) {
                custom_enabled.innerText = 'NO';
                ext_api.storage.local.set({
                    "customOptIn": false
                });

            }
            ext_api.storage.local.set({
                "customShown": true
            });
        });
    });

    }// custom_switch

    const updateEnabled = document.getElementById('update-enabled');
    const updateCheck = document.getElementById('update-check');
    const updateStatus = document.getElementById('update-status');
    const permissionMessage = 'Allow access to gitflic.ru in Safari’s extension settings to check for updates.';

    ext_api.storage.local.get({optInUpdate: false}).then(({optInUpdate}) => {
        updateEnabled.checked = optInUpdate;
    });

    updateEnabled.addEventListener('change', async () => {
        const enabled = updateEnabled.checked;
        updateEnabled.disabled = true;
        try {
            if (enabled && !await requestUpstreamAccess()) {
                updateEnabled.checked = false;
                updateStatus.textContent = permissionMessage;
                return;
            }
            await ext_api.storage.local.set({optInUpdate: enabled});
            updateStatus.textContent = enabled ? 'Startup checks enabled.' : 'Startup checks disabled.';
        } catch (error) {
            updateEnabled.checked = !enabled;
            updateStatus.textContent = 'Could not save the update preference.';
        } finally {
            updateEnabled.disabled = false;
        }
    });

    updateCheck.addEventListener('click', async () => {
        updateCheck.disabled = true;
        try {
            if (!await requestUpstreamAccess()) {
                updateStatus.textContent = permissionMessage;
                return;
            }
            updateStatus.textContent = 'Checking for updates…';
            const result = await ext_api.runtime.sendMessage({request: 'check_upstream_version'});
            updateStatus.textContent = result?.ok
                ? (result.newerVersion ? 'Upstream version ' + result.newerVersion + ' is available.' : 'This build matches the latest upstream version.')
                : (result?.needsPermission ? permissionMessage : 'Could not check for upstream updates.');
        } catch (error) {
            updateStatus.textContent = 'Could not check for upstream updates.';
        } finally {
            updateCheck.disabled = false;
        }
    });

    var fetch_enabled = document.getElementById('fetch-enabled');
    ext_api.storage.local.get("optInFetch", function (result) {
        fetch_enabled.innerText = result.optInFetch ? 'YES' : 'NO';
    });

    document.getElementById("fetch-enable").addEventListener("click", function () {
        ext_api.storage.local.set({
            "optInFetch": true,
            "fetchShown": true
        });
        fetch_enabled.innerText = 'YES';
    });

    document.getElementById("fetch-disable").addEventListener("click", function () {
        ext_api.storage.local.set({
            "optInFetch": false,
            "fetchShown": true
        });
        fetch_enabled.innerText = 'NO';
    });


});
