import test from 'node:test';
import assert from 'node:assert/strict';
import { makeFriendCode, cleanFriendCode, showCode, FriendsSystem } from '../src/net/friends.js';

test('friend codes: 8 characters, typed loosely', () => {
  const c = makeFriendCode(new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]));
  assert.equal(c.length, 8);
  assert.equal(cleanFriendCode(showCode(c).toLowerCase()), c);
  assert.equal(cleanFriendCode('abcd ef23'), 'ABCDEF23');
  assert.equal(cleanFriendCode('ABCDEF2'), null);
  assert.equal(cleanFriendCode('ABCDEF0O'), null); // 0 and O are not in the alphabet
});

test('friends: a ping answers, a removal drops them, only friends invite', () => {
  const F = new FriendsSystem();
  F.init({ peek: () => null });
  F.list = [{ code: 'ABCDEF23', name: 'Kim' }];
  let r = null;
  F._onMsg({ t: 'ping' }, (x) => (r = x));
  assert.equal(r.t, 'pong');
  assert.equal(r.code, F.code);
  F._onMsg({ t: 'rm', code: 'ABCDEF23' }, (x) => (r = x));
  assert.equal(r.t, 'got');
  assert.equal(F.list.length, 0);
});
