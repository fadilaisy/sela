// What-if runs for the provider workspace (F3-F5). Each run keeps its inputs and
// its solver results together, so Rewind restores both exactly instead of
// recomputing them on a snapshot that may have moved.
import type { ProviderRequestView } from '../../../../src/shared/api.ts';
import type { IsoDate } from '../../../../src/shared/types.ts';
import { forecast, solve } from '../../../../src/solver/solver.ts';
import type { Forecast } from '../../../../src/solver/types.ts';
import { budgetCapMajor, draftRevision, solverInputFor } from '../../../ui/data/model.ts';

export interface WhatIfInputs {
  /** Decision day. Null when the calendar or schedule is missing (dates hidden). */
  date: IsoDate | null;
  /** Provider locks (issue keys). Client locks come from the request and are always applied. */
  locks: string[];
}

export type DayRun = ReturnType<typeof solve>;

export interface WhatIfResult {
  /** Forecast over every working day: drives the day control and last free / affordable day. */
  timeline: Forecast | null;
  /** Forecast starting at the decision day: drives next increase. */
  fromDay: Forecast | null;
  /** solve() for the decision day: up to three alternatives or an infeasibility. */
  day: DayRun | null;
  error: string | null;
}

export interface WhatIfEntry {
  /** Run number, 1-based, for the history list. */
  run: number;
  inputs: WhatIfInputs;
  result: WhatIfResult;
  /** Index of the alternative the provider picked to compare and publish. */
  selected: number;
}

export interface WhatIfState {
  current: WhatIfEntry;
  /** Earlier runs, oldest first. Rewind pops the last one. */
  past: WhatIfEntry[];
  nextRun: number;
}

export function runWhatIf(view: ProviderRequestView, inputs: WhatIfInputs): WhatIfResult {
  try {
    const input = solverInputFor(view, inputs.locks);
    const budgetCap = budgetCapMajor(view.capacityPlan);
    const timeline = forecast(input, { budgetCap });
    const date = timeline.datesHidden ? undefined : inputs.date ?? undefined;
    const fromDay = timeline.datesHidden || !date ? timeline : forecast(input, { budgetCap, decisionDate: date });
    const day = solve(input, date);
    return { timeline, fromDay, day, error: null };
  } catch (e) {
    return { timeline: null, fromDay: null, day: null, error: (e as Error).message };
  }
}

/** Default decision day: the draft's day, else today if it is a working day, else the nearest one. */
export function defaultDecisionDay(view: ProviderRequestView, today: IsoDate): IsoDate | null {
  const days = view.capacityPlan?.workingDays;
  if (!days?.length) return null;
  const draft = draftRevision(view);
  if (draft && days.includes(draft.decisionDay)) return draft.decisionDay;
  if (days.includes(today)) return today;
  return days.find((d) => d > today) ?? days.at(-1)!;
}

/** Only material inputs participate. Activity and offer reads cannot erase a forecast. */
export function forecastKey(view: ProviderRequestView, today: IsoDate): string {
  return JSON.stringify([today, view.baseline, view.capacityPlan, [...view.request.clientLocks].sort()]);
}

export function initWhatIf(view: ProviderRequestView, today: IsoDate, previous?: WhatIfInputs): WhatIfState {
  const savedDay = previous?.date;
  const inputs: WhatIfInputs = {
    date: savedDay && view.capacityPlan?.workingDays?.includes(savedDay) ? savedDay : defaultDecisionDay(view, today),
    locks: previous ? [...previous.locks] : [...(view.capacityPlan?.providerLocks ?? [])],
  };
  return { current: { run: 1, inputs, result: runWhatIf(view, inputs), selected: 0 }, past: [], nextRun: 2 };
}

export type WhatIfAction =
  | { type: 'run'; inputs: WhatIfInputs; result: WhatIfResult }
  | { type: 'select'; index: number }
  | { type: 'rewind' }
  | { type: 'reset'; state: WhatIfState };

export function whatIfReducer(state: WhatIfState, action: WhatIfAction): WhatIfState {
  switch (action.type) {
    case 'run':
      return {
        current: { run: state.nextRun, inputs: action.inputs, result: action.result, selected: 0 },
        past: [...state.past, state.current],
        nextRun: state.nextRun + 1,
      };
    case 'select':
      return { ...state, current: { ...state.current, selected: action.index } };
    case 'rewind': {
      const previous = state.past.at(-1);
      if (!previous) return state;
      return { ...state, current: previous, past: state.past.slice(0, -1) };
    }
    case 'reset':
      return action.state;
  }
}

export const sameInputs = (a: WhatIfInputs, b: WhatIfInputs) =>
  a.date === b.date && [...a.locks].sort().join() === [...b.locks].sort().join();
