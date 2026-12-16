'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const net = require('node:net');
const path = require('node:path');
const WebSocket = require('ws');

async function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(error => error ? reject(error) : resolve(port));
    });
  });
}

class Peer {
  constructor(url) {
    this.messages = [];
    this.waiters = [];
    this.ws = new WebSocket(url);
    this.ws.on('message', raw => {
      let message;
      try { message = JSON.parse(raw.toString()); } catch { return; }
      this.messages.push(message);
      this.waiters = this.waiters.filter(waiter => {
        if (waiter.predicate(message)) {
          clearTimeout(waiter.timer);
          waiter.resolve(message);
          return false;
        }
        return true;
      });
    });
    this.ws.on('error', error => {
      this.waiters.forEach(waiter => {
        clearTimeout(waiter.timer);
        waiter.reject(error);
      });
      this.waiters = [];
    });
  }

  async opened() {
    if (this.ws.readyState === WebSocket.OPEN) return;
    await new Promise((resolve, reject) => {
      this.ws.once('open', resolve);
      this.ws.once('error', reject);
    });
  }

  wait(type, predicate = () => true, timeoutMs = 5000) {
    const found = this.messages.find(message => message.type === type && predicate(message));
    if (found) return Promise.resolve(found);
    return new Promise((resolve, reject) => {
      const waiter = {
        predicate: message => message.type === type && predicate(message),
        resolve,
        reject,
        timer: setTimeout(() => {
          this.waiters = this.waiters.filter(item => item !== waiter);
          reject(new Error('Timed out waiting for WebSocket message: ' + type));
        }, timeoutMs)
      };
      this.waiters.push(waiter);
    });
  }

  send(type, data = {}) {
    assert.equal(this.ws.readyState, WebSocket.OPEN, 'WebSocket must be open');
    this.ws.send(JSON.stringify({ type, ...data }));
  }

  async close() {
    if (this.ws.readyState === WebSocket.CLOSED) return;
    await new Promise(resolve => {
      this.ws.once('close', resolve);
      try { this.ws.close(); } catch { resolve(); }
    });
  }
}

