import { useEffect, useState } from 'react';
import { planSummary, productionCsv } from '../../core/export';
import type { SolveResult } from '../../core/solver';
import { useT } from '../../i18n';
import { shareUrl } from '../../state/share';
import { useStore } from '../../state/store';
import { useData } from '../context';
import { useFormat } from '../format';
import { download } from './download';

const btn = 'rounded border border-zinc-700 px-2 py-0.5 text-xs text-zinc-300 hover:bg-zinc-800';

/** CSV download and "copy summary" for the current plan. */
export function ExportActions({ result }: { result: SolveResult }) {
  const t = useT();
  const data = useData();
  const f = useFormat();
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle');

  useEffect(() => {
    if (copy === 'idle') return;
    const timer = setTimeout(() => setCopy('idle'), 1800);
    return () => clearTimeout(timer);
  }, [copy]);

  const csv = () => {
    const text = productionCsv(data, result, t, { decimalComma: f.lang === 'de' });
    // The byte order mark makes Excel read the file as UTF-8.
    download('foundry-production.csv', `﻿${text}`, 'text/csv;charset=utf-8');
  };

  const summary = async () => {
    const { plan, version } = useStore.getState();
    const text = planSummary(data, plan, result, t, f.num, shareUrl({ version: version ?? data.version, plan }));
    try {
      await navigator.clipboard.writeText(text);
      setCopy('copied');
    } catch {
      setCopy('failed');
    }
  };

  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <button type="button" className={btn} title={t.exportCsvTitle} aria-label={t.exportCsvTitle} onClick={csv}>
        ⤓ {t.exportCsv}
      </button>
      <button type="button" className={`${btn} min-w-36`} title={t.copySummaryTitle} aria-live="polite" onClick={summary}>
        {copy === 'copied' ? `✓ ${t.copied}` : copy === 'failed' ? t.copyFailed : t.copySummary}
      </button>
    </div>
  );
}
