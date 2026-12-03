// co-op M2 방 서버 시험. run_m2.js가 돌린다. 각 시험은 새 런타임(boot)에서 시작한다.
'use strict';
const assert = require('assert/strict');
const { boot } = require('./harness');

const T = [];
const test = (name, fn) => T.push({ name, fn });
const seats = room => room.players.map(p => p.seat);
const statusOf = (room, pid) => (room.players.find(p => p.playerId === pid) || {}).status;
const CODE_RE = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/;

// 1
test('01 create room', async () => {
  const w = await boot();
  const r = await w.create('세이버의 마스터');
  assert.equal(r.status, 201);
  const j = r.j;
  assert.equal(j.ok, true); assert.equal(j.v, 1); assert.equal(j.t, 'room_created');
  assert.match(j.code, CODE_RE);
  assert.match(j.rid, /^[A-Za-z0-9_-]{43}$/);
  assert.match(j.token, /^[A-Za-z0-9_-]{43}$/);
  assert.match(j.playerId, /^p_[A-Za-z0-9_-]{16}$/);
  assert.equal(j.seat, 0); assert.equal(j.host, true); assert.equal(j.max, 7);
  assert.deepEqual(j.room.players.map(p => [p.seat, p.name, p.host, p.status]), [[0, '세이버의 마스터', true, 'reserved']]);
  // 코드는 방마다 다르다
  const codes = new Set([j.code]);
  for (let i = 0; i < 30; i++) codes.add((await w.create('H' + i)).j.code);
  assert.equal(codes.size, 31);
  // 접속하면 welcome · 상태 connected
  const c = await w.connect(j.rid, j.token);
  const wel = c.of('welcome')[0];
  assert.ok(wel, 'welcome');
  assert.deepEqual(wel.you, { playerId: j.playerId, seat: 0, host: true });
  assert.equal(statusOf(wel.room, j.playerId), 'connected');
  // 잘못된 요청
  assert.equal((await w.create('')).status, 400);
  assert.equal((await w.create('<script>')).j.error, 'bad_name');
  assert.equal((await w.create('fuck you')).j.error, 'bad_name'); // 기존 badName 재사용
  assert.equal((await w.http('POST', '/api/coop/rooms', { v: 2, name: 'x' })).j.error, 'bad_version');
  assert.equal((await w.http('POST', '/api/coop/rooms', { v: 1, name: 'x', host: false })).j.error, 'unknown_field');
  assert.equal((await w.http('POST', '/api/coop/rooms', 'not json')).status, 400);
  assert.equal((await w.http('POST', '/api/coop/rooms', { v: 1, name: 'x'.repeat(2000) })).status, 413);
  assert.equal((await w.http('GET', '/api/coop/rooms')).status, 405);
  assert.equal(w.rt.errors.length, 0, String(w.rt.errors[0]));
});

// 2
test('02 join with a valid code', async () => {
  const w = await boot();
  const { host, code, rid } = await w.room(0);
  const j = await w.join(code, '란서');
  assert.equal(j.status, 200);
  assert.equal(j.j.t, 'joined'); assert.equal(j.j.seat, 1); assert.equal(j.j.host, false); assert.equal(j.j.rid, rid);
  assert.notEqual(j.j.playerId, host.playerId); assert.notEqual(j.j.token, host.token);
  // 방장에게 player_joined
  const pj = host.c.of('player_joined');
  assert.equal(pj.length, 1); assert.equal(pj[0].playerId, j.j.playerId); assert.equal(pj[0].seat, 1);
  assert.equal(statusOf(pj[0].room, j.j.playerId), 'reserved');
  // 코드는 소문자 · 공백 · 대시를 받아 준다
  const j2 = await w.join(' ' + code.slice(0, 4).toLowerCase() + '-' + code.slice(4) + ' ', '아처');
  assert.equal(j2.status, 200); assert.equal(j2.j.seat, 2);
  // 접속 → player_connected
  const c = await w.connect(rid, j.j.token);
  assert.equal(c.of('welcome')[0].you.seat, 1);
  const pc = host.c.of('player_connected');
  assert.equal(pc.length, 1); assert.equal(pc[0].playerId, j.j.playerId);
  assert.equal(statusOf(pc[0].room, j.j.playerId), 'connected');
});

