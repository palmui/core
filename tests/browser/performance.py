"""Measure shared-shadow viewport subscription work; no timing acceptance threshold."""
import argparse
import json
from pathlib import Path
import platform
from statistics import median

from playwright.sync_api import sync_playwright
from contracts import module_loader


MEASURE = '''async ({urls, depth, count, cycles, warmup, samples}) => {
  const apis = await Promise.all(urls.map(url => import(url)));
  const fixture = document.createElement('div');
  document.body.append(fixture);
  let host = fixture, root;
  for (let i = 0; i < depth; i++) {
    root = host.attachShadow({mode: 'open'});
    if (i + 1 < depth) {
      host = document.createElement('div'); root.append(host);
    }
  }
  const anchors = Array.from({length: count}, () => root.appendChild(document.createElement('span')));
  const assert = (ok, message) => { if (!ok) throw Error(message); };
  function cycle(api, verify) {
    let notifications = 0;
    const event = new Event('scroll');
    const stop = api.listenToViewport(window, () => {}, e => {
      assert(e === event, 'wrong event'); notifications++;
    }, undefined, anchors);
    try {
      if (verify) {
        root.dispatchEvent(event);
        assert(notifications === 1, 'one notification per local scroll');
      }
    } finally { stop(); stop(); }
    if (verify) {
      root.dispatchEvent(event);
      assert(notifications === 1, 'no retired notification');
    }
  }
  function countRootReads(api) {
    const descriptor = Object.getOwnPropertyDescriptor(Node.prototype, 'getRootNode');
    let calls = 0;
    Object.defineProperty(Node.prototype, 'getRootNode', {...descriptor, value: function(...args) {
      calls++; return Reflect.apply(descriptor.value, this, args);
    }});
    try { cycle(api, false); } finally {
      Object.defineProperty(Node.prototype, 'getRootNode', descriptor);
    }
    return calls;
  }
  try {
    const results = apis.map(api => {
      cycle(api, true);
      return {rootReads: countRootReads(api), milliseconds: []};
    });
    for (let round = 0; round < warmup + samples; round++) {
      // Alternate variant order to reduce systematic warm-up/drift effects.
      const order = apis.map((_, i) => (i + round) % apis.length);
      for (const i of order) {
        const start = performance.now();
        for (let n = 0; n < cycles; n++) cycle(apis[i], false);
        const elapsed = performance.now() - start;
        if (round >= warmup) results[i].milliseconds.push(elapsed);
      }
    }
    return results;
  } finally { fixture.remove(); }
}'''


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=Path(__file__).resolve().parents[2] / 'dist')
    parser.add_argument('--compare-dist', type=Path)
    parser.add_argument('--executable-path')
    args = parser.parse_args()
    urls = [module_loader(args.dist)]
    if args.compare_dist:
        urls.append(module_loader(args.compare_dist))
    cycles, warmup, samples = 20, 4, 9
    with sync_playwright() as pw:
        options = {'headless': True}
        if args.executable_path:
            options['executable_path'] = args.executable_path
        browser = pw.chromium.launch(**options)
        print(json.dumps({'engine': 'chromium', 'version': browser.version,
                          'platform': platform.platform(), 'cycles': cycles,
                          'warmup': warmup, 'samples': samples,
                          'variants': ['dist', 'compare-dist'][:len(urls)]}), flush=True)
        page = browser.new_page(viewport={'width': 800, 'height': 600})
        try:
            page.set_content('<!doctype html><meta charset="utf-8"><body></body>')
            for depth in (2, 8, 16):
                for count in (1, 100, 1000):
                    result = page.evaluate(MEASURE, {'urls': urls, 'depth': depth, 'count': count,
                                                    'cycles': cycles, 'warmup': warmup, 'samples': samples})
                    for entry in result:
                        entry['median_ms'] = median(entry['milliseconds'])
                    print(json.dumps({'depth': depth, 'anchors': count, 'results': result}), flush=True)
        finally:
            page.close()
            browser.close()


if __name__ == '__main__':
    main()
