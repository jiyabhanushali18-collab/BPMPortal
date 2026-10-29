// src/components/family/FamilyMemberCard.jsx

import { ArrowRight } from 'lucide-react';
import { isStudentMember, getAge, getInitials } from '../../utils/family';

export function FamilyMemberCard({ member, isHead, onEdit, onDelete, onApplyAid }) {
  const isStudent = isStudentMember(member);
  const age = getAge(member.DOB);

  const meta = [member.Relation, age !== null ? `${age} yrs` : null].filter(Boolean).join(' · ');
  // The few facts that matter, each with a label
  const details = [
    isStudent && member.SchoolCollege ? ['Studying at', member.SchoolCollege] : null,
    member.Education ? ['Education', member.Education] : null,
    !isStudent && member.Occupation ? ['Work', member.Occupation] : null,
  ].filter(Boolean);

  const linkBtn =
    'px-2 py-1 rounded-md text-sm font-medium cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2';

  return (
    <article className="rounded-xl glass-card flex flex-col">
      <div className="p-5 flex items-start gap-3">
        <div
          className="w-11 h-11 rounded-full bg-brand-900 text-brand-200 flex items-center justify-center flex-shrink-0 text-sm font-semibold"
          aria-hidden="true"
        >
          {getInitials(member.Name)}
        </div>

        <div className="min-w-0 flex-1">
          <h3 className="text-base font-semibold text-white truncate">{member.Name}</h3>
          {meta && <p className="text-sm text-slate-400 truncate">{meta}</p>}
          {(isHead || member.BloodGroup) && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {isHead && (
                <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-brand-950 text-brand-300">Family head</span>
              )}
              {member.BloodGroup && (
                <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-danger-950 text-danger-300">
                  <span className="sr-only">Blood group </span>{member.BloodGroup}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      <dl className="px-5 pb-5 flex flex-col gap-2 text-sm flex-1">
        {details.length === 0 ? (
          <p className="text-slate-500">No education or work details yet.</p>
        ) : (
          details.map(([label, value]) => (
            <div key={label} className="grid grid-cols-[5.5rem_1fr] gap-2">
              <dt className="text-slate-500">{label}</dt>
              <dd className="text-slate-200 line-clamp-2">{value}</dd>
            </div>
          ))
        )}
      </dl>

      <div className="border-t border-slate-800 px-3 py-2 flex items-center justify-between gap-2">
        <div className="flex items-center">
          {onEdit && (
            <button
              type="button"
              onClick={() => onEdit(member)}
              aria-label={`Edit ${member.Name}`}
              className={`${linkBtn} text-slate-300 hover:text-white hover:bg-slate-800 focus-visible:ring-slate-400`}
            >
              Edit
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              onClick={() => onDelete(member.FamilyMemberID)}
              aria-label={`Remove ${member.Name} from family`}
              className={`${linkBtn} text-slate-400 hover:text-danger-400 hover:bg-danger-950 focus-visible:ring-danger-400`}
            >
              Remove
            </button>
          )}
        </div>
        {isStudent && onApplyAid && (
          <button
            type="button"
            onClick={() => onApplyAid(member)}
            aria-label={`Apply for a loan or scholarship for ${member.Name}`}
            className={`${linkBtn} text-brand-400 hover:text-brand-300 hover:bg-brand-950/50 focus-visible:ring-brand-400 inline-flex items-center gap-1.5`}
          >
            Apply for support
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>
    </article>
  );
}