// 3
test('03 reject an invalid code', async () => {
  const w = await boot();
  const { code } = await w.room(0);
  const before = w.env.COOP_ROOM.objs.size;
  // 형식이 틀림
  for (const bad of ['', 'abc', '12345678', 'OOOOOOOO', 'ABCDEFGHJ', 42, null, { x: 1 }, 'A'.repeat(100)]) {
    const r = await w.join(bad, 'x');
    assert.equal(r.status, 400, 'code ' + JSON.stringify(bad)); assert.equal(r.j.error, 'bad_code');
  }
  // 형식은 맞지만 없는 방
  let other = code; while (other === code) other = 'ABCDEFGH'.split('').sort(() => Math.random() - 0.5).join('');
  const r = await w.join(other, 'x');
  assert.equal(r.status, 404); assert.equal(r.j.error, 'no_room');
  // 없는 방 DO에는 아무것도 쓰지 않는다
  const empty = [...w.env.COOP_ROOM.objs.values()].filter(d => !d.store.size && d.alarmAt == null);
  assert.equal(w.env.COOP_ROOM.objs.size - before, 1); assert.equal(empty.length, 1);
  // WebSocket: 잘못된 rid / 없는 방
  assert.equal((await w.open('nope')).status, 400);
  const nr = await w.open('A'.repeat(43));
  assert.equal(nr.status, 404); assert.equal(nr.j.error, 'no_room');
});

// 4
test('04 fill all 7 seats', async () => {
  const w = await boot();
  const { host, ps, code } = await w.room(6);
  assert.deepEqual(ps.map(p => p.seat), [1, 2, 3, 4, 5, 6]);
  assert.equal(new Set([host.playerId, ...ps.map(p => p.playerId)]).size, 7);
  await host.c.say({ v: 1, t: 'sync' });
  const st = host.c.of('room_state').pop().room;
  assert.deepEqual(seats(st), [0, 1, 2, 3, 4, 5, 6]);
  assert.ok(st.players.every(p => p.status === 'connected'));
  assert.equal(st.players.filter(p => p.host).length, 1);
  // 동시에 들어와도 자리가 겹치지 않는다
  const w2 = await boot();
  const h2 = await w2.create('H');
  const many = await Promise.all(Array.from({ length: 12 }, (_, i) => w2.join(h2.j.code, 'C' + i)));
  const ok = many.filter(r => r.status === 200);
  assert.equal(ok.length, 6);
  assert.deepEqual(ok.map(r => r.j.seat).sort(), [1, 2, 3, 4, 5, 6]);
  assert.ok(many.filter(r => r.status !== 200).every(r => r.status === 409 && r.j.error === 'room_full'));
  void code;
});

// 5
test('05 reject an 8th player', async () => {
  const w = await boot();
  const { host, ps, code } = await w.room(6);
  const r = await w.join(code, '여덟');
  assert.equal(r.status, 409); assert.equal(r.j.error, 'room_full');
  // 연결이 끊긴 사람의 자리도 그 사람 것이다
  ps[0].c.drop(); await w.rt.idle();
  assert.equal((await w.join(code, '여덟')).status, 409);
  // 한 명이 나가면 그 자리를 쓴다
  await ps[2].c.say({ v: 1, t: 'leave' });
  const r2 = await w.join(code, '여덟');
  assert.equal(r2.status, 200); assert.equal(r2.j.seat, ps[2].seat);
  assert.equal((await w.join(code, '아홉')).status, 409);
  void host;
});

