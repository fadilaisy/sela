// P2 what-if workspace (F3-F5, T1, T6): pick the decision day, lock features,
// compare up to three alternatives, rewind to an earlier run. The forecast day
// and the quote expiry are separate fields and never change each other.
import type { ReactNode } from 'react';
import { useId, useRef } from 'react';
import type { ProviderRequestView } from '../../../../src/shared/api.ts';
import type { IsoDate } from '../../../../src/shared/types.ts';
import type { Forecast, Plan } from '../../../../src/solver/types.ts';
import { clientLockedIssues, issueName, moneyFromMajor } from '../../../ui/data/model.ts';
import { formatLongDate, formatMoney, formatShortDate, formatWeekdayDate, listText } from '../../../ui/format.ts';
import { useFlip } from '../../../ui/motion.ts';
import { Button, Card, CountUp, LockIcon, Money, Notice, SegmentedControl, Toggle } from '../../../ui/primitives/index.ts';
import { useProviderApp } from '../App.tsx';
import { Page } from '../shell.tsx';
import { runWhatIf, sameInputs, type DayRun, type WhatIfEntry, type WhatIfInputs } from '../whatif/engine.ts';
import { breadcrumb, ErrorNotice, requestedName, requestHours, requestSummary, RequestStatePill } from './common.tsx';
import { ExpiryField } from './ExpiryField.tsx';

export const optionName = (i: number) => `Option ${String.fromCharCode(65 + i)}`;
const sum = (h: Record<string, number>) => Object.values(h).reduce((a, b) => a + b, 0);

const EXCLUSION_TEXT: Record<string, string> = {
  completed: 'Done',
  'missing-estimate': 'No estimate, stays',
  'unresolved-dependency': 'Unreadable link, stays',
  'circular-dependency': 'Circular link, stays',
  'prerequisite-of-retained': 'Needed by kept work, stays',
  'no-remaining-work': 'Nothing left to free',
  'out-of-scope': 'Outside the search scope',
};

interface MissingNotice {
  key: string;
  title: string;
  body: ReactNode;
}

/** What is missing and what it hides (T6). Neutral, never a $0 stand-in. */
export function missingDataNotices(view: ProviderRequestView, tl: Forecast | null, day: DayRun | null): MissingNotice[] {
  if (!tl) return [];
  const out: MissingNotice[] = [];
  if (tl.moneyHidden) {
    const skills = tl.unknowns.filter((u) => u.kind === 'rate').map((u) => u.skill!);
    out.push({
      key: 'money',
      title: 'Costs are hidden',
      body: `No hourly rate for ${listText(skills)} work, so Sela can't price bought hours. Costs, the cost per day and the last affordable day are hidden, and options are ranked by hours to buy instead.`,
    });
  }
  if (tl.datesHidden) {
    const items = tl.unknowns.filter((u) => u.kind === 'schedule' && u.itemId).map((u) => issueName(view, u.itemId!));
    const why = items.length ? `${listText(items)} ${items.length > 1 ? 'have' : 'has'} no daily plan` : 'There is no confirmed working calendar';
    out.push({
      key: 'dates',
      title: 'Dates are hidden',
      body: `${why}, so Sela can only check today's snapshot. The forecast day, last free day and next increase are hidden.`,
    });
  }
  const estimates = tl.unknowns.filter((u) => u.kind === 'estimate' && u.itemId);
  if (estimates.length) {
    const names = [...new Set(estimates.map((u) => issueName(view, u.itemId!)))];
    out.push({
      key: 'estimate',
      title: 'Some estimates are missing',
      body: `${listText(names)} ${names.length > 1 ? 'have' : 'has'} no estimate for some skills, so ${names.length > 1 ? 'they stay' : 'it stays'} in the launch and can't free any hours.`,
    });
  }
  if (tl.unknowns.some((u) => u.kind === 'spare')) {
    out.push({ key: 'spare', title: 'Spare hours unknown', body: 'Spare hours for some skills are unknown and count as none.' });
  }
  if (tl.status === 'scope-required') {
    out.push({
      key: 'scope',
      title: 'Too many features to search',
      body: `${tl.eligible.length} features could move; Sela searches up to 12 at once. Lock the features that must stay to narrow the search.`,
    });
  }
  if (tl.capacityOnly) {
    out.push({
      key: 'capacity',
      title: 'Hours only, not staffing',
      body: 'Daily staffing is not confirmed, so these results check total hours by skill, not who is free on which day.',
    });
  }
  if (day && tl.status === 'ok' && !day.feasible) {
    out.push({
      key: 'infeasible',
      title: day.date ? `No option fits on ${formatWeekdayDate(day.date)}` : 'No option fits',
      body: day.infeasibility?.message ?? 'No set of features to move covers the request.',
    });
  }
  return out;
}