async function waitForHealth(port, child) {
  const url = 'http://127.0.0.1:' + port + '/health';
  for (let attempt = 0; attempt < 60; attempt++) {
    if (child.exitCode !== null) throw new Error('Online server exited: ' + child.exitCode);
    try {
      const response = await fetch(url);
      if (response.ok) return response.json();
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Online server did not become healthy');
}

test('online room, roles, relay, state and host-disconnect flow', { timeout: 25000 }, async () => {
  const port = await freePort();
  const root = path.resolve(__dirname, '..');
  const child = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'ignore', 'pipe']
  });
  const peers = [];
  try {
    const health = await waitForHealth(port, child);
    assert.equal(health.ok, true);
    const page = await fetch('http://127.0.0.1:' + port + '/');
    assert.equal(page.status, 404, 'relay server must not host the game website');

    const connect = async () => {
      const peer = new Peer('ws://127.0.0.1:' + port);
      peers.push(peer);
      await peer.opened();
      await peer.wait('connected');
      return peer;
    };

    const host = await connect();
    const first = await connect();
    const second = await connect();

    host.send('create_room', { name: 'Host' });
    const created = await host.wait('room_joined');
    const code = created.room.code;

    first.send('join_room', { name: 'PlayerOne', code });
    const firstJoined = await first.wait('room_joined');

    host.send('start');
    const tooFewPlayers = await host.wait('error', message => /3명/.test(message.message));
    assert.match(tooFewPlayers.message, /3명/);

    second.send('join_room', { name: 'PlayerTwo', code });
    const secondJoined = await second.wait('room_joined');
    first.send('ready', { ready: true });
    second.send('ready', { ready: true });
    await host.wait('room_state', message =>
      message.room.players.length === 3 && message.room.players.every(player => player.ready)
    );

    host.send('start');
    const starts = await Promise.all([
      host.wait('game_start'),
      first.wait('game_start'),
      second.wait('game_start')
    ]);
    assert.equal(starts[0].players.length, 3);
    assert.equal(starts[0].settings.impostors, 1);
    assert.equal(starts.filter(message => message.yourRole === 'impostor').length, 1);
    for (const message of starts) {
      assert.equal(message.players.length, 3);
      if (message.yourRole === 'crew' && message.you !== created.you) assert.equal(message.impostorIds, undefined);
      else assert.equal(message.impostorIds.length, 1);
    }

    const initialPositions = await host.wait('game_positions', message =>
      message.players.some(player => player.id === firstJoined.you)
    );
    const initialPosition = initialPositions.players.find(player => player.id === firstJoined.you);
    first.send('game_input', { keys: ['w', 'arrowleft', 'not-a-key'] });
    const movedPositions = await host.wait('game_positions', message => {
      const player = message.players.find(item => item.id === firstJoined.you);
      return player && player.x < initialPosition.x - 2 && player.y < initialPosition.y - 2;
    });
    const movedPlayer = movedPositions.players.find(player => player.id === firstJoined.you);
    assert.ok(movedPlayer.x < initialPosition.x - 2 && movedPlayer.y < initialPosition.y - 2,
      'the realtime server calculates player coordinates and broadcasts them to every client');
    first.send('game_input', { keys: [] });

    second.send('game_command', { command: 'meeting_chat', data: { text: '테스트 메시지' } });
    const command = await host.wait('game_command', message => message.command.playerId === secondJoined.you);
    assert.equal(command.command.command, 'meeting_chat');
    assert.equal(command.command.data.text, '테스트 메시지');

    second.send('game_command', { command: 'inject_role', data: { role: 'impostor' } });
    const rejected = await second.wait('error', message => /허용되지 않은/.test(message.message));
    assert.match(rejected.message, /허용되지 않은/);

    host.send('game_state', { state: { mode: 'playing', actors: [], tasks: [] } });
    const state = await first.wait('game_state', message => message.state.mode === 'playing');
    assert.equal(state.state.mode, 'playing');

    await host.close();
    await Promise.all([
      first.wait('game_aborted'),
      second.wait('game_aborted')
    ]);
    const transferred = await first.wait('room_state', message =>
      message.room.hostId === firstJoined.you && message.room.started === false
    );
    assert.equal(transferred.room.players.length, 2);
  } finally {
    await Promise.all(peers.map(peer => peer.close().catch(() => {})));
    child.kill();
  }
});

test('room capacity is 15 players including the host', { timeout: 20000 }, async () => {
  const port = await freePort();
  const child = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'ignore', 'pipe']
  });
  const peers = [];
  try {
    await waitForHealth(port, child);
    const connect = async () => {
      const peer = new Peer('ws://127.0.0.1:' + port);
      peers.push(peer);
      await peer.opened();
      await peer.wait('connected');
      return peer;
    };
    const host = await connect();
    host.send('create_room', { name: 'Host' });
    const created = await host.wait('room_joined');
    const code = created.room.code;
    assert.equal(created.room.players.length, 1);
    assert.equal(created.room.maxPlayers, 15);

    for (let i = 0; i < 14; i++) {
      const guest = await connect();
      guest.send('join_room', { name: 'Guest' + (i + 1), code });
      const joined = await guest.wait('room_joined');
      assert.equal(joined.room.players.length, i + 2);
    }

    const extra = await connect();
    extra.send('join_room', { name: 'Guest16', code });
    const rejected = await extra.wait('error', message => /가득 찼습니다/.test(message.message));
    assert.match(rejected.message, /가득 찼습니다/);
    assert.equal(host.messages.filter(message =>
      message.type === 'room_state' && message.room.players.length === 15
    ).length > 0, true);
  } finally {
    await Promise.all(peers.map(peer => peer.close().catch(() => {})));
    child.kill();
  }
});

