import test from 'node:test';
import assert from 'node:assert/strict';
import {popupGeometry} from '../dist/index.js';
const viewport={left:0,top:0,width:400,height:600};
test('regular select aligns horizontally and flips above when below is constrained',()=>{
 const anchor={left:350,top:510,width:100,height:32};
 const p=popupGeometry({anchor,viewport});
 assert.equal(p.placement,'top');assert.equal(p.transform,'translateY(-100%)');
 assert.equal(p.left,288);assert.equal(p.top,502);assert.ok(p.maxHeight<=360);
});
test('selected overlay balances scroll and preserves selected center at viewport edges',()=>{
 for(const y of [15,200,540]){
   const anchor={left:50,top:y,width:160,height:32};
   for(const center of [16,200,984]){
     const p=popupGeometry({anchor,viewport,popupHeight:300,alignSelected:true,selected:{contentCenter:center,contentHeight:1000}});
     const height=Math.min(300,p.maxHeight);
     assert.ok(p.top>=12);assert.ok(p.top+height<=588+1e-8);
     assert.ok(p.scrollTop>=0);assert.ok(p.scrollTop<=1000-height+1e-8);
     assert.ok(Math.abs(p.top+center-p.scrollTop-(y+16))<1e-8);
     assert.equal(p.transform,undefined);
   }
 }
});
test('tiny viewport yields finite bounded nonnegative geometry',()=>{
 const p=popupGeometry({anchor:{left:1,top:0,width:100,height:20},viewport:{left:0,top:0,width:4,height:3},alignSelected:true,selected:{contentCenter:12,contentHeight:20}});
 assert.ok(p.width>=0&&p.maxHeight>=0);
 for(const key of ['left','top','width','maxHeight'])assert.ok(Number.isFinite(p[key]));
});
