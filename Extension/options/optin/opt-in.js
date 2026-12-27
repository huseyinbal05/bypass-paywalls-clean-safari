var ext_api = browser;
var manifestData = ext_api.runtime.getManifest();
var custom_switch = ((manifestData.optional_permissions && manifestData.optional_permissions.length) || (manifestData.optional_host_permissions && manifestData.optional_host_permissions.length));

window.addEventListener("load", function () {
    document.getElementById("button-close").addEventListener("click", async function () {
        await ext_api.storage.local.set({
            "optInShown": true,
            "customShown": true
        }).catch(() => {});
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

    document.querySelector('#custom-enable').addEventListener('click', async function () {
        custom_status.textContent = '';
        const granted = await ext_api.permissions.request({origins: ["*://*/*"]}).catch(() => false);
        if (granted) {
            custom_enabled.innerText = 'YES';
            await ext_api.storage.local.set({"customOptIn": true}).catch(() => {});
        } else {
            const hasAll = await ext_api.permissions.contains({origins: ["*://*/*"]}).catch(() => false);
            custom_enabled.innerText = hasAll ? 'YES' : 'NO';
            if (!hasAll)
                custom_status.textContent = 'Allow access to All Websites in Safari’s extension settings to enable custom sites.';
        }
        await ext_api.storage.local.set({"customShown": true}).catch(() => {});
    });

    document.querySelector('#custom-disable').addEventListener('click', async function () {
        custom_status.textContent = '';
        const hadAll = await ext_api.permissions.contains({origins: ["*://*/*"]}).catch(() => false);
        if (!hadAll) {
            custom_enabled.innerText = 'NO';
            await ext_api.storage.local.set({"customOptIn": false, "customShown": true}).catch(() => {});
            return;
        }
        const removed = await ext_api.permissions.remove({origins: ["*://*/*"]}).catch(() => false);
        if (removed) {
            custom_enabled.innerText = 'NO';
            await ext_api.storage.local.set({"customOptIn": false}).catch(() => {});
        } else {
            custom_status.textContent = 'Revoke All Websites access in Safari → Settings → Extensions if needed.';
        }
        await ext_api.storage.local.set({"customShown": true}).catch(() => {});
    });

    }// custom_switch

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
            const hasUpstreamAccess = enabled
                ? await requestUpstreamAccess().catch(() => false)
                : false;
            await ext_api.storage.local.set({optInUpdate: enabled});
            showUpdatePreference(enabled);
            if (enabled && !hasUpstreamAccess) {
                updateStatus.textContent = 'Safari update checks are enabled. Allow access to gitflic.ru in Safari’s extension settings to also check upstream releases.';
            }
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
            updateStatus.textContent = 'Click Enable or allow access to gitflic.ru in Safari’s extension settings to also check upstream releases.';
        setUpdateButtonsDisabled(false);
    }).catch(() => {
        updateStatus.textContent = 'Could not load the update preference.';
    });

    updateEnable.addEventListener('click', () => saveUpdatePreference(true));
    updateDisable.addEventListener('click', () => saveUpdatePreference(false));
});
