'use client';

import { useEffect, useState } from 'react';
import { Bug, Download, Trash2 } from 'lucide-react';
import { clearBugReports, deleteBugReport, downloadBugReport, getBugReport, listBugReports, type BugReportMeta } from './bug-reports.ts';

/** Lists the developer-mode bug reports kept on this device. */
export function BugReportList() {
  const [reports, setReports] = useState<BugReportMeta[] | null>(null);
  const reload = () => { void listBugReports().then(setReports); };
  useEffect(reload, []);

  const download = async (id: string) => {
    const report = await getBugReport(id);
    if (!report) return;
    const note = window.prompt('What went wrong? (optional note saved inside the report)');
    downloadBugReport(report, note?.trim() || undefined);
  };
  const remove = async (id: string) => { await deleteBugReport(id); reload(); };
  const clear = async () => { await clearBugReports(); reload(); };

  if (reports === null) return null;
  return <div className="bug-report-list">
    {reports.length === 0 ? <p className="settings-service-note">No bug reports saved yet. Recite once with Developer mode on.</p> : <>
      {reports.map((report) => <div className="bug-report-row" key={report.id}>
        <span className="bug-report-icon"><Bug size={16} /></span>
        <div className="bug-report-body">
          <b>{new Date(report.startedAt).toLocaleString()} · {Math.round(report.seconds)}s · {report.events} events · {report.reason}</b>
          {report.summary ? <small>{report.summary}</small> : null}
        </div>
        <button type="button" onClick={() => { void download(report.id); }} aria-label={`Download bug report ${report.id}`}><Download size={16} /></button>
        <button type="button" onClick={() => { void remove(report.id); }} aria-label={`Delete bug report ${report.id}`}><Trash2 size={16} /></button>
      </div>)}
      <button className="voice-pack-secondary" type="button" onClick={() => { void clear(); }}>Delete all bug reports</button>
    </>}
  </div>;
}
