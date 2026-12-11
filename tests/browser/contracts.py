"""Native Core contract checks. Build dist first; run with Playwright 1.57.0."""
import argparse
import base64
import json
from functools import lru_cache
from pathlib import Path
import re
import traceback

from playwright.sync_api import sync_playwright


def module_loader(dist):
    # No external or loopback server needed. Preserve one stable module URL
    # per compiled file and rewrite only its relative ESM specifiers.
    @lru_cache(maxsize=None)
    def url(name):
        source = (dist / name).read_text(encoding='utf-8')
        source = re.sub(r"(['\"])(\./[\w-]+\.js)\1", lambda m: m[1]+url(m[2][2:])+m[1], source)
        return 'data:text/javascript;base64,' + base64.b64encode(source.encode()).decode()
    return url('index.js')


def reset(page, cancel=False):
    page.evaluate('''cancel => {
      document.body.innerHTML='<form><input value="default"><button type="reset">Reset</button></form>';
      const field=document.querySelector('input'); field.value='edited';
      window.stop=core.listenFormReset(field,{capture(){
        const before=field.value; record.push(['capture',before]);
        return ()=>record.push(['continuation',before,field.value]);
      }});
      field.form.addEventListener('reset',e=>{
        record.push(['target',e.isTrusted,field.value]);
        if(cancel)e.preventDefault();
        setTimeout(()=>window.finished=true,0);
      });
    }''', cancel)
    page.get_by_role('button', name='Reset').click()
    page.wait_for_function('window.finished===true')
    expected = [['capture', 'edited'], ['target', True, 'edited']]
    if not cancel:
        expected.append(['continuation', 'edited', 'default'])
    assert page.evaluate('record') == expected
    assert page.locator('input').input_value() == ('edited' if cancel else 'default')
    page.evaluate('stop();stop()')


def external_owner(page):
    page.evaluate('''()=>{
      document.body.innerHTML='<form id="a"><button type="reset">A</button></form><form id="b"><button type="reset">B</button></form><input form="a" value="default">';
      const field=document.querySelector('input'); field.value='edited';
      check(core.resolveFormOwner(field).id==='a','initial form owner');
      window.stop=core.listenFormReset(field,()=>record.push(field.value));
      window.finished=0;
      for(const form of document.forms)form.addEventListener('reset',()=>setTimeout(()=>finished++,0));
      field.setAttribute('form','b'); check(core.resolveFormOwner(field).id==='b','changed form owner');
    }''')
    page.get_by_role('button', name='A', exact=True).click()
    page.wait_for_function('finished===1')
    assert page.evaluate('record') == []
    assert page.locator('input').input_value() == 'edited'
    page.get_by_role('button', name='B', exact=True).click()
    page.wait_for_function('finished===2')
    assert page.evaluate('record') == ['default']
    page.evaluate('stop();stop()')
    page.locator('input').fill('again')
    page.get_by_role('button', name='B', exact=True).click()
    page.wait_for_function('finished===3')
    assert page.evaluate('record') == ['default']
    assert page.locator('input').input_value() == 'default'


def radio_reassociation(page, rename):
    page.evaluate('''rename=>{
      document.body.innerHTML='<form id="a"><input type="radio" name="choice" id="old"><input type="radio" name="choice" id="peer"></form><form id="b"></form><input type="radio" name="choice" id="subject" form="a" checked><input type="radio" id="next">';
      const subject=document.querySelector('#subject'),next=document.querySelector('#next');
      next.name=rename?'renamed':'choice'; next.setAttribute('form',rename?'a':'b');
      window.finished=0; window.trusted=[];
      window.stop=core.listenRadioGroupChange(subject,()=>record.push([subject.name,subject.form.id,next.checked]));
      document.querySelector('#old').addEventListener('change',()=>{
        if(rename)subject.name='renamed';else subject.setAttribute('form','b');
      },{once:true});
      for(const id of ['old','peer','next'])document.getElementById(id).addEventListener('change',e=>{
        trusted.push(e.isTrusted);setTimeout(()=>finished++,0);
      });
    }''', rename)
    for i, name in enumerate(('old', 'peer', 'next'), 1):
        page.locator('#'+name).click()
        page.wait_for_function('n=>finished===n', arg=i)
        expected = [] if i < 3 else [['renamed' if rename else 'choice', 'a' if rename else 'b', True]]
        assert page.evaluate('record') == expected
    assert page.evaluate('trusted') == [True, True, True]
    page.evaluate('stop();stop()')


