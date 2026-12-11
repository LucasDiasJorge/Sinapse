import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BUILTIN_LESSONS } from '../extension/app/course/index.js';
import { hasTerm, ideaBase, ideaForQuestion, ideaProblems, ideaProject, ideaTasks, ideaTime, lessonIdeas, savedIdea } from '../extension/lib/ideas.js';

const cache = { title: 'Cache que se explica', what: 'Uma API com cache.', steps: ['Meça sem cache', 'Guarde no Redis'], done: 'A segunda chamada leva menos de 5 ms.', hours: 4, base: 'Rustdis', terms: ['cache', 'TTL'] };
const queue = { title: 'Fila que não perde', what: 'Um worker que cai e volta.', steps: ['Publique', 'Confirme'], done: 'Nenhuma tarefa some.', hours: 12, terms: ['fila', 'confirmação'] };
const LESSON = { id: 'aula', title: 'Aula', projects: [cache, queue, { title: '', what: 'sem título' }, null] };
const question = (key, q, extra = {}) => ({ key, q, options: ['a', 'b'], why: '', ...extra });

// Os mesmos casos do IdeasTest.kt: as duas cópias precisam escolher a mesma ideia.
test('a pergunta mostra a ideia que combina com o texto dela; no empate, sempre a mesma', () => {
  assert.equal(ideaForQuestion(LESSON, question('k', 'Quando a chave do CACHE vence?')).title, cache.title);
  assert.equal(ideaForQuestion(LESSON, question('k', 'O que fazer?', { options: ['Esperar a confirmacao', 'Nada'] })).title, queue.title);
  assert.equal(ideaForQuestion(LESSON, question('k', 'E agora?', { topic: 'Filas' })).title, queue.title);
  const tied = ['aula#1', 'aula#2', 'cenario:x', 'cenario:y'].map((key) => ideaForQuestion(LESSON, question(key, 'Nada a ver')).title);
  assert.deepEqual(tied, [queue.title, cache.title, queue.title, cache.title]);
  assert.equal(ideaForQuestion({ id: 'x' }, question('k', 'cache')), null);
  assert.equal(ideaForQuestion(undefined, question('k', 'cache')), null);
});

test('o termo casa no começo da palavra; os de até 3 letras, só com a palavra inteira', () => {
  assert.ok(hasTerm('as filas crescem', 'fila'));
  assert.ok(!hasTerm('desfilar', 'fila'));
  assert.ok(hasTerm('um programa em c.', 'c'));
  assert.ok(!hasTerm('cache', 'c'));
  assert.ok(!hasTerm('qualquer', ''));
});

test('a ideia vira projeto, e os passos viram tarefas do projeto que ela continua, sem repetir', () => {
  assert.equal(lessonIdeas(LESSON).length, 2);
  assert.deepEqual([4, 10, 11, 0].map((hours) => ideaTime({ hours })), ['uma tarde', 'um fim de semana', 'uma semana ou mais', '']);
  const [idea] = lessonIdeas(LESSON);
  const project = ideaProject(idea, LESSON, 'itm1');
  assert.deepEqual([project.name, project.status, project.itemIds, project.tasks.map((t) => t.text)], [cache.title, 'idea', ['itm1'], cache.steps]);
  assert.match(project.goal, /menos de 5 ms/);
  const mine = [{ id: 'p1', name: 'rustdis', tasks: [{ id: 't', text: 'Meça sem cache (ideia “Cache que se explica”)', done: true }] }];
  assert.equal(ideaBase(idea, mine).id, 'p1');
  assert.equal(savedIdea(idea, mine), null);
  assert.equal(savedIdea(idea, [{ name: 'CACHE que se explica' }]).name, 'CACHE que se explica');
  assert.deepEqual(ideaTasks(idea, mine[0]).map((t) => t.text), ['Guarde no Redis (ideia “Cache que se explica”)']);
  assert.equal(ideaBase(lessonIdeas(LESSON)[1], mine), null);
});

test('a conferência aponta o que falta na ideia', () => {
  assert.deepEqual(ideaProblems({}), []);
  assert.deepEqual(ideaProblems({ projects: [cache] }), []);
  assert.deepEqual(ideaProblems({ projects: [{ title: 'X', what: 'y', steps: [], terms: ['a'], hours: 2 }] }), ['ideia 1 (X): falta done, steps']);
  assert.equal(ideaProblems({ projects: 'x' }).length, 1);
});

test('as aulas que vêm com a Sinapse trazem ideias completas', () => {
  for (const lesson of BUILTIN_LESSONS) {
    assert.ok(lessonIdeas(lesson).length >= 2, lesson.id);
    assert.deepEqual(ideaProblems(lesson), [], lesson.id);
  }
});
