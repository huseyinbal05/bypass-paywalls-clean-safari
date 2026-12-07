function show(enabled, useSettingsInsteadOfPreferences) {
    if (useSettingsInsteadOfPreferences) {
        document.getElementsByClassName('state-on')[0].innerText = "Bypass Paywalls Clean for Safari’s extension is currently on. You can turn it off in the Extensions section of Safari Settings.";
        document.getElementsByClassName('state-off')[0].innerText = "Bypass Paywalls Clean for Safari’s extension is currently off. You can turn it on in the Extensions section of Safari Settings.";
        document.getElementsByClassName('state-unknown')[0].innerText = "You can turn on Bypass Paywalls Clean for Safari’s extension in the Extensions section of Safari Settings.";
        document.getElementsByClassName('open-preferences')[0].innerText = "Quit and Open Safari Settings…";
    }

    if (typeof enabled === "boolean") {
        document.body.classList.toggle("state-on", enabled);
        document.body.classList.toggle("state-off", !enabled);
    } else {
        document.body.classList.remove("state-on");
        document.body.classList.remove("state-off");
    }
}

window.bpcUpdateUI = function bpcUpdateUI(state) {
    if (!state || typeof state !== "object") {
        return;
    }
    const versionEl = document.querySelector(".version-info");
    const updateBtn = document.querySelector(".update-button");
    const prefsBtn = document.querySelector(".open-preferences");
    const statusEl = document.querySelector(".update-status");

    if (typeof state.version === "string" && versionEl) {
        versionEl.innerText = state.version;
    }
    if (typeof state.buttonTitle === "string" && updateBtn) {
        updateBtn.innerText = state.buttonTitle;
    }
    if (typeof state.buttonEnabled === "boolean" && updateBtn) {
        updateBtn.disabled = !state.buttonEnabled;
    }
    if (typeof state.preferencesEnabled === "boolean" && prefsBtn) {
        prefsBtn.disabled = !state.preferencesEnabled;
    }
    if (typeof state.status === "string" && statusEl) {
        statusEl.innerText = state.status;
        statusEl.hidden = state.status.length === 0;
    }
    if (typeof state.statusKind === "string" && statusEl) {
        statusEl.dataset.kind = state.statusKind;
    }
};

document.querySelector("button.open-preferences").addEventListener("click", () => {
    webkit.messageHandlers.controller.postMessage("open-preferences");
});

document.querySelector("button.update-button").addEventListener("click", () => {
    webkit.messageHandlers.controller.postMessage("update-action");
});