// 6
test('06 host identification and permissions', async () => {
  const w = await boot();
  const { host, ps } = await w.room(2);
  assert.equal(host.host, true); assert.ok(ps.every(p => p.host === false));
  const wp = ps[0].c.of('welcome')[0];
  assert.equal(wp.you.host, false); assert.equal(wp.room.hostId, host.playerId);
  assert.deepEqual(wp.room.players.filter(p => p.host).map(p => p.playerId), [host.playerId]);
  // 방장이 아닌 사람은 방을 닫을 수 없다
  await ps[0].c.say({ v: 1, t: 'close', id: 'c1' });
  const e = ps[0].c.of('error').pop();
  assert.equal(e.code, 'forbidden'); assert.equal(e.re, 'c1');
  assert.equal(ps[0].c.readyState, 1);
  assert.equal(host.c.of('room_closed').length, 0);
  // 클라이언트가 방장 · 자리 · playerId를 주장해도 받지 않는다
  for (const m of [{ v: 1, t: 'close', host: true }, { v: 1, t: 'close', playerId: host.playerId }, { v: 1, t: 'sync', seat: 0 }, { v: 1, t: 'leave', playerId: ps[1].playerId }]) {
    await ps[0].c.say(m);
    assert.equal(ps[0].c.of('error').pop().code, 'unknown_field');
  }
  assert.equal(host.c.of('room_closed').length, 0);
  assert.equal(ps[1].c.readyState, 1);
  // 다른 사람의 hello(이미 인증됨)로 자리 바꾸기도 안 된다
  await ps[0].c.say({ v: 1, t: 'hello', token: host.token });
  assert.equal(ps[0].c.of('error').pop().code, 'already_authenticated');
  // 방장은 떠날 수 없다(방장 넘기기 없음) — close만
  await host.c.say({ v: 1, t: 'leave' });
  assert.equal(host.c.of('error').pop().code, 'host_cannot_leave');
  assert.equal(host.c.readyState, 1);
});

// 7
test('07 leaving', async () => {
  const w = await boot();
  const { host, ps, rid, code } = await w.room(3);
  await ps[1].c.say({ v: 1, t: 'leave', id: 'bye' });
  assert.equal(ps[1].c.closed.code, 4000);
  for (const x of [host, ps[0], ps[2]]) {
    const m = x.c.of('player_left');
    assert.equal(m.length, 1); assert.equal(m[0].playerId, ps[1].playerId); assert.equal(m[0].reason, 'left');
    assert.ok(!m[0].room.players.some(p => p.playerId === ps[1].playerId));
  }
  // 토큰은 더 이상 쓸 수 없다
  const again = await w.connect(rid, ps[1].token);
  assert.equal(again.closed.code, 4003); assert.equal(again.of('error')[0].code, 'bad_token');
  // 자리는 비고 다음 사람이 가장 낮은 빈 자리를 받는다
  const j = await w.join(code, '새');
  assert.equal(j.j.seat, ps[1].seat);
  // 같은 leave를 다시 보내도(이미 닫힘) 아무 일 없음
  assert.throws(() => ps[1].c.send('{"v":1,"t":"leave"}'));
  assert.equal(w.rt.errors.length, 0);
});

// 8
test('08 unexpected disconnection', async () => {
  const w = await boot();
  const { host, ps, code } = await w.room(2);
  const seq0 = host.c.last().seq;
  ps[0].c.drop(); await w.rt.idle();
  const d = host.c.of('player_disconnected');
  assert.equal(d.length, 1); assert.equal(d[0].playerId, ps[0].playerId); assert.equal(d[0].seat, ps[0].seat);
  assert.equal(statusOf(d[0].room, ps[0].playerId), 'disconnected');
  assert.ok(d[0].seq > seq0);
  assert.equal(ps[1].c.of('player_disconnected').length, 1);
  // 자리는 그대로 (다음 사람은 다른 자리)
  const j = await w.join(code, '새');
  assert.notEqual(j.j.seat, ps[0].seat);
  // 방장이 끊겨도 방은 남고 방장도 바뀌지 않는다
  host.c.drop(); await w.rt.idle();
  const hd = ps[1].c.of('player_disconnected').pop();
  assert.equal(hd.playerId, host.playerId); assert.equal(hd.room.hostId, host.playerId); assert.equal(hd.room.status, 'open');
  // 정상 종료(close 1000)도 끊김으로 본다
  ps[1].c.close(1000); await w.rt.idle();
  assert.equal(w.rt.errors.length, 0);
});

