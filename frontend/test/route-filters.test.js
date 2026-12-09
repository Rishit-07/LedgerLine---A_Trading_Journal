import test from 'node:test';
import assert from 'node:assert/strict';
import { bindRouteFilter, filterTriggerLabel, routeFilterTrigger } from '../src/components/route-filters.js';

test('filter trigger has a native disclosure, decorative funnel and no automatic glyph', () => {
  const markup=routeFilterTrigger();
  assert.match(markup,/^<summary\b/);
  assert.match(markup,/data-no-icon/);
  assert.match(markup,/<svg[^>]+aria-hidden="true"/);
  assert.match(markup,/route-filter-count[^>]+hidden/);
  assert.equal(filterTriggerLabel('Trade filters',0,''),'Trade filters');
  assert.equal(filterTriggerLabel('Feed filters',1,'Following'),'Feed filters, 1 active, Following');
});

test('filter count, name, tooltip, selected text and Escape focus stay in sync', () => {
  const badge={hidden:true,textContent:''};
  const attrs=new Map();
  let focused=false;
  const trigger={
    setAttribute(name,value){attrs.set(name,value);},
    toggleAttribute(name,yes){if(yes)attrs.set(name,'');else attrs.delete(name);},
    focus(){focused=true;},
  };
  const option={};
  const details={
    open:true,
    ownerDocument:{activeElement:option},
    contains(element){return element===option;},
    querySelector(selector){return selector==='summary'?trigger:badge;},
    addEventListener(name,listener){if(name==='keydown')this.keydown=listener;},
  };
  const current={textContent:''};
  const controller=bindRouteFilter(details,'Trade filters',current);
  controller.set({count:2,selection:'Forex, Wins'});
  assert.equal(attrs.get('aria-label'),'Trade filters, 2 active, Forex, Wins');
  assert.equal(trigger.title,attrs.get('aria-label'));
  assert.ok(attrs.has('data-filter-active'));
  assert.equal(badge.textContent,'2');
  assert.equal(badge.hidden,false);
  assert.equal(current.textContent,'Forex, Wins');
  const event={key:'Escape',preventDefault(){this.defaultPrevented=true;},stopPropagation(){this.stopped=true;}};
  details.keydown(event);
  assert.equal(details.open,false);
  assert.equal(focused,true);
  assert.equal(event.defaultPrevented,true);
  assert.equal(event.stopped,true);
  controller.set();
  assert.equal(badge.hidden,true);
  assert.equal(attrs.has('data-filter-active'),false);
  assert.equal(current.textContent,'');
});