function planCost(plan: Plan | null, currency: string): string {
  if (!plan) return 'No fit';
  if (plan.addedCost === null) return `${sum(plan.shortfall)} h to buy`;
  return formatMoney(moneyFromMajor(plan.addedCost, currency)!);
}

function fitText(plan: Plan, skills: string[]): string {
  const buy = skills.filter((s) => plan.shortfall[s] > 0).map((s) => `${plan.shortfall[s]} ${s}`);
  if (!buy.length) return 'Fits with freed and spare hours';
  return `Fits with ${listText(buy)} bought hour${sum(plan.shortfall) === 1 ? '' : 's'}`;
}

function Timeline({ entry, onDate }: { entry: WhatIfEntry; onDate: (d: IsoDate) => void }) {
  const { view, validUntil, setValidUntil, today, sample } = useProviderApp();
  const tl = entry.result.timeline;
  const fromDay = entry.result.fromDay;
  const plan = view.capacityPlan;
  const currency = plan?.currency ?? 'USD';
  const date = entry.inputs.date;
  const target = view.baseline.targetDate;
  const days = tl && !tl.datesHidden ? tl.days : [];
  const rulerDays = plan?.workingDays ?? [];
  const summaryId = useId();
  const cap = moneyFromMajor(tl?.budgetCap ?? 0, currency)!;

  const nextIncrease = fromDay?.nextIncrease;
  // Mobbin: Vercel usage (segmented Daily/Weekly/Monthly control in the card header)
  const dayControl = days.length > 0 ? (
    <SegmentedControl
      label="Forecast from"
      describedBy={summaryId}
      value={date}
      onChange={onDate}
      options={days.map((d) => ({
        value: d.date!,
        label: formatWeekdayDate(d.date!),
        sub: planCost(d.best, currency),
      }))}
    />
  ) : (
    <div className="sela-field">
      <span className="sela-field__label">Forecast from</span>
      <span className="sela-muted">Today's snapshot only (dates hidden)</span>
    </div>
  );
  return (
    <Card title="Release timeline" controls={dayControl} data-flip-key="timeline">
      <span className="sela-meta">
        {sample ? 'Sample data · a forecast, nothing changes in Jira until the client accepts and you confirm' : 'A forecast. Nothing changes in Jira until the client accepts and you confirm'}
      </span>
      {rulerDays.length > 0 && (
        <>
          <div className="sela-ruler" aria-hidden="true" style={{ gridTemplateColumns: `repeat(${rulerDays.length}, minmax(0, 1fr))` }}>
            {rulerDays.map((d) => {
              const cls = [
                'sela-ruler__day',
                date && d < date && 'is-burned',
                date && d >= date && 'is-ahead',
              ].filter(Boolean).join(' ');
              return (
                <div key={d} className={cls}>
                  <div className="sela-ruler__band">
                    {d === date ? <span className="sela-mark sela-mark--forecast" />
                      : d === target ? <span className="sela-mark sela-mark--release" />
                      : d === validUntil ? <span className="sela-mark sela-mark--expiry" /> : null}
                  </div>
                  <span className={`sela-ruler__label${d === date || d === target ? ' is-strong' : ''}`}>{Number(d.slice(8))}</span>
                </div>
              );
            })}
          </div>
          <p id={summaryId} className="sela-visually-hidden">
            {date ? `Forecast from ${formatLongDate(date)}. ` : ''}
            {validUntil ? `Offer expires ${formatLongDate(validUntil)}. ` : ''}
            Release {formatLongDate(target)}.
          </p>
          <div className="sela-legend" aria-hidden="true">
            <span><span className="sela-legend__swatch is-burned" />Hours already burned</span>
            {date && <span><span className="sela-mark sela-mark--forecast" />Forecast from {formatShortDate(date)}</span>}
            {validUntil && <span><span className="sela-mark sela-mark--expiry" />Offer expires {formatShortDate(validUntil)}</span>}
            <span><span className="sela-mark sela-mark--release" />Release {formatShortDate(target)}</span>
          </div>
        </>
      )}
      <div className="sela-controls">
        <ExpiryField value={validUntil} onChange={setValidUntil} min={today} max={target} />
      </div>
      {tl && !tl.datesHidden && tl.status === 'ok' && (
        <dl className="sela-facts">
          <div>
            <dt>Last free day</dt>
            <dd>{tl.lastFreeDay ? formatWeekdayDate(tl.lastFreeDay) : 'None left in this release'}</dd>
          </div>
          <div>
            <dt>Last affordable day</dt>
            <dd>
              {tl.moneyHidden && tl.budgetCap > 0 ? 'Hidden, a rate is missing'
                : tl.lastAffordableDay ? formatWeekdayDate(tl.lastAffordableDay) : 'None left'}
              <span className="sela-meta">{cap.minor === 0 ? ' · no extra budget' : <> · within <Money value={cap} inline /> budget</>}</span>
            </dd>
          </div>
          <div>
            <dt>Next increase</dt>
            <dd>
              {nextIncrease ? (
                <>
                  {formatWeekdayDate(nextIncrease.date)}
                  {' · '}
                  {!nextIncrease.feasible ? 'no option fits'
                    : <Money value={moneyFromMajor(nextIncrease.addedCost, currency)} hiddenReason="A rate is missing" />}
                </>
              ) : 'No increase before the release'}
            </dd>
          </div>
        </dl>
      )}
    </Card>
  );
}