// 9
test('09 reconnect with a valid token', async () => {
  const w = await boot();
  const { host, ps, rid } = await w.room(2);
  ps[0].c.drop(); await w.rt.idle();
  const c = await w.connect(rid, ps[0].token, 'h2');
  const wel = c.of('welcome')[0];
  assert.deepEqual(wel.you, { playerId: ps[0].playerId, seat: ps[0].seat, host: false });
  assert.equal(wel.re, 'h2');
  const rc = host.c.of('player_reconnected');
  assert.equal(rc.length, 1); assert.equal(rc[0].playerId, ps[0].playerId);
  assert.equal(statusOf(rc[0].room, ps[0].playerId), 'connected');
  assert.equal(c.of('player_reconnected').length, 0); // 자기에게는 welcome만
  // 방장도 같은 자리 · 같은 권한으로 돌아온다
  host.c.drop(); await w.rt.idle();
  const hc = await w.connect(rid, host.token);
  assert.equal(hc.of('welcome')[0].you.host, true);
  await hc.say({ v: 1, t: 'close' });
  assert.equal(c.of('room_closed').length, 1);
  // seq는 계속 늘어난다
  const sq = c.msgs().map(m => m.seq);
  assert.ok(sq.every((s, i) => i === 0 || s >= sq[i - 1]));
});

// 10
test('10 reject an invalid token', async () => {
  const w = await boot();
  const { host, rid } = await w.room(1);
  const other = await w.room(0); // 다른 방의 진짜 토큰
  for (const tok of ['x', 'A'.repeat(43), other.host.token, host.token.slice(0, -1) + (host.token.endsWith('A') ? 'B' : 'A')]) {
    const c = await w.connect(rid, tok);
    assert.equal(c.of('error')[0].code, 'bad_token', tok);
    assert.equal(c.closed.code, 4003);
    assert.equal(c.of('welcome').length, 0);
  }
  for (const bad of [{ v: 1, t: 'hello' }, { v: 1, t: 'hello', token: 123 }, { v: 1, t: 'hello', token: host.token, playerId: host.playerId }]) {
    const o = await w.open(rid);
    await o.c.say(bad);
    assert.equal(o.c.closed.code, 4004, JSON.stringify(bad));
  }
  // 인증 전에는 hello · ping 말고는 아무것도 안 된다
  const o = await w.open(rid);
  await o.c.say({ v: 1, t: 'ping', id: 'p' });
  assert.equal(o.c.of('pong')[0].re, 'p');
  await o.c.say({ v: 1, t: 'close' });
  assert.equal(o.c.closed.code, 4003); assert.equal(o.c.of('error')[0].code, 'not_authenticated');
  assert.equal(host.c.of('room_closed').length, 0);
  // hello를 끝내 보내지 않으면 15초 뒤 끊긴다
  const idle = await w.open(rid);
  await w.advance(14e3);
  assert.equal(idle.c.readyState, 1);
  await w.advance(2e3);
  assert.equal(idle.c.closed.code, 4008);
  // 실패한 시도는 방에 흔적을 남기지 않는다
  await host.c.say({ v: 1, t: 'sync' });
  assert.equal(host.c.of('room_state').pop().room.players.length, 2);
});

