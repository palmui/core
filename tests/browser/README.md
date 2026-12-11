# Native browser contracts

These tests complement the existing Node suite. They exercise the compiled public
entry point in real browsers, using a local DOM fixture and stable data-URL ES
modules. No production service, network server, or runtime dependency is used.

From the repository root, build and run with the pinned test-only runner:

```sh
npm install --ignore-scripts
npm run build
python3 -m venv /tmp/palmui-core-browser
/tmp/palmui-core-browser/bin/python -m pip install playwright==1.57.0
/tmp/palmui-core-browser/bin/python -m playwright install --with-deps chromium firefox webkit
for engine in chromium firefox webkit; do
  /tmp/palmui-core-browser/bin/python tests/browser/contracts.py --browser "$engine" || exit 1
done
```

Use `--case NAME` to isolate a scenario or `--executable-path PATH` for an
existing local browser. CI uses the Playwright-pinned engines and emits each
engine version and case result. The headless Linux matrix does not establish
real Safari/iOS, touch-device, or OS-specific scrollbar behavior. The package
consumer suite independently verifies actual package exports and ESM resolution.
