# Bypass Paywalls Clean for Safari

This macOS Safari Web Extension ports [Bypass Paywalls Clean for Chrome](https://gitflic.ru/project/magnolia1234/bypass-paywalls-chrome-clean). The extension files are in [Extension](Extension/), and the imported upstream version is recorded in [the sync baseline](script/upstream-baseline.json). The original [MIT license](Extension/LICENSE) applies.

## Install temporarily

1. In Safari, open **Settings → Advanced** and turn on **Show features for web developers**.
2. Open **Settings → Developer → Add Temporary Extension** and select the `Extension` folder.
3. Open a site you want to use with the extension. Click its toolbar icon and grant access to that site if prompted.
4. Use **Options** in the toolbar popup to enable or exclude sites. Some site rules can send the article URL to an outside service.

Safari removes temporary extensions after 24 hours or when it quits. [Apple’s installation guide](https://developer.apple.com/documentation/safariservices/building-and-testing-a-safari-web-extension)

## Build the macOS app

With Xcode installed, run `./script/build_and_run.sh --build-only`. The script uses Apple's Safari Web Extension Packager and creates `build/Bypass Paywalls Clean for Safari.zip`. Expand it locally, then open the app. Run `./script/build_and_run.sh` to build and launch a temporary local copy, or `./script/build_and_run.sh --install` to build, replace `/Applications/Bypass Paywalls Clean for Safari.app`, and open it (automatically using your Apple Development certificate if your keychain has a single one; pass `BPC_SIGNING_IDENTITY=-` for an ad-hoc build). Enable the extension under **Safari → Settings → Extensions**. For the default ad-hoc build, first turn on **Settings → Developer → Allow unsigned extensions**. Safari may require you to re-enable that setting after a restart. [Apple’s packaging guide](https://developer.apple.com/documentation/safariservices/packaging-a-web-extension-for-safari)

To build with an Apple Development certificate already in your keychain, run `security find-identity -v -p codesigning` and use the 40-character hash for your Apple Development identity:

```sh
BPC_SIGNING_IDENTITY='<Apple Development identity hash>' ./script/build_and_run.sh --build-only
```

Safari can load the development-signed build with **Allow unsigned extensions** turned off. When switching from an ad-hoc build, enable the signed entry in Safari and review any website access prompts. [Apple’s guide to running Safari web extensions](https://developer.apple.com/documentation/safariservices/running-your-safari-web-extension)

## Import a Chrome release

Download and extract the trusted upstream Chrome source. Use the extracted folder containing `manifest.json` and preview the import with Python 3.

```sh
python3 script/sync_upstream.py "/path/to/extracted-chrome-source"
```

Add `--apply` to import shared changes and advance the baseline. The script checks JavaScript syntax and runs the Safari tests in a temporary copy before applying anything. It can also carry over a version-only manifest change while preserving the Safari manifest fields.

When the plan lists a file for review, compare it with the new upstream copy and edit the file under `Extension/` as needed. Then pass `--reviewed` for each reviewed path, relative to `Extension/`. This command applies the import after you review the site catalog.

```sh
python3 script/sync_upstream.py "/path/to/extracted-chrome-source" --apply --reviewed sites.js
```

Commit the extension changes and the updated baseline together. The import and the macOS build are separate steps.

## Compare with a standalone userscript

1. From this project folder, run `python3 test/serve-network-fixture.py` in Terminal.
2. With the Safari port disabled, open [the local test page](http://localhost:8765/) in Safari. All three scripts should say **Loaded**. Leave your userscript manager enabled if you want to compare the two setups.
3. Enable the port, then open **Custom → Import file** from its toolbar popup and select [network-fixture-site.json](test/network-fixture-site.json). Grant the extension access to `localhost` from its toolbar icon if Safari asks.
4. Reload the test page. The green and blue scripts should say **Did not load** and the control script should still say **Loaded**. Only the control script should reach the server on the second reload.
5. Delete **Safari network test** from Custom and press **Control-C** in Terminal when finished.

The fixture binds to your Mac’s loopback interface. It tests request blocking and the regex translator without relying on a publisher’s page.

## Compatibility

- Safari applies bundled site rules when you grant website access. Standard Safari currently rejects some non-standard request header names (such as `X-Forwarded-For` and custom app headers). The extension tries the original names and drops rejected headers if WebKit refuses them, so sites that strictly require those headers (for example, some Googlebot rules like *The Washington Post*) currently only work in **Safari Technology Preview** until WebKit’s custom header fix ships in Safari. Some site rules also fetch articles from external services (such as `archive.today`), which requires Safari website access for those domains or **All Websites**. [Apple’s network rules documentation](https://developer.apple.com/documentation/safariservices/blocking-content-with-your-safari-web-extension) · [WebKit’s custom header fix](https://bugs.webkit.org/show_bug.cgi?id=290922)
- The same translator handles bundled, custom, and upstream network rules. It rewrites supported character classes and repetitions, and splits alternatives in blocking rules. Each rewrite keeps the original domain and resource scope.
- Safari registers the early site script at `document_start` for enabled sites that use it. Safari’s website access permissions and the extension’s site exclusions still apply. [Apple’s script compatibility notes](https://developer.apple.com/documentation/safariservices/assessing-your-safari-web-extension-s-browser-compatibility)
- **Options → Check updated sites** fetches the upstream rules from GitFlic. Enable **Check for online rule updates at startup** in Options to check automatically. **Clear updated sites** removes downloaded overrides and returns to the bundled rules. **Opt-in → Check for updates** checks for newer upstream releases by default when Safari grants access to GitFlic. Install a newer Safari build to update the extension itself.
- The extension requests unlimited local storage because WebKit rejected saving a smaller site list under its standard quota during testing. Settings stay in Safari’s extension storage.
- The packaged app targets macOS. Verification on this Mac covers extension loading, the options interface, applying, clearing, and restoring session rules, and blocking real requests on the local test page.

Run the translator tests with `node --test test/safari-rule-translator.test.cjs`.
