// src/pages/ApplicationPage.jsx — One application: progress, documents and details

import { useState, useEffect, useCallback } from 'react';
import { FormPage } from '../components/layout/FormPage';
import { ApplicationProgress } from '../components/applications/ApplicationProgress';
import { DocumentChecklist } from '../components/applications/DocumentChecklist';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { Alert } from '../components/common/Alert';
import { Spinner } from '../components/common/Spinner';
import { useDocumentViewer } from '../hooks/useDocumentViewer';
import {
  fetchApplication,
  fetchDocuments,
  uploadDocument,
  deleteDocument,
  fetchDocumentFile,
  resubmitApplication,
} from '../services/applicationService';
import {
  normalizeStatus,
  statusVariant,
  statusLabel,
  progressMessage,
  formatAmount,
  formatDate,
} from '../utils/applications';
import { prepareFile } from '../utils/files';

// The documents of an application, kept on the server.
// They can be changed only while the office has sent the application back (canChange).
function ServerDocuments({ appId, checklist, documents, canChange, onChanged }) {
  const { open: openViewer, viewer } = useDocumentViewer();
  const [busy, setBusy] = useState(null);
  const [errors, setErrors] = useState({});

  const fail = (name, message) => setErrors((prev) => ({ ...prev, [name]: message }));

  const items = checklist.map(({ name, inPerson, handIn }) => ({
    name,
    inPerson,
    handIn,
    busy: busy === name,
    error: errors[name],
    files: documents
      .filter((d) => d.DocType === name)
      .map((d) => ({ id: d.DocID, name: d.FileName, size: d.Size, status: d.Status, note: d.Note })),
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
    openViewer(file.name, () => fetchDocumentFile(appId, file.id));
  };

  return (
    <>
      {viewer}
      <DocumentChecklist
      items={items}
      canChange={canChange}
      addedLabel="Added"
      intro={
        canChange
          ? 'The office asked for changes. Fix the documents below, then send the application in again.'
          : 'These documents were sent with your application and cannot be changed.'
      }
      emptyMessage="This application was made before documents were collected with it, so it has no document list."
      onAdd={handleAdd}
      onRemove={handleRemove}
      onView={handleView}
      />
    </>
  );
}

export function ApplicationPage({ appId, notice, onBack, onEditAnswers }) {
  const [app, setApp] = useState(null);
  const [docs, setDocs] = useState({ checklist: [], documents: [], canChange: false });
  const [error, setError] = useState(null);
  const [resending, setResending] = useState(false);
  const [resendError, setResendError] = useState(null);
  const [resent, setResent] = useState(false);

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

  const status = normalizeStatus(app.Status);
  const returned = status === 'returned';
  const withOffice = status === 'submitted' || status === 'review';
  const docsComplete = docs.checklist.every(
    (c) => c.inPerson || c.handIn || docs.documents.some((d) => d.DocType === c.name)
  );

  const handleResubmit = async () => {
    setResending(true);
    setResendError(null);
    try {
      await resubmitApplication(app.AppID);
      setResent(true);
      await load();
    } catch (err) {
      setResendError(err.message || 'We could not send the application in again.');
    } finally {
      setResending(false);
    }
  };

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
      {notice && <Alert type="success">{notice}</Alert>}
      {resent && <Alert type="success">Your application has been sent in again. The office will check it.</Alert>}

      {returned && (
        <section className="rounded-xl border border-warning-900 bg-warning-950/40 p-5 sm:p-6">
          <h3 className="text-base font-semibold text-white">The office sent this back to you</h3>
          {app.Remarks && <p className="mt-2 text-sm text-slate-200">“{app.Remarks}”</p>}
          <p className="mt-3 text-sm text-slate-300">
            Fix what is asked, in your answers or in the documents below, then send the application in again.
          </p>
          {resendError && <p role="alert" className="mt-3 text-sm text-danger-400">{resendError}</p>}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button variant="secondary" onClick={() => onEditAnswers?.(app)}>
              Change my answers
            </Button>
            <Button variant="primary" onClick={handleResubmit} isLoading={resending} disabled={!docsComplete}>
              Send the application in again
            </Button>
            {!docsComplete && <span className="text-sm text-slate-400">Add every document first.</span>}
          </div>
        </section>
      )}

      {withOffice && (
        <section className="rounded-xl border border-brand-900 bg-brand-950/40 p-5 sm:p-6">
          <h3 className="text-base font-semibold text-white">Sent to the office</h3>
          <p className="mt-1.5 text-sm text-slate-300">
            This application cannot be changed now. If the office needs something fixed, it will send the
            application back to you here.
          </p>
        </section>
      )}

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
