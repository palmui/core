"""Run the established positive-width scrollbar contract on a headed browser."""
import argparse
import json
import platform
from pathlib import Path

from playwright.sync_api import sync_playwright
from contracts import module_loader
from platform_contracts import prepare, classic_scrollbar


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--browser', choices=('chromium', 'firefox', 'webkit'), default='chromium')
    parser.add_argument('--dist', type=Path, default=Path(__file__).resolve().parents[2] / 'dist')
    parser.add_argument('--executable-path')
    parser.add_argument('--custom-scrollbar', action='store_true',
                        help='Use real CSS-styled scrollbar geometry; not native system styling')
    args = parser.parse_args()
    entry = module_loader(args.dist)
    with sync_playwright() as pw:
        options = {'headless': False}
        if args.browser == 'chromium':
            options['args'] = ['--disable-features=OverlayScrollbar']
        if args.browser == 'firefox':
            options['firefox_user_prefs'] = {
                'widget.gtk.overlay-scrollbars.enabled': False,
                'ui.useOverlayScrollbars': 0,
                'layout.testing.scrollbars.always-hidden': False,
                'widget.non-native-theme.scrollbar.style': 4,
                'widget.non-native-theme.scrollbar.size.override': 16,
            }
        if args.executable_path:
            options['executable_path'] = args.executable_path
        browser = getattr(pw, args.browser).launch(**options)
        fixture = ('css-custom' if args.custom_scrollbar else
                   'configured-classic' if args.browser == 'firefox' else 'system-classic')
        print(json.dumps({'platform': platform.platform(), 'engine': args.browser,
                          'version': browser.version, 'scrollbar_fixture': fixture}), flush=True)
        try:
            # Keep Gecko's real headed window dimensions instead of emulating
            # a viewport. The assertions use measured geometry, not 800x600.
            page = browser.new_page(no_viewport=True) if args.browser == 'firefox' else browser.new_page(viewport={'width': 800, 'height': 600})
            try:
                prepare(page, entry)
                if args.custom_scrollbar:
                    page.add_style_tag(content='html::-webkit-scrollbar { width: 18px; height: 18px; }')
                if args.browser == 'firefox':
                    # Make the root's vertical scrollbar explicit; a body
                    # scrollbar is not necessarily a viewport scrollbar.
                    page.add_style_tag(content='html { overflow-y: scroll; scrollbar-width: auto; }')
                try:
                    result = classic_scrollbar(page)
                except Exception:
                    print('GEOMETRY', json.dumps(page.evaluate('''() => ({
                      innerWidth, innerHeight, clientWidth: document.documentElement.clientWidth,
                      scrollHeight: document.documentElement.scrollHeight,
                      rootOverflow: getComputedStyle(document.documentElement).overflowY,
                      bodyOverflow: getComputedStyle(document.body).overflowY,
                      scrollbarWidth: getComputedStyle(document.documentElement).scrollbarWidth
                    })''')), flush=True)
                    raise
                print('PASS classic_scrollbar', json.dumps(result), flush=True)
            finally:
                page.close()
        finally:
            browser.close()


if __name__ == '__main__':
    main()
