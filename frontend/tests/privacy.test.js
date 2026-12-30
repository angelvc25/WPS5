'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const source = name => readFileSync(path.join(__dirname, '../worker guide', name), 'utf8');
const worker = new Function(source('index.js').replace('export default {', 'const worker = {') + '\nreturn worker;')();

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, username TEXT, display_name TEXT, avatar_url TEXT,
      cover_url TEXT, bio TEXT, steam_id TEXT, library_visibility TEXT, created_at TEXT,
      updated_at TEXT, last_seen_at TEXT);
    CREATE TABLE sessions (id TEXT, user_id TEXT, token_hash TEXT, expires_at TEXT);
    CREATE TABLE friendships (id TEXT, requester_id TEXT, addressee_id TEXT, status TEXT,
      created_at TEXT, updated_at TEXT);
    CREATE TABLE user_libraries (user_id TEXT, library_json TEXT);
    CREATE TABLE user_trophies (user_id TEXT, trophies_json TEXT);
    INSERT INTO friendships VALUES
      ('1','friend','owner','accepted','2026','2026'),
      ('2','owner','visitor','pending','2026','2026'),
      ('3','visitor','friend','accepted','2026','2026');
  `);
  const token = id => id.padEnd(64, '_');
  for (const id of ['owner', 'friend', 'visitor']) {
    db.prepare('INSERT INTO users VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
      id, id, 'Name-' + id, 'photo', 'cover', 'description', '123', 'private', '2026', '2026', '2026'
    );
    db.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?)').run(
      id, id, createHash('sha256').update(token(id)).digest('base64'), '2999'
    );
  }
  db.exec(source('privacy.sql'));
  const DB = {
    prepare(sql) {
      const stmt = db.prepare(sql);
      return { bind: (...args) => ({
        first: () => stmt.get(...args),
        run: () => stmt.run(...args),
        all: () => ({ results: stmt.all(...args) }),
      }) };
    },
  };
  return async (id, route, patch, status = 200) => {
    const response = await worker.fetch(new Request('https://test.invalid' + route, {
      headers: { Authorization: 'Bearer ' + token(id), 'Content-Type': 'application/json' },
      method: patch ? 'PATCH' : 'GET',
      body: JSON.stringify(patch),
    }), { DB });
    const result = await response.json();
    assert.equal(response.status, status, route + ' ' + JSON.stringify(result));
    return result;
  };
}

test('D1 migration preserves trophy privacy and PATCH validates each setting', async t => {
  const call = fixture(t);
  const before = (await call('owner', '/auth/me')).user;
  assert.equal(before.trophiesVisibility, 'private');
  assert.equal(before.profileVisibility, 'public');
  assert.equal(before.statusVisibility, 'public');
  await call('owner', '/users/me', { profileVisibility: 'private', statusVisibility: 'invalid' }, 400);
  const after = (await call('owner', '/users/me', { libraryVisibility: 'public' })).user;
  assert.equal(after.profileVisibility, 'public');
  assert.equal(after.trophiesVisibility, 'private');
  assert.equal(after.libraryVisibility, 'public');
});

test('Profile, games, trophies and presence have independent audiences', async t => {
  const call = fixture(t);
  await call('owner', '/users/me', { profileVisibility: 'friends', libraryVisibility: 'private',
    trophiesVisibility: 'public', statusVisibility: 'friends' });
  for (const id of ['owner', 'friend', 'visitor']) {
    const { user } = await call(id, '/users/owner');
    assert.equal(user.bio, id === 'visitor' ? null : 'description');
    assert.equal(Boolean(user.lastSeenAt), id !== 'visitor');
    assert.equal((await call(id, '/library/owner')).visible, id === 'owner');
    assert.equal((await call(id, '/trophies/owner')).visible, true);
  }
  await call('owner', '/users/me', { profileVisibility: 'private', libraryVisibility: 'public',
    trophiesVisibility: 'friends', statusVisibility: 'private' });
  const friend = (await call('friend', '/friends')).friends.find(f => f.user.id === 'owner').user;
  assert.equal(friend.lastSeenAt, null);
  assert.equal(friend.avatarUrl, null);
  assert.equal(friend.steamId, null);
  assert.equal((await call('visitor', '/library/owner')).visible, true);
  assert.equal((await call('visitor', '/trophies/owner')).visible, false);
  assert.equal((await call('friend', '/trophies/owner')).visible, true);
});

test('Search, discovery, requests and mutual friends respect profile and status settings', async t => {
  const call = fixture(t);
  await call('owner', '/users/me', { profileVisibility: 'friends', statusVisibility: 'private' });
  const search = await call('visitor', '/users/search?q=owner');
  assert.equal(search.users[0].displayName, 'owner');
  assert.equal(search.users[0].coverUrl, null);
  assert.equal((await call('visitor', '/users/search?q=Name-owner')).users.length, 0);
  assert.equal((await call('visitor', '/users/discover')).users.some(u => u.id === 'owner'), false);
  const suggestion = (await call('friend', '/users/discover')).users.find(u => u.id === 'owner');
  assert.equal(suggestion.displayName, 'Name-owner');
  assert.equal(suggestion.lastSeenAt, null);
  const request = (await call('visitor', '/friends/requests')).requests[0].user;
  assert.equal(request.bio, null);
  assert.equal(request.lastSeenAt, null);
  assert.deepEqual((await call('visitor', '/users/owner/mutual-friends')).mutual, []);
  await call('owner', '/users/me', { profileVisibility: 'public' });
  await call('friend', '/users/me', { statusVisibility: 'private' });
  assert.equal((await call('visitor', '/users/owner/mutual-friends')).mutual[0].lastSeenAt, null);
});
