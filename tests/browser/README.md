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

## Shared-shadow traversal diagnostics

After building, run `python tests/browser/performance.py` with the same pinned
Chromium/Playwright environment. The Chromium CI job reports all nine workload
combinations (depth 2, 8, 16; 1, 100, 1000 anchors), four warm-up batches and nine
measured batches of twenty subscribe/release cycles each. Use `--compare-dist`
with another independently built or intentionally mutated compiled directory
to compare on the same page in alternating order. `--executable-path` supports
a local browser. Measurements include raw timings and a separate count of
actual native getRootNode calls; the temporary forwarding wrapper is restored
before timing. Each workload also checks local scroll delivery and retired
subscription inactivity. The counters and timings are diagnostic, not a
fixed implementation contract or an unapproved CI regression threshold.

## Additional Chromium platform contracts

Run `xvfb-run -a python tests/browser/platform_contracts.py` in the same pinned
Playwright environment (or use an existing Linux display and the Python command
without Xvfb). The Chromium CI job exercises real headed scrollbar geometry
with a strictly positive measured width, compensation and exact restoration
of inline properties and priorities. A separate narrow touch-enabled browser
context uses Playwright touchscreen input to test protected ancestor
containment, outside pointer delivery, pointer-only focus filtering and
idempotent cleanup. The input is trusted browser-generated touch emulation,
not a physical touchscreen or iOS/Android device result. Headed Chromium on
Linux does not establish other OS/engine scrollbar metrics.

## Additional audit platforms

The audit-only platform workflow runs the existing positive-width scrollbar
contract in headed Firefox/WebKit on Linux and Chromium on Windows and macOS.
The separate `platform_scrollbars.py` runner reuses the same fixture and
assertions, without hard-coding the operating system's scrollbar width. It
requires a real positive measured width and fails rather than silently
substituting overlay scrollbars. On the ephemeral macOS runner the OS is
configured to show scrollbars; on Linux a virtual display is used. Physical
touch hardware and real Safari on a device remain separate evidence.

The unconfigured headed Linux Firefox/WebKit runners initially measured zero
width. Firefox now selects classic scrollbars in its isolated test profile
(see [Firefox platform documentation](https://source.firefox.dev/docs/ai-agent-tools/skills/desktop-probing/references/platform-linux.html)).
For WebKit the additional diagnostic uses a CSS-styled scrollbar to request
real positive layout width; it does not establish native OS scrollbar
styling. Both still execute the original strict positive-width assertions.
The normal headless three-engine matrix continues to check overlay behavior.

The next Firefox profile also explicitly selects a classic non-native theme
and size override (see Mozilla [bug 1952642](https://bugzilla.mozilla.org/show_bug.cgi?id=1952642)).
It disables viewport emulation and explicitly makes the document root scroll.
This is labeled configured-classic, not the default GTK system theme.
The original positive-width, compensation, priority and restoration assertions
are unchanged. A failure logs actual geometry and still fails the job.
