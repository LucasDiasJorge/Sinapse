import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseAccent } from '../host/system.js';
import { ACCENT_KEY, WINDOWS_PALETTE, accentVars, contrast, paletteFrom, paletteOf, setAccentColor, windowsAccent } from '../extension/lib/accent.js';

const REG_QUERY = `
HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Accent
    AccentPalette    REG_BINARY    99EBFF004CC2FF000091F8000078D4000067C000003E9200001A6800F7630C00
    StartColorMenu    REG_DWORD    0xffc06700
    AccentColorMenu    REG_DWORD    0xffd47800
`;

test('o host lê a cor de destaque e a paleta do registro; sem a paleta, a cor vem do AccentColorMenu (ABGR)', () => {
  assert.deepEqual(parseAccent(REG_QUERY), { accent: '#0078d4', palette: [...WINDOWS_PALETTE] });
  assert.deepEqual(parseAccent('    AccentColorMenu    REG_DWORD    0xff3a8c10\r\n'), { accent: '#108c3a', palette: [] });
  assert.equal(parseAccent(''), null);
  assert.equal(parseAccent('ERRO: o sistema não pôde localizar a chave ou o valor especificado.'), null);
});

test('a resposta do host vira uma paleta de 7 tons; só com a cor, os tons são derivados dela', () => {
  assert.deepEqual(paletteOf({ accent: '#0078D4', palette: WINDOWS_PALETTE.map((c) => c.toUpperCase()) }), [...WINDOWS_PALETTE]);
  const derived = paletteOf({ accent: '#108c3a', palette: [] });
  assert.equal(derived.length, 7);
  assert.equal(derived[3], '#108c3a');
  assert.ok(contrast(derived[0], '#ffffff') < contrast(derived[6], '#ffffff'), 'do mais claro ao mais escuro');
  assert.equal(paletteOf({ accent: null, palette: [] }), null);
  assert.equal(paletteOf({ accent: 'azul' }), null);
});

test('no azul padrão do Windows, o botão usa a própria cor e o texto em destaque clareia no tema escuro', () => {
  assert.deepEqual(accentVars(WINDOWS_PALETTE, 'dark'), {
    '--accent': '#0078d4',
    '--accent-strong': '#0091f8',
    '--accent-ink': '#0091f8',
    '--accent-2': '#4cc2ff',
    '--on-accent': '#ffffff',
  });
  assert.deepEqual(accentVars(WINDOWS_PALETTE, 'light'), {
    '--accent': '#0078d4',
    '--accent-strong': '#0067c0',
    '--accent-ink': '#0078d4',
    '--accent-2': '#003e92',
    '--on-accent': '#ffffff',
  });
});

test('qualquer cor escolhida no Windows continua legível: texto 4,5:1 no fundo e sobre o botão', () => {
  for (const accent of ['#ffb900', '#e74856', '#2d1b69', '#00b294', '#767676', '#ffffff', '#000000']) {
    const palette = paletteFrom(accent);
    for (const [mode, bg] of [['dark', '#1c1c1e'], ['light', '#ffffff']]) {
      const vars = accentVars(palette, mode);
      assert.ok(contrast(vars['--accent-ink'], bg) >= 4.5, `${accent} ${mode}: texto em destaque`);
      assert.ok(contrast(vars['--on-accent'], vars['--accent']) >= 4.5, `${accent} ${mode}: texto sobre o botão`);
    }
  }
  assert.equal(accentVars(paletteFrom('#ffb900'), 'light')['--on-accent'], '#000000');
  assert.notEqual(accentVars(paletteFrom('#2d1b69'), 'dark')['--accent'], '#2d1b69', 'cor escura demais clareia no tema escuro');
});

test('a cor escolhida fica à parte da do Windows: "Windows" volta à última lida, e a de antes desta versão vale como a dele', () => {
  const data = new Map();
  globalThis.localStorage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) };
  try {
    assert.equal(windowsAccent(), '#0078d4', 'sem nada guardado, o azul padrão');
    // Antes, a paleta em uso era sempre a do Windows.
    data.set(ACCENT_KEY, JSON.stringify({ palette: paletteFrom('#108c3a') }));
    assert.equal(windowsAccent(), '#108c3a');
    assert.equal(setAccentColor('#E0383E'), true);
    assert.equal(setAccentColor('#e0383e'), false, 'a mesma cor não muda nada');
    assert.equal(data.get('estudoteca:accent-custom'), '#e0383e');
    // A paleta em uso vira a vermelha (applyAccent), mas a do Windows continua a de antes.
    data.set(ACCENT_KEY, JSON.stringify({ palette: paletteFrom('#e0383e') }));
    assert.equal(windowsAccent(), '#108c3a');
    assert.equal(setAccentColor('vermelho'), true, 'fora de #rrggbb, volta a seguir o Windows');
    assert.equal(data.has('estudoteca:accent-custom'), false);
    assert.equal(windowsAccent(), '#108c3a');
  } finally {
    delete globalThis.localStorage;
  }
});