def focus_tree(page):
    page.evaluate('''()=>{
      document.body.innerHTML='<input id="outside"><div id="outer"></div>';
      const outside=document.querySelector('#outside'),outerHost=document.querySelector('#outer');
      const outer=outerHost.attachShadow({mode:'open'});outer.innerHTML='<input id="parent"><div id="inner"></div>';
      const parent=outer.querySelector('#parent'),innerHost=outer.querySelector('#inner');
      const inner=innerHost.attachShadow({mode:'closed'});inner.innerHTML='<input id="previous"><input id="sibling"><div id="component"></div>';
      const previous=inner.querySelector('#previous'),sibling=inner.querySelector('#sibling'),component=inner.querySelector('#component');
      check(core.canRestoreFocus(component),'initial focus');previous.focus();
      check(document.activeElement===outerHost && outer.activeElement===innerHost,'native retargeting');
      check(core.activeElementInTree(component)===previous,'local focus');
      check(core.canRestoreFocus(component,previous),'previous focus');
      check(!core.canRestoreFocus(component),'active focus without previous');
      sibling.focus();check(!core.canRestoreFocus(component,previous),'sibling wins');
      parent.focus();check(!core.canRestoreFocus(component,previous),'parent wins');
      outside.focus();check(!core.canRestoreFocus(component,previous),'document wins');
      outside.blur();check(core.canRestoreFocus(component,previous),'lost focus');
      component.remove();check(core.activeElementInTree(component)===null,'detached root');
      check(!core.canRestoreFocus(component,previous),'detached host');
    }''')


def keyboard_focus(page):
    page.evaluate('''()=>{
      document.body.innerHTML='<div id="host"></div><input id="outside">';
      const root=document.querySelector('#host').attachShadow({mode:'closed'});
      root.innerHTML='<input id="inside"><input id="sibling">';
      const inside=root.querySelector('#inside');
      window.stop=core.listenOutsideInteraction([inside],e=>record.push([e.type,e.isTrusted]));
      window.focused=()=>root.activeElement?.id||document.activeElement?.id;
      inside.focus();
    }''')
    assert page.evaluate('record') == []
    page.keyboard.press('Tab')
    assert page.evaluate('focused()') == 'sibling'
    assert page.evaluate('record') == [['focusin', True]]
    page.keyboard.press('Tab')
    assert page.evaluate('focused()') == 'outside'
    assert page.evaluate('record') == [['focusin', True], ['focusin', True]]
    page.evaluate('stop();stop()')
    page.keyboard.press('Shift+Tab')
    assert page.evaluate('focused()') == 'sibling'
    assert len(page.evaluate('record')) == 2


def slotted_interaction(page, protect_wrapper):
    page.evaluate('''protect=>{
      document.body.innerHTML='<div id="outer"><div id="inner" style="padding:18px;border:1px solid black"></div></div><button id="outside">Outside</button>';
      const outerHost=document.querySelector('#outer'),innerHost=document.querySelector('#inner');
      const outer=outerHost.attachShadow({mode:'closed'}),inner=innerHost.attachShadow({mode:'closed'});
      outer.innerHTML='<section id="wrapper"><slot></slot></section><button id="outerButton">Outer</button>';
      inner.innerHTML='<section id="protected"><button id="a">A</button></section><button id="b">B</button>';
      const wrapper=outer.querySelector('#wrapper'),outerButton=outer.querySelector('#outerButton');
      check(outer.querySelector('slot').assignedElements().includes(innerHost),'actual slot assignment');
      const nodes={a:inner.querySelector('#a'),b:inner.querySelector('#b'),outerButton,outside:document.querySelector('#outside'),innerHost};
      window.point=name=>{const r=nodes[name].getBoundingClientRect();return name==='innerHost'?[r.left+5,r.top+5]:[r.x+r.width/2,r.y+r.height/2]};
      window.stop=core.listenOutsideInteraction([inner.querySelector('#protected'),protect?wrapper:outerButton],e=>record.push([e.type,e.isTrusted]),false);
    }''', protect_wrapper)
    expected = [0, 0, 0, 1, 2] if protect_wrapper else [0, 1, 2, 2, 3]
    for name, count in zip(('a', 'b', 'innerHost', 'outerButton', 'outside'), expected):
        page.mouse.click(*page.evaluate('name=>point(name)', name))
        assert page.evaluate('record') == [['pointerdown', True]] * count
    page.evaluate('stop();stop()')
    page.mouse.click(*page.evaluate("point('outside')"))
    assert len(page.evaluate('record')) == expected[-1]


