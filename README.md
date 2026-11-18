# Bypass Paywalls Clean for Safari

This macOS Safari Web Extension ports version **4.4.9.6** of [Bypass Paywalls Clean for Chrome](https://gitflic.ru/project/magnolia1234/bypass-paywalls-chrome-clean). The extension files are in [Extension](Extension/). The original [MIT license](Extension/LICENSE) applies.

## Install temporarily

1. In Safari, open **Settings → Advanced** and turn on **Show features for web developers**.
2. Open **Settings → Developer → Add Temporary Extension** and select the `Extension` folder.
3. Open a site you want to use with the extension. Click its toolbar icon and grant access to that site if prompted.
4. Use **Options** in the toolbar popup to enable or exclude sites. Use **Options → Opt-in** to allow external article requests if you want features that send the article URL to a third-party service.

Safari removes temporary extensions after 24 hours or when it quits. [Apple’s installation guide](https://developer.apple.com/documentation/safariservices/building-and-testing-a-safari-web-extension)

## Build the macOS app

With Xcode installed, run `./script/build_and_run.sh --build-only`. The script uses Apple's Safari Web Extension Packager and creates `build/Bypass Paywalls Clean for Safari.zip`. Expand it locally, then open the app. In Safari, turn on **Settings → Developer → Allow unsigned extensions**, then enable the extension under **Settings → Extensions**. Safari may require you to re-enable unsigned extensions after a restart. Run `./script/build_and_run.sh` to build and launch a local copy directly. [Apple’s packaging guide](https://developer.apple.com/documentation/safariservices/packaging-a-web-extension-for-safari)

## Compatibility

- Safari applies the bundled site rules when you grant website access. WebKit rejects some upstream rule expressions and arbitrary request headers. Safari also lacks Chrome’s immediate script-injection option. These differences can affect individual sites. [Apple’s network rules documentation](https://developer.apple.com/documentation/safariservices/blocking-content-with-your-safari-web-extension) · [WebKit header limitation](https://bugs.webkit.org/show_bug.cgi?id=290922) · [Apple’s script compatibility notes](https://developer.apple.com/documentation/safariservices/assessing-your-safari-web-extension-s-browser-compatibility)
- The same translator handles bundled, custom, and upstream blocking rules. It splits unquantified regex alternatives when Safari accepts every branch and keeps the original rule scope. Options shows how many source rules translated and how many remain unsupported.
- **Options → Check online site rules** fetches the upstream rules from GitFlic. Enable **Check for online rule updates at startup** in Options to check automatically. **Reload bundled site rules** restores the included snapshot. **Opt-in → Upstream version notices** can check for newer upstream releases. Install a newer Safari build to update the extension itself.
- The extension requests unlimited local storage because WebKit rejected saving a smaller site list under its standard quota during testing. Settings stay in Safari’s extension storage.

Run the translator tests with `node --test test/safari-rule-translator.test.cjs`.
