import test from 'node:test';
import assert from 'node:assert/strict';
import { popupGeometry } from '../dist/index.js';

const viewport = { left: 20, top: 40, width: 400, height: 600 };
const anchor = { left: 100, top: 200, width: 160, height: 32 };

test('regular select respects visual viewport offsets, popup widths and available height', () => {
  const ordinary = popupGeometry({ anchor, viewport, popupWidth: 250 });
  assert.deepEqual(ordinary, {
    left: 100, top: 240, width: 160, maxHeight: 360, placement: 'bottom',
    transform: undefined, scrollTop: undefined, alignment: undefined,
  });
  const wide = popupGeometry({ anchor, viewport, fitContent: true, popupWidth: 500 });
  assert.equal(wide.width, 376);
  assert.equal(wide.left, 32);
  assert.equal(wide.top, 240);
  const narrow = popupGeometry({ anchor, viewport, fitContent: true, popupWidth: 100 });
  assert.equal(narrow.width, 160);
  const constrained = popupGeometry({
    anchor: { ...anchor, top: 510 },
    viewport,
  });
  assert.equal(constrained.placement, 'top');
  assert.equal(constrained.top, 502);
  assert.equal(constrained.transform, 'translateY(-100%)');
});

test('selected overlay retains its previous alignment without issuing another scroll command', () => {
  const previousAlignment = { offset: -100, maxHeight: 240 };
  const positioned = popupGeometry({
    anchor, viewport, alignSelected: true, popupHeight: 200, previousAlignment,
  });
  assert.deepEqual(positioned, {
    left: 100, top: 100, width: 160, maxHeight: 240, placement: 'bottom',
    transform: undefined, scrollTop: undefined, alignment: previousAlignment,
  });
  const moved = popupGeometry({
    anchor: { ...anchor, top: 65 }, viewport, alignSelected: true, popupHeight: 200, previousAlignment,
  });
  assert.equal(moved.top, 52);
  assert.deepEqual(moved.alignment, { offset: -13, maxHeight: 240 });
  assert.equal(moved.scrollTop, undefined);
  const regular = popupGeometry({ anchor, viewport, previousAlignment });
  assert.equal(regular.top, 240);
  assert.equal(regular.alignment, undefined);
});

test('selected overlay centers a fully visible short list and cannot scroll beyond its content', () => {
  const selected = popupGeometry({
    anchor, viewport, alignSelected: true,
    selected: { contentCenter: 100, contentHeight: 200 }, popupHeight: 300,
  });
  assert.equal(selected.top, 116);
  assert.equal(selected.scrollTop, 0);
  assert.equal(selected.transform, undefined);
  assert.equal(selected.top + 100, anchor.top + anchor.height / 2);
  const collapsed = popupGeometry({
    anchor, viewport, alignSelected: true,
    selected: { contentCenter: 999, contentHeight: 0 },
  });
  assert.equal(collapsed.scrollTop, 0);
  assert.ok(Number.isFinite(collapsed.top));
  assert.equal(collapsed.transform, undefined);
});
