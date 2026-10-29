// src/components/family/FamilyMemberCard.jsx — A short summary of one person. Everything else is on their own page.

import { ArrowRight } from 'lucide-react';
import { isStudentMember, ageLabel, getInitials, missingDetails } from '../../utils/family';

export function FamilyMemberCard({ member, isHead, onOpen, onApplyAid }) {
  const isStudent = isStudentMember(member);
  const meta = [member.Relation, ageLabel(member.DOB)].filter(Boolean).join(' · ');
  const missing = missingDetails(member);
  // One useful line: where they study, otherwise what they do
  const detail = isStudent ? member.SchoolCollege || member.Education : member.Occupation || member.Education;

  const linkBtn =
    'px-2 py-1 rounded-md text-sm font-medium cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2';

  return (
    <article className="rounded-xl glass-card flex flex-col">
      <div className="p-5 flex items-start gap-3 flex-1">
        <div
          className="w-11 h-11 rounded-full bg-brand-900 text-brand-200 flex items-center justify-center flex-shrink-0 text-sm font-semibold"
          aria-hidden="true"
        >
          {getInitials(member.Name)}
        </div>

        <div className="min-w-0 flex-1">
          <h3 className="text-base font-semibold">
            <button
              type="button"
              onClick={() => onOpen(member)}
              className="max-w-full truncate text-left text-white hover:text-brand-300 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
            >
              {member.Name}
            </button>
          </h3>
          {meta && <p className="text-sm text-slate-400 truncate">{meta}</p>}

          {(isHead || isStudent) && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {isHead && <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-brand-950 text-brand-300">Family head</span>}
              {isStudent && <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-info-950 text-info-300">Student</span>}
            </div>
          )}

          {detail && <p className="mt-2 text-sm text-slate-300 line-clamp-2">{detail}</p>}
          {missing.length > 0 && (
            <p className="mt-2 text-xs text-warning-400">Please add {missing.join(' and ')}</p>
          )}
        </div>
      </div>

      <div className="border-t border-slate-800 px-3 py-2 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onOpen(member)}
          aria-label={`View ${member.Name}`}
          className={`${linkBtn} text-slate-300 hover:text-white hover:bg-slate-800 focus-visible:ring-slate-400 inline-flex items-center gap-1.5`}
        >
          View details
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </button>
        {isStudent && onApplyAid && (
          <button
            type="button"
            onClick={() => onApplyAid(member)}
            aria-label={`Apply for a loan or scholarship for ${member.Name}`}
            className={`${linkBtn} text-brand-400 hover:text-brand-300 hover:bg-brand-950/50 focus-visible:ring-brand-400`}
          >
            Apply for support
          </button>
        )}
      </div>
    </article>
  );
}
