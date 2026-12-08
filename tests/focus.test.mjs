import test from 'node:test';
import assert from 'node:assert/strict';
import { activeElementInTree, canRestoreFocus } from '../dist/index.js';

function fixture() {
  const document = { body: {}, documentElement: {}, activeElement: null };
  const make = tree => ({ ownerDocument: document, isConnected: true, getRootNode: () => tree });
  const outerHost = make(document);
  const outer = { host: outerHost, activeElement: null };
  const innerHost = make(outer);
  const inner = { host: innerHost, activeElement: null };
  return { document, outerHost, outer, innerHost, inner, host: make(inner), previous: make(inner), sibling: make(inner) };
}
test('local active element reads the innermost known root, not its retargeted host', () => {
  const {document,outerHost,outer,innerHost,inner,host,previous} = fixture();
  document.activeElement=outerHost;outer.activeElement=innerHost;inner.activeElement=previous;
  assert.equal(activeElementInTree(host),previous);
  inner.activeElement=null;
  assert.equal(activeElementInTree(host),null);
  assert.equal(activeElementInTree({getRootNode:()=>({})}),null);
});
test('restore only genuinely lost focus or an explicitly supplied previous active element', () => {
  const {document,outer,inner,host,previous,sibling,innerHost,outerHost}=fixture();
  document.activeElement=document.body;
  assert.equal(canRestoreFocus(host),true);
  inner.activeElement=previous;outer.activeElement=innerHost;document.activeElement=outerHost;
  assert.equal(canRestoreFocus(host),false);
  assert.equal(canRestoreFocus(host,previous),true);
  inner.activeElement=sibling;
  assert.equal(canRestoreFocus(host,previous),false);
  inner.activeElement=null;outer.activeElement={};
  assert.equal(canRestoreFocus(host,previous),false);
  outer.activeElement=null;document.activeElement={};
  assert.equal(canRestoreFocus(host,previous),false);
  document.activeElement=document.documentElement;
  assert.equal(canRestoreFocus(host,previous),true);
  host.isConnected=false;
  assert.equal(canRestoreFocus(host),false);
});
test('document focus fallback accepts body and html but not another control',()=>{
  const {document}=fixture();
  const host={ownerDocument:document,isConnected:true,getRootNode:()=>document};
  document.activeElement=document.body;assert.equal(canRestoreFocus(host),true);
  document.activeElement=document.documentElement;assert.equal(canRestoreFocus(host),true);
  document.activeElement={};assert.equal(canRestoreFocus(host),false);
});