/** "8 / 2 h" with each figure counting to its new value. */
function SkillHours({ values }: { values: number[] }) {
  return (
    <>
      {values.map((v, i) => (
        <span key={i}>{i > 0 && ' / '}<CountUp value={v} /></span>
      ))} h
    </>
  );
}

/**
 * Row keys for the ranked options. A plan that is still offered keeps its row (it
 * slides to its new rank); a new plan takes over the row at its rank when that
 * row's plan is gone, so "Option A" counts from $0 to $200 instead of swapping.
 */
export function stableKeys(prev: { sig: string; key: string }[], sigs: string[], fresh: () => string): { sig: string; key: string }[] {
  const bySig = new Map(prev.map((p) => [p.sig, p.key]));
  const used = new Set<string>();
  const out = sigs.map((sig) => {
    const key = bySig.get(sig);
    if (key) used.add(key);
    return { sig, key };
  });
  const stillOffered = new Set(sigs);
  return out.map((o, i) => {
    if (o.key) return o as { sig: string; key: string };
    const slot = prev[i];
    const key = slot && !used.has(slot.key) && !stillOffered.has(slot.sig) ? slot.key : fresh();
    used.add(key);
    return { sig: o.sig, key };
  });
}

function Compare({ entry, onSelect }: { entry: WhatIfEntry; onSelect: (i: number) => void }) {
  const { view } = useProviderApp();
  const rows = useRef<HTMLDivElement>(null);
  const keys = useRef<{ day: unknown; list: { sig: string; key: string }[]; n: number }>({ day: null, list: [], n: 0 });
  // Options slide to their new place when the solver re-runs; new ones fade in, dropped ones fade out.
  useFlip(rows, entry);
  const day = entry.result.day;
  const plan = view.capacityPlan;
  if (day && keys.current.day !== day) {
    const k = keys.current;
    k.list = stableKeys(k.list, day.alternatives.map((p) => p.deferred.join() || 'none'), () => `option-${k.n++}`);
    k.day = day;
  }
  const rowKey = (i: number) => keys.current.list[i]?.key ?? `option-at-${i}`;
  if (!day || !plan || !day.alternatives.length) return null;
  const currency = plan.currency;
  const title = day.date ? `Compare options for ${formatWeekdayDate(day.date)}` : 'Compare options for today';
  const skills = plan.skills.join(' / ');
  // Mobbin: Vercel usage (breakdown table: coloured dot, label, right-aligned figures)
  return (
    <Card flush title={title} meta={`${day.alternatives.length} of up to 3 · internal cost, not the client's price`} data-flip-key="compare">
      <div className="sela-breakdown sela-flip" ref={rows}>
        <div className="sela-breakdown__row sela-breakdown__row--head" aria-hidden="true">
          <span>Option</span>
          <span>Moves to {view.baseline.laterRelease.name}</span>
          <span className="sela-num-col">Freed · {skills}</span>
          <span className="sela-num-col">To buy · {skills}</span>
          <span className="sela-num-col">Internal cost</span>
        </div>
        {day.alternatives.map((p, i) => {
          const on = i === entry.selected;
          const moved = p.deferred.map((k) => issueName(view, k));
          return (
            <button key={rowKey(i)} data-flip-key={rowKey(i)} type="button" className="sela-breakdown__row sela-option-row" aria-pressed={on} onClick={() => onSelect(i)}>
              <span className="sela-option-row__name">
                <span className={`sela-dot ${on ? 'sela-dot--stage' : 'sela-dot--hollow'}`} aria-hidden="true" />
                <span className="sela-choice__name">
                  {optionName(i)}
                  {on && <span className="sela-selected-mark">Selected</span>}
                </span>
              </span>
              <span className="sela-option-row__moves">
                {moved.length ? `Moves ${moved.length} to ${view.baseline.laterRelease.name}: ${listText(moved)}` : `Moves nothing to ${view.baseline.laterRelease.name}`}
                <span className="sela-option-row__fit">
                  <span className={`sela-dot ${sum(p.shortfall) ? 'sela-dot--warning' : 'sela-dot--success'}`} aria-hidden="true" />
                  {fitText(p, plan.skills)}
                </span>
              </span>
              <span className="sela-num sela-num-col">
                <span className="sela-mobile-label">Freed {skills}: </span>
                <SkillHours values={plan.skills.map((s) => p.recovered[s])} />
              </span>
              <span className="sela-num sela-num-col">
                <span className="sela-mobile-label">To buy {skills}: </span>
                <SkillHours values={plan.skills.map((s) => p.shortfall[s])} />
              </span>
              <span className="sela-num-col">
                <Money value={moneyFromMajor(p.addedCost, currency)} hiddenReason="A rate is missing" className="sela-choice__cost" animate />
              </span>
            </button>
          );
        })}
      </div>
    </Card>
  );
}

