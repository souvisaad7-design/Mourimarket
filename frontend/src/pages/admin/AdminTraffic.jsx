// Admin → Visitors: the site's own statistics (no outside service, no cookies, nothing personal).
// One single-series chart (visitors per day), headline numbers as tiles, and labelled bars for
// pages, sources and devices. Page views and visitors have different scales, so they are never
// drawn on one chart with two axes.
import { useState } from 'react';
import { ErrorBox, Spinner } from '../../components/ui.jsx';
import { useI18n } from '../../i18n/index.jsx';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';

function Tile({ label, value, prev, hint }) {
  const { t, number } = useI18n();
  const change = prev > 0 ? Math.round(((value - prev) / prev) * 100) : null;
  return (
    <div className="card p-4">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-bold ltr-nums">{number(value)}</p>
      {change !== null && (
        <p className={`text-xs font-semibold ${change >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
          <bdi dir="ltr">{change >= 0 ? '▲' : '▼'} {Math.abs(change)}%</bdi> {t('traffic.vsPrevious')}
        </p>
      )}
      {hint && <p className="text-[11px] text-slate-400">{hint}</p>}
    </div>
  );
}

/** Visitors per day: one series, thin bars anchored to the baseline, hover tooltip, recessive grid. */
function DailyChart({ series }) {
  const { t, date, number } = useI18n();
  const max = Math.max(1, ...series.map((d) => d.visitors));
  // Whole-number ticks only (no repeated "1" when traffic is small).
  const ticks = max >= 4 ? [max, Math.round(max / 2), 0] : [max, 0];
  return (
    <figure className="card p-4">
      <figcaption className="mb-3 text-sm font-bold">{t('traffic.visitorsPerDay')}</figcaption>
      {/* Time runs left to right (oldest → newest) in every language, as charts conventionally do. */}
      <div className="flex gap-2" dir="ltr">
        <div className="flex h-44 flex-col justify-between text-end text-[10px] text-slate-400" aria-hidden="true">
          {ticks.map((v, i) => <span key={i} className="ltr-nums">{number(v)}</span>)}
        </div>
        <div className="relative flex h-44 flex-1 items-end gap-[2px] border-b border-slate-200" role="img" aria-label={t('traffic.visitorsPerDay')}>
          {ticks.length === 3 && <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-slate-100" />}
          {series.map((d) => (
            <div key={d.day} className="group relative flex h-full flex-1 items-end" tabIndex={0}>
              <div className="w-full rounded-t-[4px] bg-brand-600 transition group-hover:bg-brand-800 group-focus:bg-brand-800"
                style={{ height: `${d.visitors ? Math.max(3, (d.visitors / max) * 100) : 0}%` }} />
              <span className="pointer-events-none absolute bottom-full start-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-lg bg-ink px-2 py-1 text-[11px] text-white shadow group-hover:block group-focus:block" dir="auto">
                {date(d.day)}<br />{t('traffic.visitorsN', { n: number(d.visitors) })} · {t('traffic.viewsN', { n: number(d.views) })}
              </span>
            </div>
          ))}
        </div>
      </div>
      <div className="mt-1 flex justify-between ps-8 text-[11px] text-slate-400" dir="ltr"><span><bdi>{date(series[0].day)}</bdi></span><span><bdi>{date(series[series.length - 1].day)}</bdi></span></div>
    </figure>
  );
}

/** Labelled horizontal bars (identity is the text label, not a colour). */
function Bars({ title, rows, label, valueKey }) {
  const { number } = useI18n();
  const total = rows.reduce((n, r) => n + r[valueKey], 0) || 1;
  const max = Math.max(1, ...rows.map((r) => r[valueKey]));
  return (
    <section className="card p-4">
      <h3 className="mb-3 text-sm font-bold">{title}</h3>
      {rows.length ? (
        <ul className="space-y-2 text-sm">
          {rows.map((r) => (
            <li key={label(r)}>
              <div className="flex justify-between gap-2"><span className="truncate">{label(r)}</span><span className="shrink-0 text-slate-500 ltr-nums">{number(r[valueKey])} · {Math.round((100 * r[valueKey]) / total)}%</span></div>
              <div className="mt-1 h-1.5 rounded-full bg-slate-100"><div className="h-1.5 rounded-full bg-brand-600" style={{ width: `${(100 * r[valueKey]) / max}%` }} /></div>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-slate-500">—</p>}
    </section>
  );
}

export function AdminTraffic() {
  const { t } = useI18n();
  useDocumentTitle(t('traffic.title'));
  const [days, setDays] = useState(30);
  const { data, loading, error } = useApi(`/admin/traffic?days=${days}`, undefined, [days]);
  const name = (group, k) => { const s = t(`traffic.${group}.${k}`); return s.startsWith('traffic.') ? k : s; };
  return (
    <div className="max-w-5xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold">📈 {t('traffic.title')}</h1>
          <p className="mt-1 text-sm text-slate-500">{t('traffic.intro')}</p>
        </div>
        <div className="flex gap-1.5" role="radiogroup" aria-label={t('traffic.period')}>
          {[7, 30, 90].map((d) => (
            <button key={d} type="button" role="radio" aria-checked={days === d} onClick={() => setDays(d)}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold ${days === d ? 'bg-ink text-white' : 'bg-slate-100 text-slate-700'}`}>{t('pro.report.days', { n: d })}</button>
          ))}
        </div>
      </div>
      <ErrorBox error={error} />
      {loading && !data ? <Spinner /> : data && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile label={t('traffic.today')} value={data.today.visitors} hint={t('traffic.viewsN', { n: data.today.views })} />
            <Tile label={t('traffic.visitors')} value={data.totals.visitor_days} prev={data.previous.visitor_days} hint={t('traffic.visitorsHint')} />
            <Tile label={t('traffic.views')} value={data.totals.views} prev={data.previous.views} />
            <Tile label={t('traffic.perVisit')} value={data.totals.visitor_days ? Math.round((10 * data.totals.views) / data.totals.visitor_days) / 10 : 0} />
          </div>
          <DailyChart series={data.series} />
          <div className="grid gap-4 md:grid-cols-3">
            <Bars title={t('traffic.topPages')} rows={data.pages} valueKey="views" label={(r) => name('page', r.page)} />
            <Bars title={t('traffic.sources')} rows={data.sources} valueKey="views" label={(r) => name('source', r.source)} />
            <Bars title={t('traffic.devices')} rows={data.devices} valueKey="visitors" label={(r) => name('device', r.device)} />
          </div>
          <p className="rounded-2xl bg-slate-50 p-4 text-xs leading-relaxed text-slate-600">🔒 {t('traffic.privacy')}</p>
        </>
      )}
    </div>
  );
}
