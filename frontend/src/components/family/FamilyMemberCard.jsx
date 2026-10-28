// src/components/family/FamilyMemberCard.jsx

import { Trash2, Pencil, ArrowRight } from 'lucide-react';
import { isStudentMember, getAge, getInitials } from '../../utils/family';

export function FamilyMemberCard({ member, isHead, onEdit, onDelete, onApplyAid }) {
  const isStudent = isStudentMember(member);
  const age = getAge(member.DOB);

  const meta = [member.Relation, age !== null ? `${age} yrs` : null].filter(Boolean).join(' · ');
  // One useful line: where they study, otherwise what they do
  const detail = isStudent ? member.SchoolCollege || member.Education : member.Occupation;

  return (
    <article className="group rounded-xl glass-card flex flex-col">
      <div className="p-5 flex items-start gap-3 flex-1">
        <div
          className="w-11 h-11 rounded-full bg-brand-900 text-brand-200 flex items-center justify-center flex-shrink-0 text-sm font-semibold"
          aria-hidden="true"
        >
          {getInitials(member.Name)}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="text-base font-semibold text-white truncate">{member.Name}</h3>
            {member.BloodGroup && (
              <span className="flex-shrink-0 text-xs font-medium px-1.5 py-0.5 rounded bg-danger-950 text-danger-300">
                <span className="sr-only">Blood group </span>{member.BloodGroup}
              </span>
            )}
          </div>
          {meta && <p className="text-sm text-slate-400 truncate">{meta}</p>}
          {isHead && (
            <p className="mt-1 inline-block text-xs font-medium px-1.5 py-0.5 rounded bg-brand-950 text-brand-300">
              Family head
            </p>
          )}
          {detail && <p className="mt-2 text-sm text-slate-300 line-clamp-2">{detail}</p>}
        </div>

        {(onEdit || onDelete) && (
          <div className="flex items-center -mr-1.5 -mt-1 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition">
            {onEdit && (
              <button
                onClick={() => onEdit(member)}
                aria-label={`Edit ${member.Name}`}
                type="button"
                className="p-1.5 rounded-lg text-slate-500 hover:text-brand-300 hover:bg-brand-950 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
              >
                <Pencil className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
            {onDelete && (
              <button
                onClick={() => onDelete(member.FamilyMemberID)}
                aria-label={`Remove ${member.Name} from family`}
                type="button"
                className="p-1.5 rounded-lg text-slate-500 hover:text-danger-400 hover:bg-danger-950 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger-400"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </div>

      {isStudent && onApplyAid && (
        <button
          onClick={() => onApplyAid(member)}
          type="button"
          aria-label={`Apply for a loan or scholarship for ${member.Name}`}
          className="px-5 py-2.5 border-t border-slate-800 text-sm font-medium text-brand-400 hover:text-brand-300 hover:bg-brand-950/50 rounded-b-xl flex items-center justify-between cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-400"
        >
          Apply for support
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </button>
      )}
    </article>
  );
}
