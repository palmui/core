import type { ViewportBounds } from './viewport.js';

export type PopupRect = ViewportBounds;
export interface PopupAlignment {readonly offset:number;readonly maxHeight:number}
export interface PopupGeometryOptions {
  anchor:PopupRect;viewport:PopupRect;
  popupWidth?:number|undefined;popupHeight?:number|undefined;
  fitContent?:boolean|undefined;alignSelected?:boolean|undefined;
  selected?:{readonly contentCenter:number;readonly contentHeight:number}|undefined;
  previousAlignment?:PopupAlignment|undefined;
}
export interface PopupGeometry {
  readonly left:number;readonly top:number;readonly width:number;readonly maxHeight:number;
  readonly placement:'top'|'bottom';readonly transform:'translateY(-100%)'|undefined;
  readonly scrollTop:number|undefined;readonly alignment:PopupAlignment|undefined;
}
const finite=(value:number|undefined)=>typeof value==='number'&&Number.isFinite(value)?value:0;
const size=(value:number|undefined)=>Math.max(0,finite(value));
const clamp=(value:number,min:number,max:number)=>Math.max(min,Math.min(value,Math.max(min,max)));
/** Shared viewport geometry, including the selected-row overlay used in alternative mode.
 * Coordinates are CSS pixels; selected.contentCenter includes the list's current scroll offset. */
export function popupGeometry(options:PopupGeometryOptions):PopupGeometry{
  const {anchor,viewport}=options;
  const x=finite(viewport.left),y=finite(viewport.top),vw=size(viewport.width),vh=size(viewport.height);
  const ax=finite(anchor.left),ay=finite(anchor.top),aw=size(anchor.width),ah=size(anchor.height);
  const margin=Math.min(12,vw/2,vh/2),gap=8,bottom=ay+ah;
  const below=y+vh-margin-bottom,above=ay-y-margin,top=below<180&&above>below;
  let maxHeight=Math.max(0,Math.min(options.fitContent?384:400,vh*.6,options.alignSelected?vh-margin*2:(top?above:below)-gap));
  const width=Math.min(Math.max(aw,options.fitContent?size(options.popupWidth):0),Math.max(0,vw-margin*2));
  let popupTop=top?ay-gap:bottom+gap;
  let transform:PopupGeometry['transform']=top?'translateY(-100%)':undefined;
  let scrollTop:number|undefined,alignment:PopupAlignment|undefined;
  if(options.alignSelected&&options.selected){
    const total=size(options.selected.contentHeight),contentCenter=clamp(finite(options.selected.contentCenter),0,total);
    const center=clamp(ay+ah/2,y+margin,y+vh-margin);
    maxHeight=Math.max(0,Math.min(maxHeight,y+vh-margin-center+contentCenter,center-y-margin+total-contentCenter));
    const effective=Math.min(size(options.popupHeight)||maxHeight,maxHeight,total);
    const maxScroll=Math.max(0,total-effective);
    const first=Math.max(y+margin,center-contentCenter),last=Math.min(y+vh-margin-effective,center-contentCenter+maxScroll);
    popupTop=clamp(clamp(center-effective/2,first,last),y+margin,y+vh-margin-effective);
    scrollTop=clamp(contentCenter+popupTop-center,0,maxScroll);
    alignment={offset:popupTop-ay,maxHeight};transform=undefined;
  }else if(options.alignSelected&&options.previousAlignment){
    maxHeight=Math.min(maxHeight,size(options.previousAlignment.maxHeight));
    const effective=Math.min(size(options.popupHeight)||maxHeight,maxHeight);
    popupTop=clamp(ay+finite(options.previousAlignment.offset),y+margin,y+vh-margin-effective);
    alignment={offset:popupTop-ay,maxHeight};transform=undefined;
  }
  return {left:clamp(ax,x+margin,x+vw-margin-width),top:popupTop,width,maxHeight,placement:top?'top':'bottom',transform,scrollTop,alignment};
}
