// src/components/applications/DocumentChecklist.jsx
// The list of documents for an application. Used in the apply form (files are kept in the browser until
// the family submits) and on the application page (files are on the server), so both look and work the same.

import { Badge } from '../common/Badge';
import { Spinner } from '../common/Spinner';
import { formatSize } from '../../utils/files';
import { FileText, Upload } from 'lucide-react';

const ACCEPT = '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png';

// How one document stands, from the files for it
function documentState(files, addedLabel) {
  if (files.length === 0) return { label: 'Missing', variant: 'warning' };
  if (files.some((f) => f.status === 'Needs another look')) return { label: 'Needs another look', variant: 'danger' };
  if (files.every((f) => f.status === 'Accepted')) return { label: 'Accepted', variant: 'success' };
  return { label: addedLabel, variant: 'brand' };
}

/**
 * items: [{ name, inPerson, files: [{ id, name, size, status?, note? }], busy?, error? }]
 * onAdd(name, FileList), onRemove(name, file), onView(name, file), onHandIn(name, true | false)
 * An item is `handIn` when the family chose to hand it to the office instead of uploading it.
 */
export function DocumentChecklist({
  items,
  canChange = true,
  addedLabel = 'Uploaded',
  intro,
  emptyMessage,
  onAdd,
  onRemove,
  onView,
  onHandIn,
}) {
  const required = items.filter((i) => !i.inPerson);
  const added = required.filter((i) => i.files.length > 0 || i.handIn).length;
  const hasInPerson = items.some((i) => i.inPerson);
  const anyBusy = items.some((i) => i.busy);

  return (
    <section className="rounded-xl glass-panel p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="text-base font-semibold text-white">Documents</h3>
        {required.length > 0 && (
          <p className="text-sm text-slate-300 tabular-nums">{added} of {required.length} added</p>
        )}
      </div>

      {required.length > 0 && (
        <div className="mt-3 h-1.5 rounded-full bg-slate-800 overflow-hidden" role="presentation">
          <div className="h-full bg-brand-600" style={{ width: `${(added / required.length) * 100}%` }} />
        </div>
      )}

      {items.length === 0 && emptyMessage && <p className="mt-3 text-sm text-slate-400">{emptyMessage}</p>}
      {items.length > 0 && intro && <p className="mt-3 text-sm text-slate-400">{intro}</p>}
      {/* Said once for every Aadhaar card on the list */}
      {canChange && items.some((i) => /^aadhaar/i.test(i.name) && !i.inPerson) && (
        <p className="mt-2 text-xs text-slate-500">
          A masked Aadhaar card is fine: it shows only the last 4 digits. You can download one from the UIDAI website or the mAadhaar app.
        </p>
      )}

      <ul className="mt-4 divide-y divide-slate-800 border-t border-slate-800">
        {items.filter((i) => !i.inPerson).map(({ name, handIn, files, busy, error }) => {
          const state = documentState(files, addedLabel);
          return (
            <li key={name} className="py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium text-slate-100">
                    {name}
                    {!handIn && <Badge variant={state.variant} size="sm">{state.label}</Badge>}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 empty:hidden">
                    {handIn && <span className="mt-1 text-xs text-slate-400">You will hand this in at the office</span>}
                    {handIn && canChange && onHandIn && (
                      <button
                        type="button"
                        onClick={() => onHandIn(name, false)}
                        className="text-xs text-brand-400 hover:text-brand-300 underline cursor-pointer"
                      >
                        Upload it instead
                      </button>
                    )}
                    {!handIn && files.length === 0 && canChange && onHandIn && (
                      <button
                        type="button"
                        onClick={() => onHandIn(name, true)}
                        className="text-xs text-brand-400 hover:text-brand-300 underline cursor-pointer"
                      >
                        I’ll hand this in at the office
                      </button>
                    )}
                  </div>
                </div>

                {!handIn && canChange && (
                  <label
                    className={`flex-shrink-0 inline-flex items-center gap-1.5 px-2.5 min-h-11 [@media(hover:hover)]:min-h-8 rounded-md text-sm text-slate-300 transition-colors duration-150 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-400 ${
                      anyBusy ? 'opacity-60 cursor-wait' : 'cursor-pointer hover:bg-slate-800 hover:text-slate-100'
                    } ${files.length === 0 ? '!text-brand-300 border border-slate-700' : ''}`}
                  >
                    {busy ? <Spinner size="sm" className="text-current" /> : <Upload className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />}
                    {busy ? 'Adding…' : files.length > 0 ? 'Add another' : 'Add file'}
                    <input
                      type="file"
                      accept={ACCEPT}
                      multiple
                      disabled={anyBusy}
                      onChange={(e) => {
                        const chosen = e.target.files;
                        onAdd(name, chosen);
                        e.target.value = '';
                      }}
                      className="sr-only"
                      aria-label={`Add a file for ${name}`}
                    />
                  </label>
                )}
              </div>

              {files.length > 0 && (
                <ul className="mt-2 flex flex-col gap-1">
                  {files.map((file) => (
                    <li key={file.id} className="flex items-center gap-2 text-sm">
                      <FileText className="w-4 h-4 flex-shrink-0 text-slate-500" strokeWidth={1.75} aria-hidden="true" />
                      <span className="min-w-0 truncate text-slate-400">{file.name}</span>
                      <span className="flex-shrink-0 text-xs text-slate-500 tabular-nums">{formatSize(file.size)}</span>
                      <span className="ml-auto flex-shrink-0 flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onView(name, file)}
                          className="px-2 py-1 rounded-md text-brand-400 hover:text-brand-300 hover:bg-brand-950/50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                        >
                          View
                        </button>
                        {canChange && file.status !== 'Accepted' && (
                          <button
                            type="button"
                            onClick={() => onRemove(name, file)}
                            aria-label={`Remove ${file.name}`}
                            className="px-2 py-1 rounded-md text-slate-400 hover:text-danger-400 hover:bg-danger-950 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger-400"
                          >
                            Remove
                          </button>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              {files.some((f) => f.note) && (
                <p className="mt-2 text-sm text-danger-400">{files.find((f) => f.note).note}</p>
              )}
              {error && <p role="alert" className="mt-2 text-sm text-danger-400">{error}</p>}
            </li>
          );
        })}
      </ul>

      {/* Papers that are only ever handed in at the office: one line, not a row each */}
      {hasInPerson && (
        <p className="py-3 border-t border-slate-800 text-sm text-slate-400">
          <span className="text-slate-200">Hand these in at the office:</span>{' '}
          {items.filter((i) => i.inPerson).map((i) => i.name).join(', ')}
        </p>
      )}

      {items.length > 0 && canChange && (
        <p className="pt-3 border-t border-slate-800 text-xs text-slate-500">
          PDF, JPG or PNG, up to 5 MB each. Big photos are made smaller automatically.
        </p>
      )}
    </section>
  );
}
