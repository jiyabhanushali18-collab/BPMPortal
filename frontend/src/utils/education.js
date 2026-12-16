// src/utils/education.js — The lists the member form chooses from (spec section 4.2).
// Keep these in step with the lists in backend/routes/family.js, which checks them again on the server.

const nth = (n) => `${n}${[11, 12, 13].includes(n % 100) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th')}`;
const years = (name, count) => Array.from({ length: count }, (_, i) => `${name} - ${nth(i + 1)} year`);
// The level someone is at now (or the last one they studied), from school to a doctorate
export const EDUCATION_LEVELS = [
  'No schooling', 'Playgroup or Nursery', 'Junior KG', 'Senior KG', ...Array.from({ length: 12 }, (_, i) => `${nth(i + 1)} Std`),
  ...years('Diploma or ITI', 3), ...years('Graduation', 5), 'Masters - 1st year', 'Masters - 2nd year', 'Professional degree', 'Doctorate',
];
// Faculty or field of study: asked from the 11th Std upwards, optional. "Others" lets the person type it.
export const FACULTIES = ['Science', 'Commerce', 'Arts', 'Engineering', 'Medical', 'Law', 'Management', 'Computer science or IT', 'Pharmacy', 'Education', 'Others'];
// The youngest age at which each level is possible (spec §4.2, PROPOSED). Generous on purpose: it only stops
// clear mistakes such as a 5-year-old in Masters. Keep in step with backend/routes/family.js.
export function minAgeFor(level) {
  const pre = { 'Playgroup or Nursery': 2, 'Junior KG': 3, 'Senior KG': 4 }[level];
  if (pre) return pre;
  const std = /^(\d{1,2})(?:st|nd|rd|th) Std$/.exec(level || '');
  if (std) return +std[1] + 4;
  const year = /^(Diploma or ITI|Graduation|Masters) - (\d)(?:st|nd|rd|th) year$/.exec(level || '');
  if (year) return { 'Diploma or ITI': 13, Graduation: 16, Masters: 19 }[year[1]] + +year[2];
  return { 'Professional degree': 18, Doctorate: 21 }[level] || 0;
}
// Retired is not possible this young (PROPOSED)
export const MIN_RETIRED_AGE = 35;
// The hostel question starts at the 7th Std, as on the application form
export const asksHostel = (level) => EDUCATION_LEVELS.indexOf(level) >= EDUCATION_LEVELS.indexOf('7th Std');
// A surname typed in "Other", tidied: "mange" and "MANGE" become "Mange", "d'souza" becomes "D'Souza"; a mixed one like "DeSouza" stays as typed
export const tidySurname = (text) => String(text || '').trim().replace(/\s+/g, ' ').split(' ')
  .map((word) => (word === word.toLowerCase() || word === word.toUpperCase() ? word.toLowerCase().replace(/(^|['-])([a-z])/g, (m, sep, ch) => sep + ch.toUpperCase()) : word))
  .join(' ');

// Playgroup, Nursery and KG come before the 1st Std and have no results
export const isPreSchool = (level) => ['Playgroup or Nursery', 'Junior KG', 'Senior KG'].includes(level);
// From a diploma upwards it is a course at a college, so the course name is asked
export const isCollegeLevel = (level) => EDUCATION_LEVELS.indexOf(level) >= EDUCATION_LEVELS.indexOf('Diploma or ITI - 1st year');
export const needsFaculty = (level) => EDUCATION_LEVELS.indexOf(level) >= EDUCATION_LEVELS.indexOf('11th Std');

// A person saved before the new list: the class or year they were in becomes the level; otherwise they choose again
export function legacyLevel(member) {
  const c = String(member.CurrentClass || '');
  const std = /^Std (\d{1,2})$/.exec(c);
  if (std && +std[1] >= 1 && +std[1] <= 12) return `${nth(+std[1])} Std`;
  const year = ['First', 'Second', 'Third', 'Fourth', 'Fifth'].indexOf(c.replace(' year', ''));
  if (c.endsWith(' year') && year >= 0) return `Graduation - ${nth(year + 1)} year`;
  if (c === 'PG first year') return 'Masters - 1st year';
  if (c === 'PG second year') return 'Masters - 2nd year';
  return member.EducationLevel === 'No schooling' ? 'No schooling' : '';
}

export const OCCUPATIONS = [
  'Student', 'Salaried job', 'Business', 'Farming', 'Daily wage or labour', 'Homemaker', 'Retired', 'Not working',
  // the rest of the original form's list
  'Retail shop or kirana', 'Wholesale trading', 'IT or software', 'Doctor', 'Engineer', 'Chartered accountant or finance',
  'Lawyer', 'Teacher or professor', 'Hotel, restaurant or catering', 'Government service', 'Self-employed', 'Construction work',
  'Driver or transport', 'Artisan or craftsman', 'Police, military or security', 'Priest or religious work', 'Other',
];

// Everyone who may have an income is asked for it; only a student, a homemaker and someone not working are not
export const isEarner = (occupation) => Boolean(occupation) && !['Student', 'Homemaker', 'Not working'].includes(occupation);

export const isStudentOccupation = (occupation) => occupation === 'Student';

// Brought back from the original form (spec §4.2 and §5.3). Keep in step with backend/routes/family.js and backend/formLists.js.
export const SURNAMES = ['Mange', 'Bhadra', 'Mav', 'Gajra', 'Hurbada', 'Dama', 'Kataria'];
export const MARITAL_STATUSES = ['Unmarried', 'Married', 'Divorced', 'Widowed'];
export const INSURANCE_TYPES = ['Ayushman Bharat (government)', 'Other government scheme', 'Private policy'];
export const BOARDS = [
  'SSC / HSC (Maharashtra State Board)', 'GSEB (Gujarat State Board)', 'CBSE', 'ICSE / ISC', 'IB', 'NIOS',
  'Mumbai University', 'Gujarat University', 'Savitribai Phule Pune University', 'GTU', 'Other university', 'Other',
];
export const STREAMS = [
  'Science (PCM: Physics, Chemistry, Maths)', 'Science (PCB: Physics, Chemistry, Biology)', 'Science (PCMB: all four)',
  'Engineering (B.Tech, B.E.)', 'Medical (MBBS, BDS, Nursing)', 'Pharmacy (B.Pharm, D.Pharm)', 'Computer science or IT (BCA)',
  'Architecture (B.Arch)', 'Commerce (Std 11 to 12, B.Com)', 'Business administration (BBA)', 'CA (Chartered accountancy)',
  'Finance, banking or insurance', 'Arts (Std 11 to 12, BA)', 'Law (LLB)', 'Education (B.Ed, D.Ed)', 'Social work (MSW)',
  'Journalism or mass communication', 'Fine arts, design or fashion', 'MBA or PGDM', 'MBA Finance', 'MBA HR', 'MBA Marketing',
  'Diploma, ITI or polytechnic', 'Vocational or skill course', 'M.Sc. or M.Tech.', 'M.Com.', 'M.A.', 'PhD or doctorate', 'Other',
];
export const LIFE_STATUSES = ['Dependent', 'Earning', 'Studying', 'Retired'];
export const RESULT_STATUSES = ['Result known', 'Result awaited', 'First year, no earlier result'];
export const RATION_CARDS = ['Yellow (APL)', 'White', 'Green (BPL)', 'Blue (AAY)', 'Pink', 'Orange (PHH)'];
export const BUSINESS_TYPES = [
  'Retail shop or kirana', 'Wholesale trading', 'IT or software services', 'Doctor', 'Chartered accountant or finance', 'Farming',
  'Hotel, restaurant or catering', 'Government service', 'Private job', 'Self-employed', 'Retired or pensioner', 'Homemaker', 'Student', 'Other',
];
// Bharapar Pragati Mandal's departments, from the original portal (spec §4.2). Keep in step with backend/routes/family.js.
export const BPM_DEPARTMENTS = ['Accounts', 'Agricultural Development', 'Collections', 'Documentation', 'Education', 'Governance', 'Kutch Work / Development', 'Medical', 'Technology', 'Festival / Sports / Events'];
// The community name is not a family surname (as in the original form)
export const NOT_A_SURNAME = /\b(bhanushali|bhanusali|bhansali)\b/i;
// All states and union territories, the nearest first. Keep in step with backend/routes/family.js.
export const STATES = ['Gujarat', 'Maharashtra', 'Rajasthan', 'Madhya Pradesh', 'Karnataka', 'Tamil Nadu', 'Goa', 'Delhi', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Kerala', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Sikkim', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry', 'Other'];
