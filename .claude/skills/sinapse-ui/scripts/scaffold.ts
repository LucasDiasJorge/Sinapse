#!/usr/bin/env node
// Copia a Sinapse UI para QUALQUER projeto — é assim que a skill roda sem o projeto Sinapse por perto.
//   node scripts/scaffold.ts <pasta-destino> [--no-template] [--components]
// Cria <destino>/sinapse/ com sinapse.css, components.css, sinapse.js, lesson.js e os módulos deles (com os tipos, .d.ts),
// theme-boot.js, icon.svg e fonts/;
// e (a não ser com --no-template) <destino>/index.html com a casca do app + lesson-sample.json, já com os caminhos certos.
// --components também copia os exemplos (components/*.html) para <destino>/sinapse/components/ (referência local).
import { cp, mkdir, readFile, writeFile, access } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const skill = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const dest = args.find((a) => !a.startsWith('--'));
if (!dest) {
  console.error('Uso: node scripts/scaffold.ts <pasta-destino> [--no-template] [--components]');
  process.exit(1);
}
const target = resolve(dest);
const lib = join(target, 'sinapse');
const exists = (p: string): Promise<boolean> => access(p).then(() => true, () => false);

await mkdir(lib, { recursive: true });
await cp(join(skill, 'assets'), lib, { recursive: true });
console.log(`✓ ${lib}  (css, js + tipos, fontes, ícone)`);

if (args.includes('--components')) {
  await cp(join(skill, 'components'), join(lib, 'components'), { recursive: true });
  console.log(`✓ ${join(lib, 'components')}  (exemplos de marcação)`);
}

if (!args.includes('--no-template')) {
  const index = join(target, 'index.html');
  if (await exists(index)) {
    console.log(`• ${index} já existe: não sobrescrevi. O modelo está em ${join(skill, 'templates', 'app-shell.html')}.`);
  } else {
    const source = (await readFile(join(skill, 'templates', 'app-shell.html'), 'utf8')).replaceAll('../assets/', './sinapse/');
    await writeFile(index, source);
    await cp(join(skill, 'templates', 'lesson-sample.json'), join(target, 'lesson-sample.json'));
    console.log(`✓ ${index}  (casca do app) + lesson-sample.json`);
  }
}
console.log('\nPróximo passo: sirva a pasta por HTTP (módulos ES não abrem em file://):');
console.log(`  node ${join(skill, 'scripts', 'serve.ts')} "${target}"`);
