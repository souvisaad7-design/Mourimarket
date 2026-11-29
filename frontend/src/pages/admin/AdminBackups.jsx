// Admin → Backups: the weekly encrypted copies the site makes of its database, and "back up now".
import { useState } from 'react';
import { ErrorBox, Spinner } from '../../components/ui.jsx';
import { useApp } from '../../context/AppContext.jsx';
import { useI18n } from '../../i18n/index.jsx';
import { api } from '../../lib/api.js';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';

const kb = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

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
