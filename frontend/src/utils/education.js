// src/utils/education.js — The lists the member form chooses from (spec section 4.2).
// Keep these in step with the lists in backend/routes/family.js, which checks them again on the server.

export const EDUCATION_LEVELS = [
  'No schooling', 'Std 1 to 4', 'Std 5 to 7', 'Std 8', 'Std 9 to 10', 'Std 11 to 12',
  'Diploma or ITI', 'Graduation', 'Post-graduation', 'Professional degree', 'Doctorate',
];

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
export const CLASSES = [
  ...Array.from({ length: 12 }, (_, i) => `Std ${i + 1}`),
  'First year', 'Second year', 'Third year', 'Fourth year', 'Fifth year', 'PG first year', 'PG second year',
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
// The schools and colleges of the original form. Offered as suggestions; any other name can be typed.
export const SCHOOLS = [
  "St. Mary's School, Mumbai",
  "Cathedral & John Connon School, Mumbai",
  "Campion School, Mumbai",
  "St. Xavier's High School, Mumbai",
  "St. Anne's High School, Mumbai",
  "Don Bosco High School, Mumbai",
  "Holy Family High School, Mumbai",
  "St. Joseph's High School, Mumbai",
  "Loreto Convent High School, Mumbai",
  "Aryan Education Society School, Mumbai",
  "New Era High School, Mumbai",
  "Ryan International School, Mumbai",
  "Vibgyor High School, Mumbai",
  "Jankidevi Public School, Mumbai",
  "Bombay Scottish School, Mumbai",
  "Greenlawns High School, Mumbai",
  "Jasudben ML School, Mumbai",
  "Hill Grange High School, Mumbai",
  "Maneckji Cooper Education Trust School, Mumbai",
  "Nahar International School, Mumbai",
  "D.G. Ruparel College, Mumbai",
  "Balmohan Vidyamandir, Mumbai",
  "Dadar Parsee Youth Assembly School, Mumbai",
  "Saraswati Vidya Mandir, Mumbai",
  "Bal Shiksha Mandir, Mumbai",
  "Vile Parle Kelavni Mandal, Mumbai",
  "Podar International School (SSC), Mumbai",
  "Swami Vivekanand International School, Mumbai",
  "Guru Nanak High School, Mumbai",
  "Smt. Sulochanadevi Singhania School, Thane",
  "Shishuvan School, Mumbai",
  "Balbharati School, Mumbai",
  "Manav Mandir High School, Mumbai",
  "Uttan High School, Mumbai",
  "SIES High School, Mumbai",
  "Ghatkopar English High School, Mumbai",
  "Rajasthani Sammelan's School, Mumbai",
  "Modern English School, Mumbai",
  "New English High School, Mumbai",
  "St. Xavier's College, Mumbai",
  "Jai Hind College, Mumbai",
  "KC College, Mumbai",
  "HR College of Commerce, Mumbai",
  "Mithibai College, Mumbai",
  "Bhavan's College, Mumbai",
  "Wilson College, Mumbai",
  "Sophia College for Women, Mumbai",
  "VJTI, Mumbai",
  "ICT Mumbai (UDCT)",
  "Narsee Monjee College, Mumbai",
  "K.J. Somaiya College, Mumbai",
  "Sathaye College, Mumbai",
  "Poddar College, Mumbai",
  "NM College, Mumbai",
  "Lala Lajpatrai College, Mumbai",
  "Ramnarain Ruia College, Mumbai",
  "Elphinstone College, Mumbai",
  "Shree Swaminarayan Gurukul, Ahmedabad",
  "Udgam School for Children, Ahmedabad",
  "Anand Niketan School, Ahmedabad",
  "DPS Bopal, Ahmedabad",
  "Delhi Public School, Ahmedabad",
  "Zydus School for Excellence, Ahmedabad",
  "The Riverside School, Ahmedabad",
  "New Tulip International School, Ahmedabad",
  "Nalanda International School, Ahmedabad",
  "St. Kabir School, Ahmedabad",
  "Surat International School, Surat",
  "New Horizon School, Surat",
  "Billabong High International School, Vadodara",
  "DPS Vadodara",
  "Bright Day School, Surat",
  "Sheth C.N. Vidyalaya, Ahmedabad",
  "Podar International School, Surat",
  "Kamani Science School, Ahmedabad",
  "Saraswati Vidhyalay, Ahmedabad",
  "P.P. Savani Vidyabhavan, Surat",
  "Shree S.V. High School, Surat",
  "Manekchowk High School, Ahmedabad",
  "Lalbhai Dalpatbhai School, Ahmedabad",
  "Sardar Patel High School, Ahmedabad",
  "Gujarat High School, Ahmedabad",
  "Hansol Kelvani Mandal School, Ahmedabad",
  "Khergam Primary School, Navsari",
  "G.D. Sompura High School, Mehsana",
  "Anand Vidhyalay, Anand",
  "Gopinath Vidya Mandir, Rajkot",
  "Shri Jageshar Vidyamandir, Rajkot",
  "Pratap Vidyalaya, Bhavnagar",
  "Swami Sahjanand Kelavani Mandal, Godhra",
  "Gujarat University, Ahmedabad",
  "HL College of Commerce, Ahmedabad",
  "GLS University, Ahmedabad",
  "CEPT University, Ahmedabad",
  "Nirma University, Ahmedabad",
  "Dhirubhai Ambani Institute, Gandhinagar",
  "SVNIT, Surat",
  "MS University, Vadodara",
  "SP University, Vallabh Vidyanagar",
  "BVM Engineering College, Vallabh Vidyanagar",
  "South Gujarat University, Surat",
];
export const STATES = ['Gujarat', 'Maharashtra', 'Karnataka', 'Tamil Nadu', 'Rajasthan', 'Madhya Pradesh', 'Delhi', 'Goa', 'Other'];
