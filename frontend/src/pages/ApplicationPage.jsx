// src/pages/ApplicationPage.jsx — One application: progress, documents and details

import { useState, useEffect, useCallback } from 'react';
import { FormPage } from '../components/layout/FormPage';
import { ApplicationProgress } from '../components/applications/ApplicationProgress';
import { DocumentChecklist } from '../components/applications/DocumentChecklist';
import { Badge } from '../components/common/Badge';
import { Alert } from '../components/common/Alert';
import { Spinner } from '../components/common/Spinner';
import {
  fetchApplication,
  fetchDocuments,
  uploadDocument,
  deleteDocument,
  openDocument,
} from '../services/applicationService';
import { statusVariant, statusLabel, progressMessage, formatAmount, formatDate } from '../utils/applications';
import { prepareFile } from '../utils/files';

// The documents of an application, kept on the server
function ServerDocuments({ appId, checklist, documents, canChange, onChanged }) {
  const [busy, setBusy] = useState(null);
  const [errors, setErrors] = useState({});

  const fail = (name, message) => setErrors((prev) => ({ ...prev, [name]: message }));

  const items = checklist.map(({ name, inPerson }) => ({
    name,
    inPerson,
    busy: busy === name,
    error: errors[name],
    files: documents
      .filter((d) => d.DocType === name)
      .map((d) => ({ id: d.DocID, name: d.FileName, size: d.Size, status: d.Status, note: d.Note, doc: d })),
  }));

  const handleAdd = async (name, fileList) => {
    const chosen = Array.from(fileList || []);
    if (chosen.length === 0) return;
    fail(name, null);
    setBusy(name);
    try {
      for (const original of chosen) {
        const file = await prepareFile(original);
        const res = await uploadDocument(appId, name, file);
        onChanged((prev) => [...prev, res.document]);
      }
    } catch (err) {
      fail(name, err.message || 'We could not upload this file. Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const handleRemove = async (name, file) => {
    fail(name, null);
    try {
      await deleteDocument(appId, file.id);
      onChanged((prev) => prev.filter((d) => d.DocID !== file.id));
    } catch (err) {
      fail(name, err.message || 'We could not remove this file.');
    }
  };

  const handleView = async (name, file) => {
    fail(name, null);
    try {
      await openDocument(appId, file.id);
    } catch (err) {
      fail(name, err.message || 'We could not open this file.');
    }
  };

  const required = checklist.filter((c) => !c.inPerson);
  const added = required.filter((c) => documents.some((d) => d.DocType === c.name)).length;

  return (
    <DocumentChecklist
      items={items}
      canChange={canChange}
      addedLabel="Added"
      intro={
        canChange
          ? added < required.length
            ? 'Add these so the office can check your application. A clear photo from your phone is fine.'
            : 'All documents are in. The office will check them.'
          : undefined
      }
      emptyMessage="This application was made before documents could be added, so it has no document list. To add documents, start a new application. Your family’s details are kept."
      onAdd={handleAdd}
      onRemove={handleRemove}
      onView={handleView}
    />
  );
}

export function ApplicationPage({ appId, notice, noticeType = 'success', onBack }) {
  const [app, setApp] = useState(null);
  const [docs, setDocs] = useState({ checklist: [], documents: [], canChange: false });
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      const [application, documentData] = await Promise.all([fetchApplication(appId), fetchDocuments(appId)]);
      setApp(application);
      setDocs(documentData);
    } catch (err) {
      setError(err.message || 'We could not load this application.');
    }
  }, [appId]);

  useEffect(() => {
    load();
  }, [load]);

  if (error || !app) {
    return (
      <FormPage backLabel="Back to applications" onBack={onBack} title="Application">
        {error ? (
          <Alert type="error">{error}</Alert>
        ) : (
          <div className="py-16 flex flex-col items-center gap-3">
            <Spinner size="lg" className="text-brand-400" />
            <p className="text-sm text-slate-400">Loading your application…</p>
          </div>
        )}
      </FormPage>
    );
  }

  const details = [
    ['Student', app.ApplicantName],
    ['Institution', app.InstitutionName],
    ['Course', app.CourseName],
    ['Academic year', app.AcademicYear],
    ['Filed on', formatDate(app.SubmittedDate)],
    ['Amount requested', formatAmount(app.AmountRequested)],
  ].filter(([, value]) => value);

  return (
    <FormPage
      backLabel="Back to applications"
      onBack={onBack}
      title={`${app.Category}${app.CourseName ? ` — ${app.CourseName}` : ''}`}
      subtitle={`For ${app.ApplicantName} · ${app.AppUID}`}
      headerExtra={
        <div className="mt-4 flex items-center gap-3">
          <Badge variant={statusVariant(app.Status)} size="sm">{statusLabel(app.Status)}</Badge>
          {formatAmount(app.AmountRequested) && (
            <span className="text-xl font-semibold text-white tabular-nums">{formatAmount(app.AmountRequested)}</span>
          )}
        </div>
      }
    >
      {notice && <Alert type={noticeType}>{notice}</Alert>}

      <section className="rounded-xl glass-panel p-5 sm:p-6">
        <h3 className="text-base font-semibold text-white mb-5">Progress</h3>
        <ApplicationProgress app={app} />
        <p className="mt-5 text-sm text-slate-300">{progressMessage(app)}</p>
      </section>

      <ServerDocuments
        appId={app.AppID}
        checklist={docs.checklist}
        documents={docs.documents}
        canChange={docs.canChange}
        onChanged={(update) => setDocs((prev) => ({ ...prev, documents: update(prev.documents) }))}
      />

      <section className="rounded-xl glass-panel p-5 sm:p-6">
        <h3 className="text-base font-semibold text-white mb-4">Details</h3>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 text-sm">
          {details.map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-slate-500">{label}</dt>
              <dd className="text-slate-200 break-words">{value}</dd>
            </div>
          ))}
        </dl>
      </section>
    </FormPage>
  );
}
