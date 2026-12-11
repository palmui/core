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
            }
        if args.executable_path:
            options['executable_path'] = args.executable_path
        browser = getattr(pw, args.browser).launch(**options)
        print(json.dumps({'platform': platform.platform(), 'engine': args.browser,
                          'version': browser.version,
                          'scrollbar_fixture': 'css-custom' if args.custom_scrollbar else 'system-classic'}), flush=True)
        try:
            page = browser.new_page(viewport={'width': 800, 'height': 600})
            try:
                prepare(page, entry)
                if args.custom_scrollbar:
                    page.add_style_tag(content='html::-webkit-scrollbar { width: 18px; height: 18px; }')
                result = classic_scrollbar(page)
                print('PASS classic_scrollbar', json.dumps(result), flush=True)
            finally:
                page.close()
        finally:
            browser.close()


if __name__ == '__main__':
    main()
