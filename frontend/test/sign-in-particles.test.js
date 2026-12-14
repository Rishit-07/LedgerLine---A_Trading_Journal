import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { AUTH_PARTICLE_SHAPES, AUTH_PARTICLE_PALETTES, authParticlePhase, authParticleSurface } from '../src/pages/sign-in-particles.js';

test('all six approved shapes have a stationary beginning and return to the serif mark', () => {
  assert.deepEqual(AUTH_PARTICLE_SHAPES,['mark','candles','journal','trend','allocation','shield']);
  for(let index=0;index<AUTH_PARTICLE_SHAPES.length;index++) {
    const hold=authParticlePhase(index*2200+300);
    assert.equal(hold.index,index);
    assert.equal(hold.next,(index+1)%6);
    assert.ok(hold.progress<.30);
  }
  assert.deepEqual(authParticlePhase(13200),{index:0,next:1,progress:0});
  assert.deepEqual(AUTH_PARTICLE_PALETTES.light,['#233bbf','#3c54d8','#6073e4','#8294ea']);
  assert.deepEqual(AUTH_PARTICLE_PALETTES.dark,['#7c96ff','#91a8ff','#a8baff','#627ee8']);
});

test('mobile signup alone selects the compact L; the first email state never validates hidden fields',()=>{
  assert.equal(authParticleSurface(true,true),'small');
  for(const [signup,phone] of [[false,true],[false,false],[true,false]]) assert.equal(authParticleSurface(signup,phone),'full');
  const html=readFileSync(new URL('../src/pages/sign-in.html',import.meta.url),'utf8');
  assert.match(html,/aria-expanded="false" aria-controls="auth-email-panel"/);
  assert.match(html,/id="auth-email-panel" data-email-panel hidden/);
  assert.match(html,/id="auth-email"[^>]*required disabled/);
  assert.match(html,/id="auth-password"[^>]*required disabled/);
  assert.match(html,/id="auth-error"[^>]*role="alert"/);
});
