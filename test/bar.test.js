import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { barPipe, createBar } from '../host/bar.js';

const pipe = (name) => barPipe(`teste-${process.pid}-${name}`);

/** Uma barra de mentira: conecta no pipe e junta as linhas recebidas. */
function client(pipePath) {
  const socket = net.connect(pipePath);
  socket.setEncoding('utf8');
  const rows = [];
  let buffer = '';
  const waiting = [];
  socket.on('data', (chunk) => {
    buffer += chunk;
    for (let index = buffer.indexOf('\n'); index >= 0; index = buffer.indexOf('\n')) {
      rows.push(JSON.parse(buffer.slice(0, index)));
      buffer = buffer.slice(index + 1);
    }
    while (waiting.length && waiting[0].count <= rows.length) waiting.shift().resolve();
  });
  const next = (count) => new Promise((resolve) => (rows.length >= count ? resolve() : waiting.push({ count, resolve })));
  return { socket, rows, next, ready: new Promise((resolve, reject) => socket.once('connect', resolve).once('error', reject)) };
}

const until = async (check) => {
  for (let tries = 0; tries < 100 && !check(); tries++) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(check());
};

test('barra de estudo: recebe o estado ao conectar e a cada mudança, e só os comandos válidos viram eventos', async () => {
  const events = [];
  const address = pipe('estado');
  const bar = createBar((event) => events.push(event), { pipe: address });
  try {
    const state = {
      focusMinutes: 30,
      accent: '#E0383E',
      topics: [
        { id: 'a', title: 'Índices no Postgres', group: 'Estudando', meta: 'Banco de Dados · 40%', color: '#0EA5E9', href: '#/estudar/a', focusable: true, active: true },
        { id: 'b', title: 'Tópico', group: 'Para pesquisar', href: '#/item/b" --flag', color: 'red; x', extra: 'x' },
        { title: 'sem id' },
      ],
      focus: { itemId: 'a', title: 'Índices no Postgres', phase: 'focus', paused: false, endsAt: 1_700_000_000_000, remainingMs: 0, totalMs: 1_800_000 },
    };
    assert.deepEqual(await bar.update(state), { listening: true });
    const one = client(address);
    await one.ready;
    await one.next(1);
    assert.deepEqual(one.rows[0].topics.map((topic) => [topic.id, topic.href, topic.focusable, topic.color]), [
      ['a', '#/estudar/a', true, '#0EA5E9'],
      // Link que não é da Sinapse não vai para a barra (ela monta a linha de comando do Chrome com ele), nem cor que
      // não é #rrggbb.
      ['b', '', false, ''],
    ]);
    assert.deepEqual(one.rows[0].focus, state.focus);
    assert.equal(one.rows[0].focusMinutes, 30);
    // A cor de destaque escolhida na Sinapse vai em minúsculas; fora de #rrggbb, vazia (a barra segue o Windows).
    assert.equal(one.rows[0].accent, '#e0383e');

    await bar.update({ ...state, focus: null, accent: 'red' });
    await one.next(2);
    assert.equal(one.rows[1].focus, null);
    assert.equal(one.rows[1].accent, '');

    // Cada clique da barra é uma conexão curta: manda a linha e fecha.
    const click = client(address);
    await click.ready;
    click.socket.end(['{"command":"focus","id":"a"}', '{"command":"pause"}', '{"command":"rm","id":"a"}', 'não é json', `{"command":"open","id":"${'x'.repeat(201)}"}`, '{"command":"open","id":"b"}'].join('\n'));
    await until(() => events.length === 3);
    assert.deepEqual(events, [
      { event: 'bar', command: 'focus', itemId: 'a' },
      { event: 'bar', command: 'pause', itemId: '' },
      { event: 'bar', command: 'open', itemId: 'b' },
    ]);
    one.socket.destroy();
  } finally {
    await bar.close();
  }
});

test('barra de estudo: com duas janelas da Sinapse, a segunda assume o pipe quando a primeira fecha', async () => {
  const address = pipe('troca');
  const first = createBar(() => {}, { pipe: address });
  const second = createBar(() => {}, { pipe: address, retryMs: 30 });
  try {
    assert.deepEqual(await first.update({ topics: [{ id: 'primeira' }] }), { listening: true });
    assert.deepEqual(await second.update({ topics: [{ id: 'segunda' }] }), { listening: false });
    await first.close();
    // A segunda tenta de novo sozinha (retryMs) e passa a atender.
    let listening = false;
    for (let tries = 0; tries < 100 && !listening; tries++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      ({ listening } = await second.update({ topics: [{ id: 'segunda' }] }));
    }
    assert.ok(listening);
    const bar = client(address);
    await bar.ready;
    await bar.next(1);
    assert.equal(bar.rows[0].topics[0].id, 'segunda');
    bar.socket.destroy();
  } finally {
    await Promise.all([first.close(), second.close()]);
  }
});

test('barra de estudo: abre o atalho gravado pelo install.ps1 do desktop; sem ele, pede para rodá-lo', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'estudoteca-barra-'));
  try {
    const link = path.join(dir, 'Barra de estudo.lnk');
    fs.writeFileSync(link, '');
    const config = path.join(dir, 'EstudotecaBarra.json');
    const opened = [];
    const bar = (json) => {
      if (json === undefined) fs.rmSync(config, { force: true });
      else fs.writeFileSync(config, `\uFEFF${JSON.stringify(json)}`);
      return createBar(() => {}, { installed: config, launch: (target) => opened.push(target) });
    };
    assert.deepEqual(bar({ link }).open(), {});
    assert.deepEqual(opened, [link]);
    for (const json of [undefined, {}, { link: path.join(dir, 'sumiu.lnk') }, { link: config }]) {
      assert.throws(() => bar(json).open(), { code: 'NOT_FOUND', message: /install\.ps1/ }, JSON.stringify(json));
    }
    assert.equal(opened.length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
