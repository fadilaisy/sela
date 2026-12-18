// Atlas sample (fictional). Values copied from the jobs table in Sela-Combined.html:
// [name, backend, frontend, backend/day, frontend/day]. Launch Dec 23, USD, $100/h, 2h spare per skill.
// The calendar is the demo's Dec 15-22 horizon; it counts every day as a working day, as the demo does.

import type { SolverInput, WorkItem } from '../types.ts';

const row = (id: string, name: string, b: number, f: number, bd: number, fd: number, locked = false): WorkItem => ({
  id,
  name,
  remaining: { backend: b, frontend: f },
  dailyProgress: { backend: bd, frontend: fd },
  ...(locked ? { locked } : {}),
});

export const ATLAS_DATES = [
  '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18',
  '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22',
];

export function atlas(): SolverInput {
  return {
    snapshotDate: '2026-12-15',
    calendar: [...ATLAS_DATES],
    currency: 'USD',
    skills: ['backend', 'frontend'],
    request: { id: 'AT-208', hours: { backend: 16, frontend: 8 } }, // Advanced reports
    spare: { backend: 2, frontend: 2 },
    purchase: { backend: { rate: 100 }, frontend: { rate: 100 } },
    items: [
      row('AT-201', 'Saved filters', 10, 4, 2, 1),
      row('AT-202', 'Usage insights', 12, 6, 2, 1),
      row('AT-203', 'Team avatars', 2, 8, 1, 1),
      row('AT-204', 'Bulk import', 8, 2, 1, 1),
      row('AT-205', 'Custom themes', 0, 6, 0, 1),
      row('AT-206', 'Email digests', 6, 4, 1, 1),
      row('AT-207', 'Payment audit', 12, 6, 1, 1, true),
    ],
  };
}

/** The Dec 18 offer from A6: Usage insights, Bulk import, Custom themes, Email digests. */
export const A6_DEFERRED = ['AT-202', 'AT-204', 'AT-205', 'AT-206'];