// 11
test('11 duplicate connections', async () => {
  const w = await boot();
  const { host, ps, rid } = await w.room(1);
  const before = host.c.received.length;
  const c2 = await w.connect(rid, ps[0].token);
  // 새 소켓이 이기고 옛 소켓은 'replaced'로 닫힌다
  assert.equal(ps[0].c.closed.code, 4001); assert.equal(ps[0].c.of('error').pop().code, 'replaced');
  assert.equal(c2.of('welcome').length, 1);
  // 다른 사람에게는 끊김 · 재접속 알림이 가지 않는다
  assert.equal(host.c.received.length, before);
  await host.c.say({ v: 1, t: 'sync' });
  assert.equal(statusOf(host.c.of('room_state').pop().room, ps[0].playerId), 'connected');
  // 두 소켓이 동시에 같은 토큰으로 hello
  const a = await w.open(rid), b = await w.open(rid);
  a.c.send(JSON.stringify({ v: 1, t: 'hello', token: ps[0].token }));
  b.c.send(JSON.stringify({ v: 1, t: 'hello', token: ps[0].token }));
  await w.rt.idle();
  const live = [c2, a.c, b.c].filter(x => x.readyState === 1);
  assert.equal(live.length, 1, 'exactly one live socket per player');
  assert.equal(live[0].of('welcome').length, 1);
  await host.c.say({ v: 1, t: 'sync' });
  const st = host.c.of('room_state').pop().room;
  assert.equal(st.players.length, 2); assert.equal(statusOf(st, ps[0].playerId), 'connected');
  // 같은 id의 메시지를 다시 보내면 다시 실행하지 않는다
  await live[0].say({ v: 1, t: 'sync', id: 'm1' });
  await live[0].say({ v: 1, t: 'sync', id: 'm1' });
  assert.equal(live[0].of('room_state').filter(m => m.re === 'm1').length, 1);
  assert.deepEqual(live[0].of('ack').pop(), { v: 1, seq: live[0].last().seq, t: 'ack', re: 'm1', dup: true });
  // 같은 이름으로 두 번 join하면 서로 다른 두 사람(자리 2개) — 토큰이 다르다
  const j1 = await w.join(host.code, '같은이름'), j2 = await w.join(host.code, '같은이름');
  assert.notEqual(j1.j.playerId, j2.j.playerId); assert.notEqual(j1.j.seat, j2.j.seat);
  // 소켓이 대체될 때 옛 소켓의 늦은 close 이벤트가 새 연결을 끊김으로 만들지 않는다
  await w.rt.idle();
  await host.c.say({ v: 1, t: 'sync' });
  assert.equal(statusOf(host.c.of('room_state').pop().room, ps[0].playerId), 'connected');
  assert.equal(host.c.of('player_disconnected').length, 0);
  assert.equal(w.rt.errors.length, 0);
});

// 12
test('12 room closure', async () => {
  const w = await boot();
  const { host, ps, rid, code } = await w.room(3);
  const anon = await w.open(rid);
  ps[2].c.drop(); await w.rt.idle();
  await host.c.say({ v: 1, t: 'close', id: 'end' });
  for (const x of [host, ps[0], ps[1]]) {
    const m = x.c.of('room_closed');
    assert.equal(m.length, 1); assert.equal(m[0].reason, 'host_closed'); assert.equal(m[0].room.status, 'closed');
    assert.equal(x.c.closed.code, 4002);
  }
  assert.equal(anon.c.closed.code, 4002);
  // 닫힌 방에는 들어갈 수도 다시 붙을 수도 없다
  const j = await w.join(code, '늦음');
  assert.equal(j.status, 410); assert.equal(j.j.error, 'room_closed');
  const o = await w.open(rid);
  assert.equal(o.status, 410);
  // 토큰은 무효
  const st = await w.obj(rid).store.get('room');
  assert.ok(Object.values(st.players).every(p => p.th === null));
  // 24시간 뒤 기록도 지워진다 → 없는 방
  await w.advance(24 * 3600e3 + 1);
  assert.equal(w.obj(rid).store.size, 0); assert.equal(w.obj(rid).alarmAt, null);
  assert.equal((await w.join(code, '늦음')).status, 404);
  // 방장이 끝내 접속하지 않으면 방은 닫힌다 (다른 사람에게 넘기지 않는다)
  const h2 = await w.create('H');
  const p2 = await w.join(h2.j.code, 'P');
  const c2 = await w.connect(h2.j.rid, p2.j.token);
  await w.advance(121e3);
  assert.equal(c2.of('room_closed')[0].reason, 'host_absent'); assert.equal(c2.closed.code, 4002);
  assert.equal(w.rt.errors.length, 0);
});

