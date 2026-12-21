import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import type { ReleaseForecastResult } from '../../../../src/release/forecast.ts';
import type { ReleaseImport } from '../../../../src/release/types.ts';
import { Button, Card, Notice } from '../../../ui/primitives/index.ts';
import type { ImportInvoke } from './ReleaseImport.tsx';

const fields = [
  { key: 'requestedHours', label: 'Hours needed for the change', min: .01, max: 10000 },
  { key: 'spareHours', label: 'Spare hours before launch', min: 0, max: 10000 },
  { key: 'extraHours', label: 'Maximum extra hours you can buy', min: 0, max: 10000 },
  { key: 'hourlyRate', label: 'Internal hourly cost (USD)', min: 0, max: 1000000 },
] as const;
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const hours = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

export function ReleaseReadiness({ data, invoke }: { data: ReleaseImport; invoke: ImportInvoke }) {
  const id = useId();
  const [values, setValues] = useState({ requestedHours: '', spareHours: '0', extraHours: '0', hourlyRate: '0' });
  const [result, setResult] = useState<ReleaseForecastResult | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setResult(null);
    try {
      setResult(await invoke('provider.forecastRelease', {
        mode: data.mode, versionId: data.release.id,
        requestedHours: Number(values.requestedHours), spareHours: Number(values.spareHours),
        extraHours: Number(values.extraHours), hourlyRate: Number(values.hourlyRate),
      }) as ReleaseForecastResult);
    } catch {
      setResult({ state: 'failed', httpStatus: null, message: 'Could not calculate options. Try again or check access.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Can this change fit?" meta={data.mode === 'live' ? 'Live Jira · read-only' : 'Sample data'}>
      <div className="sela-stack sela-stack--tight">
        <p>Use the imported remaining estimates to compare buying hours with moving work out of this release.</p>
        <p className="sela-muted">One shared pool of hours, not a staffing or date guarantee. Issues with missing estimates or unresolved dependencies are not offered as swaps. Nothing is changed in Jira.</p>
        <form className="sela-stack sela-stack--tight" onSubmit={(e) => void run(e)}>
          {fields.map(({ key, label, min, max }) => (
            <div key={key}>
              <label htmlFor={id + key}>{label}</label>{' '}
              <input className="sela-import__select" id={id + key} value={values[key]} type="number" min={min} max={max}
                step=".01" required disabled={busy}
                onChange={(e) => { setValues({ ...values, [key]: e.target.value }); setResult(null); }} />
            </div>
          ))}
          <div><Button type="submit" variant="primary" disabled={busy}>{busy ? 'Checking the release…' : 'Compare release options'}</Button></div>
        </form>
        {result && result.state !== 'forecast' && (
          <Notice tone={result.state === 'denied' ? 'danger' : 'warning'} live title={result.state === 'denied' ? 'Access denied' : 'Could not check options'}>{result.message}</Notice>
        )}
        {result?.state === 'forecast' && (
          <div aria-live="polite">
            <h3>Options for {result.releaseName}</h3>
            <p>{result.issueCount} issues checked · {result.notConsidered} excluded as swaps · read {result.observedAt}</p>
            {result.scopeRequired ? <p>There are more than 12 eligible swaps. Try a smaller release.</p>
              : result.options.length ? <ol>{result.options.map((option) => (
                <li key={option.deferred.join(',')}>
                  <strong>{option.deferred.length ? 'Move ' + option.deferred.join(', ') : 'Keep all current issues'}</strong>
                  {' · '}{hours.format(option.shortfall.delivery)} extra h · {option.addedCost === null ? 'cost unknown' : usd.format(option.addedCost)} internal cost
                </li>
              ))}</ol> : <p>Does not fit under these assumptions{result.missingHours === null ? '' : ': at least ' + hours.format(result.missingHours) + ' extra h needed'}. No work was changed.</p>}
          </div>
        )}
      </div>
    </Card>
  );
}