function Scope({ entry, onLock }: { entry: WhatIfEntry; onLock: (key: string, locked: boolean) => void }) {
  const { view } = useProviderApp();
  const plan = view.capacityPlan!;
  const day = entry.result.day;
  const selected = day?.alternatives[entry.selected] ?? null;
  const clientLocks = clientLockedIssues(view);
  const excluded = new Map((entry.result.timeline?.excluded ?? []).map((e) => [e.id, e.reason]));
  const done = new Set(view.baseline.issues.filter((i) => i.statusCategory === 'done').map((i) => i.issueKey));
  const later = view.baseline.laterRelease.name;
  const client = view.request.clientDisplayName;
  const label = selected ? optionName(entry.selected) : 'current options';
  // Mobbin: Vercel usage (breakdown table with group rows, dot + label, right-aligned figures)
  return (
    <Card flush title={`Launch scope with ${label}`} meta={`Hours left · ${plan.skills.join(' / ')}`} className="sela-split__main">
      <div className="sela-rows">
        <div className="sela-row sela-row--head" aria-hidden="true">
          <span className="sela-row__name">Feature</span>
          <span className="sela-row__hours">Hours left</span>
          <span className="sela-row__status">With {label}</span>
          <span className="sela-row__lock">Lock</span>
        </div>
        <div className="sela-row sela-row--group">Requested by {client}</div>
        <div className="sela-row">
          <span className="sela-row__name sela-row__name--dot">
            <span className="sela-dot sela-dot--stage" aria-hidden="true" />
            <span className="sela-row__title">{issueName(view, plan.requested.issueKey)}</span>
            <span className="sela-meta"><span className="sela-num">{plan.requested.issueKey}</span> · {client}'s request</span>
          </span>
          <span className="sela-row__hours sela-num">+{plan.skills.map((s) => plan.requested.hours[s] ?? '?').join(' / ')}</span>
          <span className="sela-row__status">Added</span>
          <span className="sela-row__lock" />
        </div>
        <div className="sela-row sela-row--group">In {view.baseline.sourceRelease.name}</div>
        {plan.issues.map((e) => {
          const name = issueName(view, e.issueKey);
          const byClient = clientLocks.get(e.issueKey);
          const locked = !!byClient || entry.inputs.locks.includes(e.issueKey);
          const moves = selected?.deferred.includes(e.issueKey) ?? false;
          const reason = excluded.get(e.issueKey);
          const status = done.has(e.issueKey) ? 'Done'
            : moves ? `Moves to ${later}`
            : reason && reason !== 'locked' ? EXCLUSION_TEXT[reason] ?? 'Stays'
            : 'Stays';
          const note = byClient ? ` · ${client} asked to keep this` : locked ? ' · Locked by you' : '';
          return (
            <div className="sela-row" key={e.issueKey}>
              <span className="sela-row__name sela-row__name--dot">
                <span className={`sela-dot${moves ? ' sela-dot--warning' : ''}`} aria-hidden="true" />
                <span className="sela-row__title">{name}</span>
                <span className="sela-meta"><span className="sela-num">{e.issueKey}</span>{note}</span>
              </span>
              <span className="sela-row__hours sela-num">{plan.skills.map((s) => e.remainingHours[s] ?? '?').join(' / ')}</span>
              <span className="sela-row__status">{status}</span>
              <span className="sela-row__lock">
                <Toggle
                  pressed={locked}
                  label={`Lock ${name}`}
                  disabled={!!byClient || done.has(e.issueKey)}
                  title={byClient ? `${client} asked to keep this; only a new request from ${client} can change it` : undefined}
                  onPressedChange={(p) => onLock(e.issueKey, p)}
                >
                  <LockIcon locked={locked} />
                </Toggle>
              </span>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function HoursCheck({ entry }: { entry: WhatIfEntry }) {
  const { view } = useProviderApp();
  const plan = view.capacityPlan!;
  const day = entry.result.day;
  const selected = day?.alternatives[entry.selected] ?? null;
  const when = day?.date ? formatShortDate(day.date) : 'today';
  const short = day?.infeasibility?.shortfall;
  const rows = plan.skills.map((s) => {
    const need = plan.requested.hours[s] ?? 0;
    const spare = plan.spareHours[s] ?? 0;
    const freed = selected ? selected.recovered[s] : Math.max(0, need - spare - (short?.[s] ?? 0));
    const bought = selected ? selected.shortfall[s] : 0;
    const missing = selected ? 0 : short?.[s] ?? 0;
    return { s, need, spare, freed, bought, missing, total: freed + spare + bought };
  });
  const scale = Math.max(1, ...rows.map((r) => Math.max(r.need, r.total + r.missing))) * 1.1;
  const pct = (n: number) => `${(n / scale) * 100}%`;
  const currency = plan.currency;
  // Mobbin: Mercury ledger (row: label, value and %, thin bar underneath)
  return (
    <Card title="Hours check" meta={`${selected ? optionName(entry.selected) : 'No option'} · ${when}`}>
      {rows.map((r) => (
        <div key={r.s} className="sela-gauge">
          <div className="sela-gauge__head">
            <span className="sela-gauge__skill">{r.s}</span>
            <span className="sela-gauge__figures">
              <span className="sela-num"><CountUp value={r.total} /> of {r.need} h</span>
              <span className="sela-gauge__pct sela-num"><CountUp value={r.need ? Math.round((Math.min(r.total, r.need) / r.need) * 100) : 100} />%</span>
            </span>
          </div>
          <div className="sela-gauge__track" aria-hidden="true">
            <span className="sela-gauge__seg is-freed" style={{ width: pct(r.freed) }} />
            <span className="sela-gauge__seg is-spare" style={{ width: pct(r.spare) }} />
            <span className="sela-gauge__seg is-bought" style={{ width: pct(r.bought) }} />
            <span className="sela-gauge__seg is-short" style={{ width: pct(r.missing) }} />
            <span className="sela-gauge__need" style={{ left: `calc(${pct(r.need)} - 1px)` }} />
          </div>
          <span className="sela-meta sela-num">
            {[`${r.freed} freed`, `${r.spare} spare`, r.bought ? `${r.bought} bought` : '', r.missing ? `${r.missing} short` : ''].filter(Boolean).join(' · ')}
          </span>
        </div>
      ))}
      <div className="sela-legend" aria-hidden="true">
        <span><span className="sela-legend__swatch is-freed" />Freed</span>
        <span><span className="sela-legend__swatch is-spare" />Spare</span>
        <span><span className="sela-legend__swatch is-bought" />Bought</span>
        <span><span className="sela-legend__swatch is-short" />Short</span>
        <span><span className="sela-legend__need" />Needed</span>
      </div>
      {selected ? (
        <div className={`sela-verdict ${sum(selected.shortfall) ? 'is-warning' : 'is-success'}`}>
          {fitText(selected, plan.skills)}.{' '}
          {sum(selected.shortfall) === 0 ? 'No extra internal cost.'
            : selected.addedCost === null ? 'Internal cost is hidden because a rate is missing.'
            : `Internal cost ${formatMoney(moneyFromMajor(selected.addedCost, currency)!)}; you set ${view.request.clientDisplayName}'s price when you publish.`}
        </div>
      ) : (
        <div className="sela-verdict is-warning">Nothing fits on {when}. Unlock a feature or pick an earlier day.</div>
      )}
    </Card>
  );
}

function runLabel(view: ProviderRequestView, e: WhatIfEntry): { label: string; note: string } {
  const day = e.inputs.date ? formatWeekdayDate(e.inputs.date) : 'Today';
  const alts = e.result.day?.alternatives ?? [];
  const best = alts[0] ?? null;
  const locks = e.inputs.locks.map((k) => issueName(view, k));
  const cost = best ? (best.addedCost === null ? `${sum(best.shortfall)} h to buy` : formatMoney(moneyFromMajor(best.addedCost, view.capacityPlan!.currency)!)) : 'no fit';
  return {
    label: `Run ${e.run} · ${day}`,
    note: `${alts.length} option${alts.length === 1 ? '' : 's'}, best ${cost} · ${locks.length ? `locked ${listText(locks)}` : 'no locks'}`,
  };
}

function History({ onRewind }: { onRewind: () => void }) {
  const { view, whatIf } = useProviderApp();
  const list = useRef<HTMLOListElement>(null);
  useFlip(list, whatIf.current);
  const runs = [...whatIf.past, whatIf.current].reverse();
  return (
    <Card title="Results history" meta={whatIf.past.length ? `${whatIf.past.length} earlier` : undefined}>
      <ol ref={list} className="sela-history sela-flip" aria-label="What-if runs, newest first">
        {runs.map((e, i) => {
          const { label, note } = runLabel(view, e);
          return (
            <li key={e.run} data-flip-key={e.run} aria-current={i === 0 ? 'true' : undefined}>
              <span className="sela-history__text">
                <span className="sela-history__label">{label}</span>
                <span className="sela-meta">{note}</span>
              </span>
              {i === 0 ? <span className="sela-meta">Showing</span> : i === 1 ? <Button onClick={onRewind}>Rewind</Button> : null}
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

export function WhatIf() {
  const app = useProviderApp();
  const { view, whatIf, dispatchWhatIf, sample, navigate, setPending, actionError, clearError } = app;
  const entry = whatIf.current;
  const { timeline: tl, day, error } = entry.result;
  const selected = day?.alternatives[entry.selected] ?? null;
  const sections = useRef<HTMLDivElement>(null);
  // Cards below a list that grew or shrank slide to their new place.
  useFlip(sections, entry);

  const rerun = (inputs: WhatIfInputs) => {
    if (sameInputs(inputs, entry.inputs)) return;
    dispatchWhatIf({ type: 'run', inputs, result: runWhatIf(view, inputs) });
  };
  const onDate = (date: IsoDate) => rerun({ ...entry.inputs, date });
  const onLock = (key: string, locked: boolean) =>
    rerun({ ...entry.inputs, locks: locked ? [...entry.inputs.locks, key].sort() : entry.inputs.locks.filter((k) => k !== key) });
  const onRewind = () => dispatchWhatIf({ type: 'rewind' });
  const onReview = () => {
    if (!selected || !day) return;
    setPending({ inputs: entry.inputs, decisionDay: day.date, plan: selected, label: optionName(entry.selected), moneyHidden: !!tl?.moneyHidden });
    navigate('offer');
  };
  const notices = missingDataNotices(view, tl, day);
  const hours = requestHours(view);
  const changes = whatIf.past.length;

  return (
    <Page
      screen="whatif"
      breadcrumb={breadcrumb(view)}
      title={`${requestedName(view)} request`}
      status={<RequestStatePill state={view.request.state} />}
      sub={<>{requestSummary(view)}{hours && <> · <span className="sela-tnum">{hours}</span></>}</>}
      sample={sample}
      onNavigate={navigate}
    >
      <ErrorNotice message={actionError} onDismiss={clearError} />
      {error && <Notice tone="danger" title="Sela couldn't run this forecast">{error}</Notice>}
      {!view.capacityPlan && <Notice title="No capacity plan yet">Hours left per feature are missing, so Sela can't forecast anything.</Notice>}
      {notices.length > 0 && (
        <section aria-label="Missing data" className="sela-notices">
          {notices.map((n) => <Notice key={n.key} title={n.title}>{n.body}</Notice>)}
        </section>
      )}
      {view.capacityPlan && (
        <div ref={sections} className="sela-stack sela-flip">
          <Timeline entry={entry} onDate={onDate} />
          <Compare entry={entry} onSelect={(index) => dispatchWhatIf({ type: 'select', index })} />
          <div className="sela-split" data-flip-key="split">
            <Scope entry={entry} onLock={onLock} />
            <div className="sela-split__side sela-stack">
              <HoursCheck entry={entry} />
              <History onRewind={onRewind} />
            </div>
          </div>
        </div>
      )}
      {/* Mobbin: Origin forecast scenario ("Save or discard 1 change" bar, then a review step before committing) */}
      <div className="sela-changebar">
        <span className="sela-changebar__count">
          {changes === 0 ? 'No changes yet' : `${changes} change${changes === 1 ? '' : 's'} since run 1`}
        </span>
        <span className="sela-changebar__actions">
          <Button onClick={onRewind} disabled={!whatIf.past.length} aria-describedby="rewind-hint">Rewind</Button>
          <span id="rewind-hint" className="sela-visually-hidden">
            {whatIf.past.length ? 'Restore the previous forecast day, locks and results' : 'Nothing to rewind yet'}
          </span>
          <Button variant="primary" onClick={onReview} disabled={!selected}>
            Review and publish {selected ? optionName(entry.selected) : ''}
          </Button>
        </span>
      </div>
    </Page>
  );
}
