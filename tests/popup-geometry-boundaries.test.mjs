import test from 'node:test';
import assert from 'node:assert/strict';
import { popupGeometry } from '../dist/index.js';

const viewport = { left: 20, top: 40, width: 400, height: 600 };
const anchor = { left: 100, top: 310, width: 160, height: 32 };

test('a short viewport keeps bottom placement when space above is even smaller', () => {
  const result = popupGeometry({
    viewport: { ...viewport, height: 200 },
    anchor: { ...anchor, top: 70, height: 20 },
  });
  assert.equal(result.placement, 'bottom');
  assert.equal(result.top, 98);
  assert.equal(result.transform, undefined);
  assert.equal(result.maxHeight, 120);
});

test('content-fitting and ordinary popups retain their distinct height ceilings', () => {
  const tall = { ...viewport, height: 1000 };
  assert.equal(popupGeometry({ viewport: tall, anchor, fitContent: true }).maxHeight, 384);
  assert.equal(popupGeometry({ viewport: tall, anchor }).maxHeight, 400);
});

test('selected overlays can use both sides of the anchor and constrain out-of-range row centers', () => {
  const result = popupGeometry({
    viewport, anchor, alignSelected: true, popupHeight: 360,
    selected: { contentCenter: 500, contentHeight: 1000 },
  });
  assert.equal(result.maxHeight, 360);
  assert.equal(result.transform, undefined);
  assert.equal(result.top + 500 - result.scrollTop, anchor.top + anchor.height / 2);
  const position = center => popupGeometry({
    viewport, anchor, alignSelected: true, popupHeight: 200,
    selected: { contentCenter: center, contentHeight: 200 },
  });
  assert.deepEqual(position(-100), position(0));
  assert.deepEqual(position(300), position(200));
});
