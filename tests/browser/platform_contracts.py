"""Chromium platform contracts: classic scrollbars and emulated touch input."""
import argparse
import json
from pathlib import Path

from playwright.sync_api import sync_playwright
from contracts import module_loader


def prepare(page, entry):
    page.set_content('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><body></body>')
    page.evaluate('''async url => {
      window.core = await import(url);
      window.check = (ok, message) => { if (!ok) throw Error(message); };
    }''', entry)


def classic_scrollbar(page):
    return page.evaluate('''() => {
      const root = document.documentElement, body = document.body;
      root.style.setProperty('overflow-x', 'auto', 'important');
      body.style.setProperty('overflow-y', 'scroll');
      body.style.setProperty('padding-right', '8.5px', 'important');
      body.style.setProperty('color', 'blue');
      body.innerHTML = '<div style="height:2400px">Scrollable</div>';
      const properties = ['overflow-x', 'overflow-y', 'padding-right', 'color'];
      const snapshot = () => [root, body].map(el => properties.map(name =>
        [el.style.getPropertyValue(name), el.style.getPropertyPriority(name)]));
      const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      const original = snapshot();
      const width = innerWidth - root.clientWidth;
      check(width > 0, 'classic scrollbar fixture requires a positive native scrollbar width');
      const padding = parseFloat(getComputedStyle(body).paddingRight);
      const locked = () => [root, body].every(el => ['overflow-x', 'overflow-y'].every(name =>
        el.style.getPropertyValue(name) === 'hidden' && el.style.getPropertyPriority(name) === 'important'));
      const first = core.acquireScrollLock(document);
      let second;
      try {
        second = core.acquireScrollLock(document);
        check(locked(), 'both lock handles active');
        check(root.clientWidth === innerWidth, 'scrollbar space is removed');
        check(parseFloat(getComputedStyle(body).paddingRight) === padding + width, 'positive-width padding compensation');
        check(body.style.getPropertyPriority('padding-right') === 'important', 'compensation priority');
        first(); first();
        check(locked(), 'second handle retains lock');
        check(parseFloat(getComputedStyle(body).paddingRight) === padding + width, 'partial release preserves compensation');
      } finally { first(); if (second) second(); }
      check(same(snapshot(), original), 'original inline properties and priorities restored');
      check(root.clientWidth === innerWidth - width, 'native scrollbar geometry restored');
      return {scrollbarWidth: width, originalPadding: padding, compensatedPadding: padding + width};
    }''')


def touch_interaction(page):
    page.evaluate('''() => {
      document.body.innerHTML = '<div id="host"></div><button id="outside">Outside</button>';
      const root = document.querySelector('#host').attachShadow({mode:'closed'});
      root.innerHTML = '<section id="surface"><button id="inside">Inside</button></section><button id="sibling">Sibling</button>';
      const nodes = {inside: root.querySelector('#inside'), sibling: root.querySelector('#sibling'), outside: document.querySelector('#outside')};
      for (const node of Object.values(nodes)) node.style.cssText = 'display:block;width:140px;height:60px;margin:12px;touch-action:manipulation';
      window.records = [];
      window.stop = core.listenOutsideInteraction([root.querySelector('#surface')], e => records.push([e.type, e.pointerType, e.isTrusted]), false);
      window.point = name => { const r = nodes[name].getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; };
      window.focusOutside = () => nodes.outside.focus();
    }''')
    try:
        page.touchscreen.tap(*page.evaluate("point('inside')"))
        assert page.evaluate('records') == []
        page.touchscreen.tap(*page.evaluate("point('sibling')"))
        expected = [['pointerdown', 'touch', True]]
        assert page.evaluate('records') == expected
        page.evaluate('focusOutside()')
        assert page.evaluate('records') == expected
        page.touchscreen.tap(*page.evaluate("point('outside')"))
        expected *= 2
        assert page.evaluate('records') == expected
        page.evaluate('stop();stop()')
        page.touchscreen.tap(*page.evaluate("point('outside')"))
        assert page.evaluate('records') == expected
    finally:
        page.evaluate('stop()')
    return {'input': 'Playwright touchscreen emulation', 'outsideNotifications': 2}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=Path(__file__).resolve().parents[2] / 'dist')
    parser.add_argument('--executable-path')
    args = parser.parse_args()
    entry = module_loader(args.dist)
    with sync_playwright() as pw:
        options = {'headless': False, 'args': ['--disable-features=OverlayScrollbar']}
        if args.executable_path:
            options['executable_path'] = args.executable_path
        browser = pw.chromium.launch(**options)
        print('ENGINE', browser.version, flush=True)
        try:
            page = browser.new_page(viewport={'width': 800, 'height': 600})
            try:
                prepare(page, entry)
                print('PASS classic_scrollbar', json.dumps(classic_scrollbar(page)), flush=True)
            finally:
                page.close()
            page = browser.new_page(viewport={'width': 375, 'height': 550}, has_touch=True, is_mobile=True)
            try:
                prepare(page, entry)
                print('PASS touch_interaction', json.dumps(touch_interaction(page)), flush=True)
            finally:
                page.close()
        finally:
            browser.close()


if __name__ == '__main__':
    main()
