import bakery from './bakery.mjs';
import survey from './survey.mjs';
import todo from './todo.mjs';

/** The tasks of the small benchmark (PLANNING.md 12.3 asks for 20; this is the first three). */
export const TASKS = { bakery, todo, survey };

export function getTask(id) {
  const task = TASKS[id];
  if (!task) throw new Error(`Unknown task "${id}". Known: ${Object.keys(TASKS).join(', ')}`);
  return task;
}