// 13
test('13 malformed and unauthorized messages', async () => {
  const w = await boot();
  const { host, ps } = await w.room(1);
  const cases = [
    ['not json', 'bad_json'], ['[]', 'bad_message'], ['null', 'bad_message'], ['"x"', 'bad_message'], ['5', 'bad_message'],
    [{ v: 2, t: 'sync' }, 'bad_version'], [{ t: 'sync' }, 'bad_version'], [{ v: '1', t: 'sync' }, 'bad_version'],
    [{ v: 1, t: 'nope' }, 'unknown_type'], [{ v: 1 }, 'unknown_type'], [{ v: 1, t: 'toString' }, 'unknown_type'], [{ v: 1, t: '__proto__' }, 'unknown_type'],
    [{ v: 1, t: 'sync', x: 1 }, 'unknown_field'], ['{"v":1,"t":"sync","__proto__":{"host":true}}', 'unknown_field'],
    [{ v: 1, t: 'sync', id: 'bad id!' }, 'bad_id'], [{ v: 1, t: 'sync', id: 7 }, 'bad_id'], [{ v: 1, t: 'sync', id: 'x'.repeat(33) }, 'bad_id'],
    ['x'.repeat(5000), 'too_big'],
  ];
  let k = 0;
  for (const [m, code] of cases) {
    if (k === 4) { // 5번째 위반이면 끊긴다 → 새로 접속해 이어 간다
      const cc = ps[0].c;
      await cc.say(m);
      assert.equal(cc.of('error').pop().code, code, JSON.stringify(m));
      assert.equal(cc.closed.code, 4004, 'strike limit');
      ps[0].c = await w.connect(ps[0].rid, ps[0].token);
      k = 0; continue;
    }
    const cc = ps[0].c;
    await cc.say(m);
    assert.equal(cc.of('error').pop().code, code, JSON.stringify(m));
    assert.equal(cc.readyState, 1);
    k++;
    if (k === 4) { await cc.say({ v: 1, t: 'sync' }); } // 정상 메시지는 위반 수를 지우지 않는다(소켓 단위)
  }
  // 바이너리 메시지
  const d = w.obj(ps[0].rid), srv = [...d.sockets].find(s => s.peer === ps[0].c);
  d.deliver(srv, 'message', new Uint8Array([1, 2, 3])); await w.rt.idle();
  assert.equal(ps[0].c.of('error').pop().code, 'bad_message');
  // 속도 제한: 10초에 40개 넘으면 끊긴다
  const f = await w.connect(ps[0].rid, ps[0].token);
  for (let i = 0; i < 45; i++) f.send('{"v":1,"t":"ping"}');
  await w.rt.idle();
  assert.equal(f.closed.code, 4004); assert.equal(f.of('error').pop().code, 'rate_limited');
  // 그동안 방장 소켓 · 방은 멀쩡하다
  assert.equal(host.c.readyState, 1);
  await host.c.say({ v: 1, t: 'sync' });
  assert.equal(host.c.of('room_state').pop().room.status, 'open');
  // 떠난 사람의 소켓(서버가 아직 모르는 경우)도 멤버 확인에 걸린다
  const j = await w.join(host.code, 'Z'); const zc = await w.connect(j.j.rid, j.j.token);
  const room = w.obj(j.j.rid).inst.room; delete room.players[j.j.playerId]; // 다른 경로로 사라졌다고 가정
  await zc.say({ v: 1, t: 'sync' });
  assert.equal(zc.closed.code, 4010); assert.equal(zc.of('error').pop().code, 'not_member');
  // HTTP: 다른 출처(Origin) · 업그레이드 없음 · 잘못된 메서드
  assert.equal((await w.http('POST', '/api/coop/rooms', { v: 1, name: 'x' }, { origin: 'https://evil.test' })).status, 403);
  assert.equal((await w.open(host.rid, { origin: 'https://evil.test' })).status, 403);
  assert.equal((await w.open(host.rid, { origin: 'https://cupnight.test' })).status, 101);
  assert.equal((await w.http('GET', '/api/coop/ws?rid=' + host.rid)).status, 426);
  assert.equal((await w.http('POST', '/api/coop/rooms/join', { v: 1, code: host.code, name: 'x', seat: 0 })).j.error, 'unknown_field');
  assert.equal((await w.http('GET', '/api/coop/unknown')).status, 404);
  // 토큰은 누구에게도 다른 사람에게 보이지 않는다 (해시도)
  const all = w.sockets.flatMap(s => s.received).join('\n');
  for (const t of [host.token, ps[0].token, j.j.token]) assert.ok(!all.includes(t), 'token leaked');
  assert.ok(!/"th"/.test(all), 'token hash leaked');
  const stored = JSON.stringify([...d.store.values()]);
  for (const t of [host.token, ps[0].token]) assert.ok(!stored.includes(t), 'raw token stored');
  assert.equal(w.rt.errors.length, 0, String(w.rt.errors[0]));
});

