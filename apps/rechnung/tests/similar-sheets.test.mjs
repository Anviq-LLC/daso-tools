import test from 'node:test';
import assert from 'node:assert/strict';
import { similarSheets } from '../src/worker/source.mjs';

const sheet = (id, team, names, end = '17:45', task = 'Kanäle', date = '2026-12-07') => ({
  id, projectId: 'p', team,
  timeSheet: { entries: names.map(name => ({ date, name, start: '07:00', end, pauseMinutes: 45, task })) }
});

test('same team and nearly the same hours on one day are flagged on both sheets', () => {
  const found = similarSheets([sheet('a', 'Team 2', ['Roman', 'Volodymyr']), sheet('b', 'Team 2', ['Roman', 'Volodymyr'], '17:30')]);
  assert.deepEqual(found.get('a').map(item => item.id), ['b']);
  assert.deepEqual(found.get('b').map(item => item.id), ['a']);
});

test('a copied sheet for other people with the same work text is flagged', () => {
  assert.equal(similarSheets([sheet('a', 'Team 1', ['Oleksandr']), sheet('b', 'Team 2', ['Roman'])]).size, 2);
});

test('different days, clearly different hours or different work are not flagged', () => {
  assert.equal(similarSheets([sheet('a', 'Team 2', ['Roman']), sheet('b', 'Team 2', ['Roman'], '17:45', 'Kanäle', '2026-12-08')]).size, 0);
  assert.equal(similarSheets([sheet('a', 'Team 2', ['Roman']), sheet('b', 'Team 2', ['Roman'], '12:00')]).size, 0);
  assert.equal(similarSheets([sheet('a', 'Team 1', ['Oleksandr'], '17:45', 'Rohre'), sheet('b', 'Team 2', ['Roman'], '17:45', 'Wickelfalz')]).size, 0);
});