def stopped_propagation(page):
    page.evaluate('''()=>{
      document.body.innerHTML='<div id="host"></div>';
      const root=document.querySelector('#host').attachShadow({mode:'closed'});
      root.innerHTML='<input id="a"><input id="b">';
      const a=root.querySelector('#a'),b=root.querySelector('#b');a.focus();
      window.stop=core.listenOutsideInteraction([a],e=>record.push(['outside',e.type,e.isTrusted]));
      for(const type of ['pointerdown','focusin'])b.addEventListener(type,e=>{
        record.push(['target',type,e.isTrusted]);e.stopPropagation();
      });
      window.point=()=>{const r=b.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]};
    }''')
    page.mouse.click(*page.evaluate('point()'))
    assert page.evaluate('record') == [['outside','pointerdown',True],['target','pointerdown',True],['outside','focusin',True],['target','focusin',True]]
    page.evaluate('stop();stop()')


def detached_fallback(page):
    page.evaluate('''()=>{
      document.body.innerHTML='<div id="host" style="padding:40px;border:1px solid black"></div>';
      const host=document.querySelector('#host'),root=host.attachShadow({mode:'closed'});
      root.innerHTML='<button>A</button>';const a=root.querySelector('button');
      host.addEventListener('pointerdown',e=>{
        if(e.composedPath()[0]===host){a.remove();record.push(['detached',e.isTrusted,a.isConnected]);}
      });
      window.stop=core.listenOutsideInteraction([a],e=>record.push(['unexpected',e.type]),false);
      window.point=()=>{const r=host.getBoundingClientRect();return [r.left+8,r.top+8]};
    }''')
    page.mouse.click(*page.evaluate('point()'))
    assert page.evaluate('record') == [['detached', True, False]]
    page.evaluate('stop();stop()')


def independent_subscriptions(page):
    page.evaluate('''()=>{
      document.body.innerHTML='<div id="host"></div><button id="outside">Outside</button>';
      const root=document.querySelector('#host').attachShadow({mode:'closed'});
      root.innerHTML='<button id="a">A</button><button id="b">B</button>';
      const a=root.querySelector('#a'),b=root.querySelector('#b'),nodes={a,b,outside:document.querySelector('#outside')};
      window.stopA=core.listenOutsideInteraction([a],e=>record.push(['A',e.isTrusted]),false);
      window.stopB=core.listenOutsideInteraction([b],e=>record.push(['B',e.isTrusted]),false);
      window.point=name=>{const r=nodes[name].getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]};
    }''')
    for name in ('a', 'b', 'outside'):
        page.mouse.click(*page.evaluate('name=>point(name)', name))
    assert page.evaluate('record.slice(0,2)') == [['B', True], ['A', True]]
    assert sorted(page.evaluate('record.slice(2)')) == [['A', True], ['B', True]]
    page.evaluate('stopA();stopA()')
    page.mouse.click(*page.evaluate("point('a')"))
    assert page.evaluate('record.slice(4)') == [['B', True]]
    page.evaluate('stopB()')
    page.mouse.click(*page.evaluate("point('outside')"))
    assert len(page.evaluate('record')) == 5


