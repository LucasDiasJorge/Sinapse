import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { readSystemWallpaper } from '../host/system.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'estudoteca-parede-'));
after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
const registry = (values) => async (key, name) => values[name] ?? '';

test('papel de parede: vem em blocos que remontam o arquivo, e não é relido quando não mudou', async () => {
  const file = path.join(dir, 'parede.jpg');
  const bytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(1_300_000, 7)]);
  fs.writeFileSync(file, bytes);
  const reg = registry({ BackgroundType: '0x0', WallPaper: file });

  let reply = await readSystemWallpaper({}, { reg });
  assert.equal(reply.mime, 'image/jpeg');
  const { key } = reply;
  const parts = [reply.data];
  while (reply.next != null) {
    reply = await readSystemWallpaper({ offset: reply.next }, { reg });
    assert.equal(reply.key, key);
    parts.push(reply.data);
  }
  // Cada bloco cabe numa mensagem do native messaging (1 MB), e juntos remontam a imagem.
  assert.ok(parts.length >= 3 && parts.every((part) => part.length < 1000 * 1024));
  assert.deepEqual(Buffer.from(parts.join(''), 'base64'), bytes);
  assert.deepEqual(await readSystemWallpaper({ known: key }, { reg }), { kind: 'image', key, unchanged: true });
});

test('papel de parede: sem o arquivo do registro, usa o TranscodedWallpaper; arquivo que não é imagem e cor sólida', async () => {
  const appData = path.join(dir, 'AppData');
  const themes = path.join(appData, 'Microsoft', 'Windows', 'Themes');
  fs.mkdirSync(themes, { recursive: true });
  fs.writeFileSync(path.join(themes, 'TranscodedWallpaper'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]));
  const fallback = await readSystemWallpaper({}, { reg: registry({ WallPaper: path.join(dir, 'sumiu.jpg') }), appData });
  assert.deepEqual([fallback.mime, fallback.next], ['image/png', null]);

  fs.writeFileSync(path.join(dir, 'nota.txt'), 'não é imagem');
  assert.deepEqual(await readSystemWallpaper({}, { reg: registry({ WallPaper: path.join(dir, 'nota.txt') }), appData: '' }), { kind: 'none' });
  assert.deepEqual(await readSystemWallpaper({}, { reg: registry({ BackgroundType: '0x1', Background: '0 99 177' }) }), { kind: 'color', color: '#0063b1' });
});