// 14
test('14 persistence across DO restart and hibernation', async () => {
  const w = await boot();
  const { host, ps, rid, code } = await w.room(2);
  const d = w.obj(rid);
  // (a) 잠들기(hibernation): 메모리만 사라지고 소켓 · 첨부는 남는다
  d.hibernate();
  await ps[0].c.say({ v: 1, t: 'sync', id: 's1' });
  assert.equal(d.instances, 2);
  const st = ps[0].c.of('room_state').pop();
  assert.equal(st.re, 's1'); assert.ok(st.room.players.every(p => p.status === 'connected'));
  d.hibernate();
  ps[1].c.drop(); await w.rt.idle();
  assert.equal(host.c.of('player_disconnected').pop().playerId, ps[1].playerId);
  // (b) 재시작: 소켓은 모두 끊기고 저장만 남는다
  const seqBefore = host.c.last().seq;
  d.restart();
  assert.equal(host.c.closed.code, 1006); assert.equal(ps[0].c.closed.code, 1006);
  const h = await w.connect(rid, host.token);
  const wel = h.of('welcome')[0];
  assert.deepEqual(wel.you, { playerId: host.playerId, seat: 0, host: true });
  assert.ok(wel.seq >= seqBefore);
  assert.deepEqual(wel.room.players.map(p => [p.seat, p.name, p.host]), [[0, 'Host', true], [1, 'P1', false], [2, 'P2', false]]);
  // 서버가 끊김을 몰랐던 사람도 지금은 connected가 아니다
  assert.equal(statusOf(wel.room, ps[0].playerId), 'disconnected');
  const p0 = await w.connect(rid, ps[0].token);
  assert.equal(p0.of('welcome')[0].you.seat, 1);
  assert.equal(h.of('player_reconnected').pop().playerId, ps[0].playerId);
  // 코드로 들어오기 · 예약 자리 만료(알람)도 재시작 뒤 이어진다
  const j = await w.join(code, '예약');
  assert.equal(j.j.seat, 3);
  d.restart();
  await w.advance(121e3);
  const raw = d.store.get('room');
  assert.ok(!raw.players[j.j.playerId], 'reserved seat expired after restart');
  assert.equal(Object.keys(raw.players).length, 3);
  // 아무도 없는 열린 방은 하루 뒤 지워진다
  await w.advance(24 * 3600e3);
  assert.equal(d.store.size, 0);
  assert.equal((await w.join(code, 'x')).status, 404);
  assert.equal(w.rt.errors.length, 0);
});

// 기존 경로가 그대로인지
test('15 existing routes unchanged', async () => {
  const w = await boot();
  const h = await w.http('GET', '/api/health');
  assert.equal(h.status, 200); assert.equal(h.j.ok, true);
  const nf = await w.http('GET', '/api/does-not-exist');
  assert.equal(nf.status, 404); assert.deepEqual(nf.j, { ok: false, error: 'not_found' });
  assert.equal((await w.http('GET', '/api/coop')).j.error, 'not_found'); // /api/coop/ 아래만 새 경로
  assert.equal((await w.http('GET', '/api/life')).status, 405);
  const a = await w.http('GET', '/index.html');
  assert.equal(await a.r.text(), 'ASSET /index.html');
  // COOP_ROOM 바인딩이 없으면 coop만 꺼진다
  const off = await boot({ noCoop: true });
  assert.equal((await off.create('x')).status, 503);
  assert.equal((await off.http('GET', '/api/health')).status, 200);
  // 속도 제한(기존 env.RL)을 쓴다
  const rl = await boot({ limit: 2 });
  assert.equal((await rl.create('a')).status, 201); assert.equal((await rl.create('b')).status, 201);
  assert.equal((await rl.create('c')).status, 429);
  assert.ok([...rl.env.RL.counts.keys()].every(k => k.startsWith('coop_')));
});

module.exports = T;