def viewport_resize(page):
    page.evaluate('''()=>{
      window.stop=core.listenToViewport(window,()=>record.push(core.viewportBounds(window)),()=>{});
    }''')
    assert page.evaluate('core.viewportBounds(window)') == {'width':800,'height':600,'left':0,'top':0}
    page.set_viewport_size({'width': 375, 'height': 550})
    expected = {'width':375,'height':550,'left':0,'top':0}
    page.wait_for_function('expected=>record.some(v=>Object.keys(expected).every(k=>v[k]===expected[k]))', arg=expected)
    assert page.evaluate('core.viewportBounds(window)') == expected
    page.evaluate('stop();stop();record.length=0;window.resized=false;window.addEventListener("resize",()=>window.resized=true,{once:true})')
    page.set_viewport_size({'width': 420, 'height': 560})
    page.wait_for_function('resized===true')
    page.evaluate('()=>new Promise(requestAnimationFrame)')
    assert page.evaluate('record') == []


def viewport_scroll(page):
    page.evaluate('''()=>{
      document.body.innerHTML='<div id="outer"></div>';
      const outer=document.querySelector('#outer').attachShadow({mode:'open'});
      outer.innerHTML='<div id="outerScroll" style="height:120px;overflow:auto"><div id="inner"><div id="light"><span id="anchor">Anchor</span></div></div><div style="height:400px"></div></div>';
      const host=outer.querySelector('#inner'),inner=host.attachShadow({mode:'open'});
      inner.innerHTML='<div id="innerScroll" style="height:60px;overflow:auto"><slot></slot><div style="height:400px"></div></div>';
      const anchor=host.querySelector('#anchor');
      check(anchor.parentElement.assignedSlot===inner.querySelector('slot'),'actual slotted ancestor');
      const elements={innerScroll:inner.querySelector('#innerScroll'),outerScroll:outer.querySelector('#outerScroll')};
      window.stop=core.listenToViewport(window,()=>{},e=>record.push(e.target.id),undefined,[anchor]);
      window.scrollAndWait=async name=>{
        const el=elements[name];const before=el.scrollTop;
        const event=new Promise((resolve,reject)=>{
          const timeout=setTimeout(()=>reject(Error('missing scroll event')),3000);
          el.addEventListener('scroll',()=>{clearTimeout(timeout);resolve()},{once:true});
        });
        el.scrollTop+=15;check(el.scrollTop>before,'scroll offset changed');
        await event;await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);
      };
    }''')
    for name in ('innerScroll', 'outerScroll'):
        page.evaluate('name=>scrollAndWait(name)', name)
    assert page.evaluate('record') == ['innerScroll', 'outerScroll']
    page.evaluate('stop();stop()')
    for name in ('innerScroll', 'outerScroll'):
        page.evaluate('name=>scrollAndWait(name)', name)
    assert page.evaluate('record') == ['innerScroll', 'outerScroll']


def visibility(page):
    page.evaluate('''()=>{
      document.body.innerHTML='<div id="anchor" style="height:20px">Anchor</div><div style="height:1800px"></div>';
      const anchor=document.querySelector('#anchor');
      window.stop=core.observeAnchorVisibility(anchor,()=>record.push('hidden'));
      window.visibleHistory=[];
      window.control=new IntersectionObserver(entries=>visibleHistory.push(entries[0].isIntersecting));control.observe(anchor);
    }''')
    page.wait_for_function('visibleHistory.at(-1)===true')
    assert page.evaluate('record') == []
    page.evaluate('scrollTo(0,1000)')
    page.wait_for_function('visibleHistory.at(-1)===false && record.length===1')
    assert page.evaluate('record') == ['hidden']
    page.evaluate('stop();stop();scrollTo(0,0)')
    page.wait_for_function('visibleHistory.at(-1)===true')
    page.evaluate('scrollTo(0,1000)')
    page.wait_for_function('visibleHistory.at(-1)===false')
    page.evaluate('()=>new Promise(requestAnimationFrame)')
    assert page.evaluate('record') == ['hidden']
    page.evaluate('control.disconnect()')


