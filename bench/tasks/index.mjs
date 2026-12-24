import bakery from './bakery.mjs';
import menu from './menu.mjs';
import split from './split.mjs';
import survey from './survey.mjs';
import todo from './todo.mjs';

/**
 * The tasks of the small benchmark (PLANNING.md 12.3 asks for 20; these are the first five).
 * The first three were written by hand, and the product was changed after seeing them. The last
 * two are held out: written after that change, with their answers and hidden wishes drawn by
 * lot (bench/draw.mjs).
 */
export const TASKS = { bakery, todo, survey, menu, split };
export const HELD_OUT = ['menu', 'split'];

export function getTask(id) {
  const task = TASKS[id];
  if (!task) throw new Error(`Unknown task "${id}". Known: ${Object.keys(TASKS).join(', ')}`);
  return task;
}
