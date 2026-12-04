// Admin → Backups: the weekly encrypted copies the site makes of its database, and "back up now".
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ErrorBox, Spinner } from '../../components/ui.jsx';
import { useApp } from '../../context/AppContext.jsx';
import { useI18n } from '../../i18n/index.jsx';
import { api } from '../../lib/api.js';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';

const kb = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

// One usage bar: label, used / limit, percentage in words (never colour alone).
function Meter({ label, hint, bytes, limit, warnAt }) {
  const { t } = useI18n();
  const pct = Math.min(100, Math.round((bytes / limit) * 100));
  const warn = bytes >= limit * warnAt;
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <span className="font-semibold">{label}</span>
        <span dir="ltr" className="tabular-nums text-slate-600">{kb(bytes)} / {kb(limit)} · {pct}%</span>
      </div>
      <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        <div className={`h-full rounded-full ${warn ? 'bg-amber-500' : 'bg-emerald-600'}`} style={{ width: `${Math.max(pct, 1)}%` }} />
      </div>
      <p className={`mt-1 text-xs ${warn ? 'font-semibold text-amber-800' : 'text-slate-500'}`}>{warn ? `⚠️ ${t('health.nearlyFull')}` : hint}</p>
    </div>
  );
}

export function AdminBackups() {
  const { t, dateTime, number } = useI18n();
  const { notify } = useApp();
  useDocumentTitle(t('backups.title'));
  const { data, loading, error, reload } = useApi('/admin/backups');
  const [busy, setBusy] = useState(false);
  const [runError, setRunError] = useState(null);
  const runNow = async () => {
    setBusy(true); setRunError(null);
    try { await api('/admin/backups', { method: 'POST' }); notify(t('backups.done')); } catch (err) { setRunError(err); } finally { setBusy(false); reload(); }
  };
  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox error={error} />;
  const last = data.items.find((b) => b.ok);
  return (
    <div className="max-w-4xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">🛟 {t('backups.title')}</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">{t('backups.intro', { days: data.keepDays })}</p>
        </div>
        <button type="button" className="btn-primary" disabled={busy || !data.configured} onClick={runNow}>{busy ? t('common.loading') : `⬇️ ${t('backups.now')}`}</button>
      </div>
      {!data.configured && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">⚠️ {t('backups.notConfigured')}</p>}
      {data.alerts?.myEmailPlaceholder && (
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">⚠️ {t('health.placeholderEmail')} <Link to="/admin/account" className="link font-semibold">{t('health.changeEmail')}</Link></p>
      )}
      {data.storage && (
        <section className="card space-y-4 p-4">
          <h2 className="font-bold">💾 {t('health.storageTitle')}</h2>
          <Meter label={t('health.db')} hint={t('health.dbHint', { photos: number(data.storage.photos.count), size: kb(data.storage.photos.bytes) })} bytes={data.storage.db.bytes} limit={data.storage.db.limit} warnAt={data.warnAt} />
          {data.storage.blob && <Meter label={t('health.blob')} hint={t('health.blobHint', { n: number(data.storage.blob.count) })} bytes={data.storage.blob.bytes} limit={data.storage.blob.limit} warnAt={data.warnAt} />}
          <p className="text-xs text-slate-500">{t('health.storageNote')}</p>
        </section>
      )}
      {data.alerts && (
        <section className="card p-4 text-sm">
          <h2 className="font-bold">📧 {t('health.alertsTitle')}</h2>
          {data.alerts.mailOn && data.alerts.to.length
            ? <p className="mt-1">{t('health.alertsTo')} <span dir="ltr" className="font-mono text-xs">{data.alerts.to.join(', ')}</span></p>
            : <p className="mt-1 text-amber-800">{t('health.alertsOff')}</p>}
          <p className="mt-1 text-xs text-slate-500">{t('health.alertsWhat')}</p>
        </section>
      )}
      <ErrorBox error={runError} />
      <div className={`card p-4 text-sm ${last ? 'border-s-4 border-emerald-500' : 'border-s-4 border-amber-400'}`}>
        {last ? t('backups.last', { d: dateTime(last.created_at), size: kb(last.size), rows: number(last.rows) }) : t('backups.none')}
        <p className="mt-1 text-xs text-slate-500">{t('backups.schedule')}</p>
      </div>
      {/* The daily self-check (Vercel Cron): keeps the free database awake. */}
      <div className={`card p-4 text-sm border-s-4 ${data.daily && Date.now() - new Date(data.daily.at) < 3 * 864e5 ? 'border-emerald-500' : 'border-amber-400'}`}>
        <p>{data.daily ? `💓 ${t('backups.daily', { d: dateTime(data.daily.at) })}` : `⏳ ${t('backups.dailyNone')}`}</p>
        {data.daily?.mail && data.daily.mail !== 'off' && (
          <p className={`mt-1 ${data.daily.mail === 'ok' ? 'text-emerald-700' : 'text-rose-700'}`}>
            {data.daily.mail === 'ok' ? `📧 ${t('backups.mailOk')}` : `📧 ${t('backups.mailFailed')} (${data.daily.mail.replace('failed:', '')})`}
          </p>
        )}
        <p className="mt-1 text-xs text-slate-500">{t('backups.dailyHint')}</p>
      </div>
      {data.items.length > 0 && (
        <div className="card overflow-x-auto p-0">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500"><tr>
              {['date', 'how', 'size', 'rows', 'file'].map((h) => <th key={h} className="px-3 py-2 text-start">{t(`backups.col.${h}`)}</th>)}
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {data.items.map((b) => (
                <tr key={b.id} className={b.ok ? '' : 'bg-rose-50'}>
                  <td className="px-3 py-2">{dateTime(b.created_at)}</td>
                  <td className="px-3 py-2">{t(`backups.trigger.${b.trigger}`)}</td>
                  <td className="px-3 py-2">{b.size ? kb(b.size) : '—'}</td>
                  <td className="px-3 py-2">{b.rows ? number(b.rows) : '—'}</td>
                  <td className="px-3 py-2">
                    {!b.ok ? <span className="text-xs text-rose-700">❌ {b.error}</span>
                      : b.deleted ? <span className="text-xs text-slate-400">{t('backups.expired')}</span>
                        : <a href={b.url} className="link text-xs" download>{t('backups.download')}</a>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <section className="rounded-2xl bg-slate-50 p-4 text-xs leading-relaxed text-slate-600">
        <p className="font-semibold">🔐 {t('backups.howTitle')}</p>
        <ul className="ms-5 mt-1 list-disc space-y-0.5">{t('backups.how').split('|').map((x) => <li key={x}>{x}</li>)}</ul>
      </section>
    </div>
  );
}