def scroll_lock(page):
    return page.evaluate('''()=>{
      document.body.innerHTML='<iframe></iframe><div style="height:1800px">Scrollable</div>';
      document.documentElement.style.setProperty('overflow-x','auto','important');
      document.body.style.setProperty('overflow-y','scroll');
      document.body.style.setProperty('padding-right','8.5px','important');
      document.body.style.setProperty('color','blue');
      const other=document.querySelector('iframe').contentDocument;
      const snapshot=d=>[d.documentElement,d.body].map(e=>['overflow-x','overflow-y','padding-right','color'].map(p=>[e.style.getPropertyValue(p),e.style.getPropertyPriority(p)]));
      const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
      const before=snapshot(document),otherBefore=snapshot(other);
      const width=Math.max(0,innerWidth-document.documentElement.clientWidth);
      const one=core.acquireScrollLock(document),two=core.acquireScrollLock(document),third=core.acquireScrollLock(other);
      const locked=d=>[d.documentElement,d.body].every(e=>['overflow-x','overflow-y'].every(p=>e.style.getPropertyValue(p)==='hidden'&&e.style.getPropertyPriority(p)==='important'));
      check(locked(document)&&locked(other),'both documents locked');
      check(parseFloat(document.body.style.paddingRight)===8.5+width,'actual scrollbar compensation');
      one();one();check(locked(document),'second handle retains lock');
      two();check(equal(snapshot(document),before),'style restoration');check(locked(other),'other document locked');
      const again=core.acquireScrollLock(document);one();two();check(locked(document),'old handles inert');
      again();third();third();check(equal(snapshot(document),before)&&equal(snapshot(other),otherBefore),'all styles restored');
      return {scrollbarWidth:width};
    }''')


def direct_shadow_root_event(page):
    page.evaluate('''()=>{
      document.body.innerHTML='<div id="outer"><div id="inner"></div></div>';
      const outerHost=document.querySelector('#outer'),innerHost=document.querySelector('#inner');
      const outer=outerHost.attachShadow({mode:'closed'}),inner=innerHost.attachShadow({mode:'closed'});
      outer.innerHTML='<section id="wrapper"><slot></slot></section><button id="outside">Outside</button>';
      inner.innerHTML='<div id="surface">Protected</div>';
      const wrapper=outer.querySelector('#wrapper'),surface=inner.querySelector('#surface');
      check(outer.querySelector('slot').assignedElements().includes(innerHost),'actual slot assignment');
      const event=new PointerEvent('pointerdown',{bubbles:true,composed:true});
      const stop=core.listenOutsideInteraction([wrapper,surface],e=>record.push(e),false);
      try {
        // Programmatic dispatch on a real ShadowRoot. The protected slot
        // ancestor is part of the composed path; no outside callback is due.
        for(let i=0;i<2;i++){
          inner.dispatchEvent(event);check(record.length===0,'protected root dispatch stays inside');
        }
        outer.querySelector('#outside').dispatchEvent(event);
        check(record.length===1 && record[0]===event,'same event can later be outside');
      } finally { stop(); }
    }''')


def unassigned_host_redispatch(page):
    page.evaluate('''()=>{
      document.body.innerHTML='<div id="outer"><div id="inner"></div></div>';
      const outerHost=document.querySelector('#outer'),innerHost=document.querySelector('#inner');
      const outer=outerHost.attachShadow({mode:'closed'}),inner=innerHost.attachShadow({mode:'closed'});
      outer.innerHTML='<div id="outerSurface">Protected outer</div>';
      inner.innerHTML='<div id="innerSurface">Protected inner</div>';
      const outerSurface=outer.querySelector('#outerSurface'),innerSurface=inner.querySelector('#innerSurface');
      check(innerHost.assignedSlot===null && innerHost.isConnected,'connected unassigned light host');
      const event=new PointerEvent('pointerdown',{bubbles:true,composed:true});
      const stop=core.listenOutsideInteraction([outerSurface,innerSurface],e=>record.push(e),false);
      try {
        // The unrendered light child can still receive a legal synthetic DOM
        // dispatch. Neither protected surface contains the target. Count
        // notifications only; the fallback delivery phase is not specified.
        innerHost.dispatchEvent(event);
        check(record.length===1 && record[0]===event,'one outside notification');
        innerHost.dispatchEvent(event);
        check(record.length===2 && record[1]===event,'one notification for each redispatch');
        innerSurface.dispatchEvent(event);
        check(record.length===2,'protected surface is inside');
      } finally { stop(); }
      innerHost.dispatchEvent(event);check(record.length===2,'retired subscription is inactive');
    }''')


