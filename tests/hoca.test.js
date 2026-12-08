import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultState, addPerson, addHoca, isHoca, displayName, assign, assignDirect, cancel, passOn, promoteAll, allowedSeniorities, queueOf, nextPerson } from '../js/rotation.js';

function team() {
  let s = defaultState();
  s = addPerson(s, { id: 'bas1', name: 'Başasistan', seniorityId: 'bas' });
  s = addPerson(s, { id: 'ali', name: 'Ali', seniorityId: 'k5' });
  s = addPerson(s, { id: 'ayse', name: 'Ayşe', seniorityId: 'k5' });
  s = addPerson(s, { id: 'deniz', name: 'Deniz', seniorityId: 'k4' });
  s = addHoca(s, { id: 'hoca1', name: 'Örnek Hoca', title: 'Doç. Dr.' });
  return s;
}

test('hoca eklenir: rolü hoca, kıdemi yok, hiçbir sıraya girmez', () => {
  const s = team();
  const h = s.people.find((p) => p.id === 'hoca1');
  assert.equal(h.role, 'hoca');
  assert.equal(h.title, 'Doç. Dr.');
  assert.equal(h.seniorityId, null);
  assert.ok(isHoca(h));
  assert.ok(!isHoca(s.people.find((p) => p.id === 'ali')));
  for (const sen of s.seniorities) assert.ok(!queueOf(s, sen.id).some((p) => p.id === 'hoca1'));
  assert.equal(displayName(h), 'Doç. Dr. Örnek Hoca');
  assert.equal(displayName(s.people.find((p) => p.id === 'ali')), 'Ali');
});

test('hoca her kıdeme (başasistan dahil) görev verebilir', () => {
  const s = team();
  assert.deepEqual(allowedSeniorities(s, 'hoca1'), s.seniorities.map((x) => x.id));
});

test('elle görev: seçilen kişiye verilir, sıra göstergesi değişmez', () => {
  let s = team();
  s = assign(s, 'patoloji', 'k5', { by: 'X' }).state; // sıra: Ali aldı, sıradaki Ayşe
  const before = s.pointers;
  const r = assignDirect(s, 'patoloji', 'ali', { id: 'm1', by: 'Doç. Dr. Örnek Hoca', byId: 'hoca1', note: 'acil', dueDate: '2026-12-10', now: 1000 });
  assert.equal(r.state.pointers, before);
  assert.equal(nextPerson(r.state, 'patoloji', 'k5').id, 'ayse');
  const a = r.assignment;
  assert.equal(a.id, 'm1');
  assert.equal(a.personId, 'ali');
  assert.equal(a.personName, 'Ali');
  assert.equal(a.seniorityId, 'k5');
  assert.equal(a.seniorityName, '5. kıdem');
  assert.equal(a.typeName, 'Patoloji yazmak');
  assert.equal(a.manual, true);
  assert.equal(a.pointer, null);
  assert.equal(a.status, 'aktif');
  assert.equal(a.note, 'acil');
  assert.equal(a.dueDate, '2026-12-10');
  assert.equal(a.byId, 'hoca1');
});

test('elle görev: izinli kişiye de verilebilir (hocanın kararı)', () => {
  let s = team();
  s = { ...s, people: s.people.map((p) => (p.id === 'ali' ? { ...p, active: false } : p)) };
  assert.equal(assignDirect(s, 'patoloji', 'ali', { id: 'm2' }).assignment.personId, 'ali');
});

test('elle görev: hocaya, bilinmeyen kişiye ya da türe verilemez', () => {
  const s = team();
  assert.throws(() => assignDirect(s, 'patoloji', 'hoca1', {}), /hoca/i);
  assert.throws(() => assignDirect(s, 'patoloji', 'yok', {}), /bulunamadı/);
  assert.throws(() => assignDirect(s, 'yok', 'ali', {}), /bulunamadı/);
});

test('elle görev iptal edilince sıra göstergesine dokunulmaz', () => {
  let s = assign(team(), 'patoloji', 'k5', {}).state;
  const r = assignDirect(s, 'patoloji', 'ayse', { id: 'm3' });
  const c = cancel(r.state, r.assignment);
  assert.equal(c.restored, false);
  assert.deepEqual(c.state.pointers, s.pointers);
  assert.deepEqual(c.patch, { status: 'iptal' });
});

test('elle görev sonrakine aktarılamaz', () => {
  const s = team();
  const r = assignDirect(s, 'patoloji', 'ali', { id: 'm4' });
  assert.throws(() => passOn(r.state, r.assignment), /Elle verilen/);
});

test('yeni dönem: hocalar ekipte kalır', () => {
  const s = promoteAll(team());
  const h = s.people.find((p) => p.id === 'hoca1');
  assert.ok(h);
  assert.equal(h.seniorityId, null);
  assert.ok(!s.people.some((p) => p.id === 'bas1'));
  assert.equal(s.people.find((p) => p.id === 'ali').seniorityId, 'k4');
});