def detached_shadow_scroll(page):
    page.evaluate('''()=>{
      // A detached shadow tree still belongs to this document. Dispatch a
      // synthetic scroll directly on its inner root: no Window is in the path.
      const outerHost=document.createElement('div'),outer=outerHost.attachShadow({mode:'closed'});
      const innerHost=document.createElement('div');outer.append(innerHost);
      const inner=innerHost.attachShadow({mode:'closed'}),anchor=document.createElement('div');inner.append(anchor);
      check(!anchor.isConnected && anchor.ownerDocument===document,'detached same-document anchor');
      const stop=core.listenToViewport(window,()=>{},event=>record.push(event),undefined,[anchor]);
      const local=new Event('scroll',{bubbles:true,composed:false});
      const crossing=new Event('scroll',{bubbles:true,composed:true});
      try {
        inner.dispatchEvent(local);
        check(record.length===1 && record[0]===local,'local root scroll once');
        inner.dispatchEvent(crossing);
        check(record.length===2 && record[1]===crossing,'cross-root scroll once');
        inner.dispatchEvent(crossing);
        check(record.length===3 && record[2]===crossing,'redispatch scroll once');
      } finally { stop();stop(); }
      inner.dispatchEvent(crossing);
      check(record.length===3,'retired scroll subscription inactive');
    }''')


CASES = {
    'native_reset': reset,
    'canceled_reset': lambda page: reset(page, True),
    'external_owner': external_owner,
    'radio_rename': lambda page: radio_reassociation(page, True),
    'radio_form': lambda page: radio_reassociation(page, False),
    'focus_tree': focus_tree,
    'keyboard_focus': keyboard_focus,
    'slotted_wrapper': lambda page: slotted_interaction(page, True),
    'slotted_outside': lambda page: slotted_interaction(page, False),
    'stopped_propagation': stopped_propagation,
    'detached_fallback': detached_fallback,
    'independent_subscriptions': independent_subscriptions,
    'viewport_resize': viewport_resize,
    'viewport_scroll': viewport_scroll,
    'visibility': visibility,
    'scroll_lock': scroll_lock,
    'direct_shadow_root_event': direct_shadow_root_event,
    'unassigned_host_redispatch': unassigned_host_redispatch,
    'detached_shadow_scroll': detached_shadow_scroll,
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--browser', choices=('chromium', 'firefox', 'webkit'), required=True)
    parser.add_argument('--executable-path', help='Optional local engine binary; not used by CI')
    parser.add_argument('--dist', type=Path, default=Path(__file__).resolve().parents[2] / 'dist')
    parser.add_argument('--case', action='append', choices=CASES)
    args = parser.parse_args()
    if not (args.dist / 'index.js').is_file():
        parser.error('Build the compiled package before running browser checks')
    entry = module_loader(args.dist)
    results = []
    with sync_playwright() as pw:
        options = {'headless': True}
        if args.executable_path:
            options['executable_path'] = args.executable_path
        browser = getattr(pw, args.browser).launch(**options)
        print('ENGINE', args.browser, browser.version, flush=True)
        for name in args.case or CASES:
            page = browser.new_page(viewport={'width': 800, 'height': 600})
            page.set_default_timeout(5000)
            try:
                page.set_content('<!doctype html><meta charset="utf-8"><title>Core contracts</title><body></body>')
                page.evaluate('''async url=>{
                  window.core=await import(url);window.record=[];
                  window.check=(condition,message)=>{if(!condition)throw Error(message)};
                }''', entry)
                detail = CASES[name](page)
                results.append({'case': name, 'status': 'passed', 'detail': detail})
                print('PASS', name, json.dumps(detail), flush=True)
            except Exception as error:
                results.append({'case': name, 'status': 'failed', 'error': str(error)})
                print('FAIL', name, traceback.format_exc(), flush=True)
            finally:
                page.close()
        browser.close()
    print('RESULT', json.dumps(results), flush=True)
    return int(any(r['status'] != 'passed' for r in results))


if __name__ == '__main__':
    raise SystemExit(main())
