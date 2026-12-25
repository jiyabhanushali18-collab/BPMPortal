// models/index.js — Mongoose Schemas & Models
const mongoose = require('mongoose');

// Auto-increment sequence helper for numeric MemberID
const CounterSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  seq: { type: Number, default: 1000 }
});
const Counter = mongoose.model('Counter', CounterSchema);

// One counter for each surname in a family reference; the first number given is 1 (see familyRef.js)
const RefCounter = mongoose.model('RefCounter', new mongoose.Schema({
  _id: { type: String, required: true },
  seq: { type: Number, default: 0 },
}));

async function getNextSequence(name) {
  const ret = await Counter.findByIdAndUpdate(
    name,
    { $inc: { seq: 1 } },
    { returnDocument: 'after', upsert: true }
  );
  return ret.seq;
}

// ── Member Schema ──────────────────────────────────────────────
const MemberSchema = new mongoose.Schema({
  MemberID: { type: Number, unique: true },
  Name: { type: String, required: true, trim: true },
  Email: { type: String, default: '', trim: true, lowercase: true, index: true },
  EmailKey: { type: String, default: '', index: true }, // the mailbox, however typed (people.js emailKey)
  GoogleId: { type: String, default: '', index: true },
  Avatar: { type: String, default: '' },
  Mobile: { type: String, default: undefined, trim: true, sparse: true, unique: true },
  PasswordHash: { type: String, default: '' },
  // Family members are 'Member'. Staff roles are given only by an Administrator.
  Role: { type: String, default: 'Member', enum: ['Member', 'Registration helper', 'Verifier', 'Committee', 'Education Committee Member', 'Account Committee Member', 'Trustee', 'Education Trustee', 'Account Trustee', 'Admin'] },
  // When this account joined a family that had added it, by its email and own mobile number (spec §4.1)
  JoinedByEmailAt: { type: Date, default: null },
  // Staff only: the latest time they used the portal, for "Online now" in the Team list (spec R74; presence.js)
  LastActiveAt: { type: Date, default: null },
  InManyFamilies: { type: Boolean, default: false }, // no longer set (joining by email alone was withdrawn, 8 Dec 2026)
  FamilyID: { type: String, required: true },
  Gender: { type: String, default: '' },
  Occupation: { type: String, default: '' },
  AnnualIncome: { type: Number, default: 0 },
  PreferredLanguage: { type: String, default: 'en' },
  IsBPMMember: { type: Boolean, default: false },
  BPMDept: { type: String, default: '' },
  BPMPosition: { type: String, default: '' },
  BPMMemberSince: { type: String, default: '' },
  // What the person is called in the Mandal, for example "Vice President, Education Committee". Set by an Administrator.
  Designation: { type: String, default: '', trim: true, maxlength: 100 },
  ChatEmailedAt: { type: Date }, // when this person was last emailed about a Team chat mention (at most one every 15 minutes)
  // Staff only: Busy or Away, set by the person, and when it ends (spec R74; presence.js). Null when none; an ended one
  // is removed the next time it is read or set. Never a history.
  Status: { type: { _id: false, Kind: { type: String, enum: ['Busy', 'Away'] }, Until: Date }, default: null },
  // Test accounts made by `npm run seed:demo`. Only these can be used with the test sign-in (see routes/auth.js).
  IsDemo: { type: Boolean, default: false },
  DemoNote: { type: String, default: '' },
  // Goes up by one on "sign out everywhere"; a sign-in made before that no longer works (spec P17)
  TokenVersion: { type: Number, default: 0 },
  // A Registration helper: the family they have open now, entered for that family (spec §4.7). Checked on every request.
  ActingFamilyID: { type: String, default: null },
  CreatedAt: { type: Date, default: Date.now }
});

// The parts of an address (spec §4.2). Used for the household's home address and a person's own or temporary one.
function AddressShape() {
  return {
    House: { type: String, default: '' },
    Street: { type: String, default: '' },
    Area: { type: String, default: '' },
    Landmark: { type: String, default: '' },
    City: { type: String, default: '' },
    State: { type: String, default: '' },
    Pincode: { type: String, default: '' },
  };
}

// ── Family Member Schema ───────────────────────────────────────
const FamilyMemberSchema = new mongoose.Schema({
  FamilyMemberID: { type: Number, unique: true },
  FamilyID: { type: String, required: true, index: true },
  // The sign-in account that is this person, once they sign in themselves (spec §4.1); null until then
  AccountID: { type: Number, default: null, index: true },
  // When this person's email was verified with a one-time code (spec §4.1), and by whom in the family; null until then
  EmailVerifiedAt: { type: Date, default: null },
  EmailVerifiedBy: { type: Number, default: null },
  EmailVerifiedByName: { type: String, default: '' },
  // People in other families a Verifier checked and found not to be this person (duplicates.js, spec R17)
  NotSameAs: { type: [Number], default: [] },
  SameAs: { type: [Number], default: [] }, // people in other families a Verifier found to be this person (spec §4.1)
  HeldAsDuplicate: { type: Date, default: null }, // this entry is the one in the wrong family: nothing is approved or paid
  // What a Verifier decided about each pair, for "Already checked" and Undo (spec §4.1)
  SameChecks: {
    type: [{ _id: false, OtherID: Number, Same: Boolean, Kept: Boolean, ByMemberID: Number, ByName: String, At: Date }],
    default: [],
  },
  Name: { type: String, required: true, trim: true },
  AadhaarName: { type: String, default: '', trim: true }, // the name as printed on the Aadhaar card (never the number)
  NoAadhaar: { type: Boolean, default: false }, // under 18 only: said to have no card yet, so no name is expected
  // The three name boxes as typed, so a two-word middle name or surname comes back as it was typed. `Name` and
  // `AadhaarName` are these joined. Older records have none; the form splits their name instead.
  NameParts: { First: { type: String, default: '' }, Middle: { type: String, default: '' }, Last: { type: String, default: '' } },
  AadhaarParts: { First: { type: String, default: '' }, Middle: { type: String, default: '' }, Last: { type: String, default: '' } },
  Relation: { type: String, required: true },
  // Whom the relation is to (spec §4.2): null = the person marked Self; otherwise the FamilyMemberID of the family member
  // who added them with their own account ("Son of Suraj"). Set from the sign-in when they are added, never changed.
  RelationTo: { type: Number, default: null },
  DOB: { type: String, default: '' },
  Gender: { type: String, default: '' }, // always chosen on the form; never assumed
  BloodGroup: { type: String, default: '' },
  // Highest education level, from a fixed list (see routes/family.js). `Education` is what a student is studying now.
  EducationLevel: { type: String, default: '' },
  Education: { type: String, default: '' },
  SchoolCollege: { type: String, default: '' },
  IsMarried: { type: Boolean, default: false }, // kept in step with MaritalStatus for older screens
  MaritalStatus: { type: String, default: '' }, // adults only: Unmarried, Married, Divorced or Widowed
  Email: { type: String, default: '', trim: true, lowercase: true }, // adults only, optional
  EmailKey: { type: String, default: '', index: true }, // the mailbox, however typed (people.js emailKey)
  LifeStatus: { type: String, default: '' }, // Dependent, Earning, Studying or Retired
  LifeInsuranceAmount: { type: Number, default: 0 },
  ResultStatus: { type: String, default: '' }, // a student: result known, awaited, or first year
  UID: { type: String, default: '' },
  MedInsurance: { type: Boolean, default: false },
  // Type, details and amounts (and LifeInsuranceAmount above) are no longer asked (owner, 24 Dec 2026)
  MedInsuranceType: { type: String, default: '' },
  MedInsuranceDetails: { type: String, default: '' },
  MedInsuranceAmount: { type: Number, default: 0 },
  Occupation: { type: String, default: '' },
  OccupationOther: { type: String, default: '' }, // typed in when the occupation is "Other"
  // Adults only: their own answer, Yes (true) or No (false); null when not asked. Checked by the Verifier (spec R15).
  BpmMember: { type: Boolean, default: null },
  BpmLifetimeMember: { type: Boolean, default: null }, // adults only: BPM Lifetime membership, their own answer; null when not asked
  BhanuLifeMember: { type: Boolean, default: null }, // older records only: no longer asked (owner, 7 Dec 2026), cleared when saved
  BpmDepartment: { type: String, default: '' }, // only when BpmMember is Yes; never a role or permission
  // Only when BpmMember is Yes: on the committee? (null when not asked), and if so the position and term (committee.js)
  BpmCommittee: { type: Boolean, default: null },
  BpmPosition: { type: String, default: '' },
  BpmTerm: { type: String, default: '' },
  AnnualIncome: { type: Number, default: 0 },
  // A student only, all optional (spec §4.2)
  Board: { type: String, default: '' },
  CurrentClass: { type: String, default: '' }, // older records only; it is now part of EducationLevel and is cleared when saved
  Stream: { type: String, default: '' },
  LastResultPct: { type: Number, default: null },
  InHostel: { type: Boolean, default: false },
  // A child under 18: who agreed, as the child's parent or guardian, to the Mandal using these details (spec P21; DPDP s.9, Rule 10)
  // The person is already in another family and gave their code: waiting for the office to check the move (spec §4.8)
  MoveWaiting: { type: Boolean, default: false },
  GuardianConsent: {
    type: { ByMemberID: Number, ByName: String, At: Date, Version: String, Via: String },
    default: null,
  },
  // Anyone, all optional
  Hobby: { type: String, default: '' },
  Ambition: { type: String, default: '' },
  Suggestions: { type: String, default: '' }, // older records only; no longer asked, cleared when saved
  // Asked for everyone 18 and over; children use the household's number (spec §4.2)
  Mobile: { type: String, default: '', trim: true },
  MobileShared: { type: Boolean, default: false }, // the number is another family member's
  MobileOwned: { type: Boolean, default: false }, // the family is sent to the office, so the number is its own (numbers.js)
  // Lives at the household's address, unless the family says otherwise and gives their own
  SameAddress: { type: Boolean, default: true },
  Address: AddressShape(),
  // An optional temporary address, in addition to the home address (spec §4.2)
  HasTempAddress: { type: Boolean, default: false },
  TempAddress: AddressShape(),
  CreatedAt: { type: Date, default: Date.now }
});

// ── Application Schema ─────────────────────────────────────────
const ApplicationSchema = new mongoose.Schema({
  AppID: { type: Number, unique: true },
  AppUID: { type: String, required: true, unique: true },
  MemberID: { type: Number, required: true, index: true },
  FamilyID: { type: String, required: true },
  StudentID: { type: Number, index: true }, // FamilyMemberID of the student the application is for
  ApplicantName: { type: String, required: true },
  Category: { type: String, required: true }, // Education Loan, Scholarship, Medical, Welfare
  SubCategory: { type: String, default: '' },
  AcademicYear: { type: String, default: '2023-24' },
  CourseName: { type: String, default: '' },
  InstitutionName: { type: String, default: '' },
  MarksPercent: { type: Number, default: 0 },
  AmountRequested: { type: Number, required: true },
  ApprovedAmount: { type: Number, default: 0 },
  PaidAmount: { type: Number, default: 0 }, // total of the payments recorded so far
  ExtraGrantAmt: { type: Number, default: 0 },
  ExtraGrantReason: { type: String, default: '' },
  Status: { type: String, default: 'Submitted', enum: ['Submitted', 'In Review', 'Returned for corrections', 'Approved', 'Loan Approved', 'Bank Details Submitted', 'Bank Details Returned', 'Loan Sanctioned', 'Paid', 'Rejected', 'Withdrawn'] },
  SubStatus: { type: String, default: '' }, // e.g. 'Forwarded to Trustee', 'Missing Documents', 'Document Discrepancy', 'Clarification Requested', 'Returned to Committee', 'Amount Revision Pending', 'Rejected by Committee', 'Rejected by Trustee'
  CurrentStep: { type: Number, default: 1 },
  // New submissions use the explicit five-role sequential workflow. Missing / 1 remains the existing workflow.
  WorkflowVersion: { type: Number, default: 1 },
  AssignedRole: { type: String, default: '' },
  LoanApprovalEmailStatus: { type: String, default: '', enum: ['', 'sending', 'sent', 'not_configured', 'failed'] },
  LoanApprovalEmailAt: { type: Date, default: null },
  LoanApprovalEmailError: { type: String, default: '' },
  LoanSanctionEmailStatus: { type: String, default: '', enum: ['', 'sending', 'sent', 'not_configured', 'failed'] },
  LoanSanctionEmailAt: { type: Date, default: null },
  LoanSanctionEmailError: { type: String, default: '' },
  LoanDisbursementEmailStatus: { type: String, default: '', enum: ['', 'sending', 'sent', 'not_configured', 'failed'] },
  LoanDisbursementEmailAt: { type: Date, default: null },
  LoanDisbursementEmailError: { type: String, default: '' },
  ReturnToStep: { type: Number, default: null }, // step to resume on after family resubmits
  Remarks: { type: String, default: '' },
  CommitteeRemarks: { type: String, default: '' },
  TrusteeRemarks: { type: String, default: '' },
  RejectedByRole: { type: String, default: '' },
  MissingDocs: { type: [String], default: [] },
  Discrepancy: {
    type: { Type: String, Details: String, ReportedBy: String, ReportedAt: Date },
    default: null,
  },
  RevisedAmount: { type: Number, default: null },
  RevisionReason: { type: String, default: '' },
  RevisionConsentStatus: { type: String, default: '', enum: ['', 'Pending', 'Accepted', 'Declined'] },
  // Who agreed, when sending it, to the Mandal using these details as the privacy notice says, and which version (spec P22)
  Consent: { type: { ByMemberID: Number, ByName: String, At: Date, Version: String }, default: null },
  Details: { type: mongoose.Schema.Types.Mixed, default: {} }, // the answers, the eligibility result and the documents to hand in, as submitted
  // The application as it was last sent in, kept when the family starts correcting it after it was sent back, so staff
  // can see what changed (spec R8): the kind, course, school, marks, amount and Details. Cleared when it is sent back again.
  Previous: { type: mongoose.Schema.Types.Mixed, default: null },
  // Who did what to the application, and when: submitted, sent back, approved and so on
  History: { type: [mongoose.Schema.Types.Mixed], default: [] },
  SubmittedDate: { type: Date, default: Date.now },
  UpdatedAt: { type: Date, default: Date.now },
  // The one staff member working on it at its current stage (spec §7.1.2). Empty while it is on the shared list.
  HeldBy: { type: Number, default: null, index: true }, // MemberID
  HeldByName: { type: String, default: '' },
  HeldSince: { type: Date, default: null },
  HeldActiveAt: { type: Date, default: null }, // last time the holder worked on it; it goes back to the list after the quiet days
  ReleaseWarnedAt: { type: Date, default: null }, // when the holder was emailed that it goes back tomorrow
// Two people saving the same application at once: the second save is refused instead of overwriting the first
// (for example a payment recorded twice, or two staff deciding at the same moment)
}, { optimisticConcurrency: true });

// ── Workflow Step Schema ───────────────────────────────────────
const WorkflowStepSchema = new mongoose.Schema({
  AppID: { type: Number, required: true, index: true },
  StepNumber: { type: Number, required: true },
  StepName: { type: String, required: true },
  Status: { type: String, default: 'Pending' },
  ActionBy: { type: String, default: '' },
  ActionDate: { type: Date },
  Comments: { type: String, default: '' }
});

// ── Application Document Schema ────────────────────────────────
// One row per uploaded file. The file itself lives in storage (see storage.js).
const ApplicationDocumentSchema = new mongoose.Schema({
  DocID: { type: Number, unique: true },
  AppID: { type: Number, required: true, index: true },
  FamilyID: { type: String, required: true },
  DocType: { type: String, required: true }, // an item from the application's document checklist
  FileName: { type: String, required: true },
  StorageKey: { type: String, required: true },
  MimeType: { type: String, required: true },
  Size: { type: Number, required: true },
  UploadedBy: { type: Number, required: true }, // MemberID
  Status: { type: String, default: 'Uploaded', enum: ['Uploaded', 'Accepted', 'Needs another look'] },
  Note: { type: String, default: '' },
  // Who last checked it, and when, so the queue can show where someone left off
  CheckedBy: { type: Number },
  CheckedByName: { type: String, default: '' },
  CheckedAt: { type: Date },
  UploadedAt: { type: Date, default: Date.now }
});

// ── Payment Schema ─────────────────────────────────────────────
// One row for each payment the Trustee / Treasurer records. An application can be paid in more than one part (spec R52).
const PaymentSchema = new mongoose.Schema({
  PaymentID: { type: Number, unique: true },
  AppID: { type: Number, required: true, index: true },
  FamilyID: { type: String, required: true },
  Amount: { type: Number, required: true },
  PaidOn: { type: Date, required: true },
  Method: { type: String, required: true, enum: ['Bank transfer', 'Cheque'] },
  Reference: { type: String, required: true }, // transfer or cheque number
  PaidTo: { type: String, required: true }, // free text until the Mandal decides who may be paid (spec R51)
  RecordedBy: { type: Number, required: true }, // MemberID
  RecordedByName: { type: String, default: '' },
  RecordedAt: { type: Date, default: Date.now },
});

// ── Staff discussion (spec R57–R61) ────────────────────────────
// One message in the staff thread of an application. Never shown to a family. Only ever added, never edited or deleted;
// the only field that changes later is the answered marker.
const StaffNoteSchema = new mongoose.Schema({
  NoteID: { type: Number, unique: true },
  AppID: { type: Number, required: true, index: true },
  ByMemberID: { type: Number, required: true },
  ByName: { type: String, default: '' },
  ByRole: { type: String, required: true }, // the role when it was written
  Text: { type: String, required: true },
  AskRole: { type: String, default: '', enum: ['', 'Verifier', 'Committee', 'Education Committee Member', 'Account Committee Member', 'Trustee', 'Education Trustee', 'Account Trustee'] }, // the role asked to answer
  AnsweredAt: { type: Date },
  AnsweredByName: { type: String, default: '' },
  At: { type: Date, default: Date.now },
});
// When each staff member last opened an application's thread, so unread messages can be counted
const NoteReadSchema = new mongoose.Schema({
  MemberID: { type: Number, required: true },
  AppID: { type: Number, required: true },
  ReadAt: { type: Date, default: Date.now },
});
NoteReadSchema.index({ MemberID: 1, AppID: 1 }, { unique: true });

// ── Team chat (spec R62–R65) ───────────────────────────────────
// One message in the chat shared by all staff. Never shown to a family. Only ever added, never edited or deleted.
// The "read up to" time for each staff member is a NoteRead row with AppID 0.
const TeamMessageSchema = new mongoose.Schema({
  MessageID: { type: Number, unique: true },
  ByMemberID: { type: Number, required: true },
  ByName: { type: String, default: '' },
  ByRole: { type: String, required: true }, // the role when it was written
  Text: { type: String, required: true },
  Mentions: { type: [Number], default: [] }, // MemberIDs of staff mentioned with @, or whose message this replies to
  ReplyTo: { type: Number, default: null }, // MessageID of the message this one answers
  ReportedBy: { type: [Number], default: [] }, // staff who reported it for private details (spec R66)
  HiddenAt: { type: Date }, // set when an Administrator hid it; the text is then never sent to anyone
  HiddenByName: { type: String, default: '' },
  At: { type: Date, default: Date.now, index: true },
});

// ── Family requests about their data (spec P11) ────────────────
// Correct something, delete our data (which also withdraws consent), or a complaint. Never edited or removed by anyone;
// only the decision (status, reply, who and when) is added.
const PrivacyRequestSchema = new mongoose.Schema({
  RequestID: { type: Number, unique: true },
  FamilyID: { type: String, required: true, index: true },
  ByMemberID: { type: Number, required: true },
  ByName: { type: String, default: '' },
  Kind: { type: String, required: true, enum: ['correction', 'erasure', 'complaint'] },
  AppID: { type: Number, default: null }, // for a correction: which of the family's applications
  Text: { type: String, required: true },
  Status: { type: String, default: 'Open', enum: ['Open', 'Done', 'Not done'] },
  Reply: { type: String, default: '' },
  DecidedBy: { type: Number },
  DecidedByName: { type: String, default: '' },
  DecidedAt: { type: Date },
  At: { type: Date, default: Date.now },
});

// ── Settings and audit log ─────────────────────────────────────
// Settings the Administrator can change, for example the approval threshold
const SettingSchema = new mongoose.Schema({
  Key: { type: String, required: true, unique: true },
  Value: { type: mongoose.Schema.Types.Mixed, default: null },
});
// Who changed what: role changes and settings changes. Entries are only ever added.
const AuditLogSchema = new mongoose.Schema({
  At: { type: Date, default: Date.now },
  ByMemberID: { type: Number, required: true },
  ByName: { type: String, default: '' },
  Action: { type: String, required: true },
  Target: { type: String, default: '' },
  Detail: { type: mongoose.Schema.Types.Mixed, default: {} },
  // Set on a change a family made to its own household, so the family can see it under "Recent changes" (spec R16)
  FamilyID: { type: String, index: true },
});

// A household that has finished registering: everyone who lives in the home is listed (spec R55).
// A household with no row here has not registered yet. Until the office accepts it, the family can see nothing else.
// Only a Verifier decides (see routes/officer.js).
const HouseholdSchema = new mongoose.Schema({
  FamilyID: { type: String, required: true, unique: true },
  // Like BPM-NANDA-0001, given once when the family is accepted and never changed (see familyRef.js)
  FamilyRef: { type: String, unique: true, sparse: true },
  JoinedAt: { type: Date }, // the day the Mandal accepted the family; saved with the reference
  RegisteredAt: { type: Date, default: Date.now },
  RegisteredBy: { type: Number }, // MemberID of the person who ticked "everyone is listed"
  RegisteredByName: { type: String, default: '' },
  // Draft: only the home address is saved so far; the family has not registered yet
  Status: { type: String, default: 'Draft', enum: ['Draft', 'Pending', 'Accepted', 'Not accepted'] },
  // What the family's own edits changed, from what to what (spec §13.3; owner, 25 Dec 2026): for its Recent changes and
  // the Verifier's history. Kept with the family and deleted with its data; the activity log keeps only the names.
  EditHistory: {
    type: [{ _id: false, PersonID: Number, Person: String, Changes: [{ _id: false, What: String, Old: String, New: String }], ByMemberID: Number, ByName: String, At: Date }],
    default: [],
  },
  // Corrections a Verifier made on the call while the family waited (spec §4.5): old and new values, shown to the family
  Corrections: {
    type: [{ _id: false, PersonID: Number, Person: String, Changes: [{ _id: false, What: String, Old: String, New: String }], Reason: String, ByMemberID: Number, ByName: String, At: Date }],
    default: [],
  },
  // One home address for the whole household (spec §4.2)
  Address: AddressShape(),
  // From the original form: given with the home address by the person marked Self
  BusinessType: { type: String, default: '' },
  BusinessAddress: { type: String, default: '' },
  RationCard: { type: String, default: '' }, // the colour; no longer asked or shown (owner, 24 Dec 2026)
  MemberCount: { type: Number, default: 0 }, // how many people the family says it has
  // Who agreed to the privacy notice when the family was sent to the office, when, and which version (spec P22).
  // Via: 'Registration helper' when a helper sent it with the family's agreement (spec §4.7).
  Consent: { type: { ByMemberID: Number, ByName: String, At: Date, Version: String, Via: String }, default: null },
  // Everyone in it moved to other families (spec §4.8): kept for its records, used by nobody
  ClosedAt: { type: Date, default: null },
  ClosedReason: { type: String, default: '' },
  // A Registration helper who started this family for it (spec §4.7)
  EnteredBy: { type: { MemberID: Number, Name: String, At: Date }, default: null },
  // The yearly check-up (spec R14): who last confirmed the family's details are still correct, and when.
  // Until the first one, registering or being accepted counts (see detailsCheck.js).
  DetailsCheckedAt: { type: Date, default: null },
  DetailsCheckedBy: { type: Number, default: null },
  DetailsCheckedByName: { type: String, default: '' },
  // After acceptance: one set of changes to what the Verifier checked, waiting for a Verifier (spec R73; recheck.js).
  // Nothing in it is applied until a Verifier accepts it. { SetID, At, ByMemberID, ByName,
  //   Items: [{ Kind: 'edit' | 'add' | 'remove' | 'home', PersonID, Person, Set, Changes: [{ What, Old, New }] }] }
  Proposal: { type: mongoose.Schema.Types.Mixed, default: null },
  RecheckReason: { type: String, default: '' }, // why a Verifier sent the last changes back, shown to the family
  RecheckSentBackAt: { type: Date, default: null },
  RecheckedAt: { type: Date, default: null }, // the last time a Verifier accepted changes
  RecheckedBy: { type: Number, default: null },
  RecheckedByName: { type: String, default: '' },
  Reason: { type: String, default: '' }, // shown to the family when not accepted
  DecidedBy: { type: Number },
  DecidedByName: { type: String, default: '' },
  DecidedAt: { type: Date },
});

// ── Application draft: the apply form as the family fills it in, before it is sent (spec §5.1) ──
// One per family, read and changed only by that family. It holds the answers and the step, never files, and goes
// when the application is sent or the family starts over.
const ApplicationDraftSchema = new mongoose.Schema({
  FamilyID: { type: String, required: true, unique: true },
  Step: { type: Number, default: 1 },
  Answers: { type: mongoose.Schema.Types.Mixed, default: {} },
  SavedBy: { type: Number }, // MemberID of the person who saved it last
  SavedByName: { type: String, default: '' },
  UpdatedAt: { type: Date, default: Date.now },
}, { minimize: false });
// The database deletes a form nobody has changed for 6 months (spec §5.3, P6). Changing this period on a live database
// also needs the index changed there (collMod), since an existing index keeps its old period.
const DRAFT_KEEP_DAYS = 183;
ApplicationDraftSchema.index({ UpdatedAt: 1 }, { expireAfterSeconds: DRAFT_KEEP_DAYS * 24 * 60 * 60 });

// ── The half-filled "add family member" form, kept so nobody loses what they typed (like ApplicationDraft) ──
// One for each person being added (PersonID 0) or edited (their FamilyMemberID) in a household. Never holds the parent's consent tick.
const MemberDraftSchema = new mongoose.Schema({
  FamilyID: { type: String, required: true },
  PersonID: { type: Number, default: 0 },
  Data: { type: mongoose.Schema.Types.Mixed, default: {} }, // { form, address, family, own, where }, each a flat list of plain values
  SavedBy: { type: Number },
  SavedByName: { type: String, default: '' },
  UpdatedAt: { type: Date, default: Date.now },
}, { minimize: false });
MemberDraftSchema.index({ FamilyID: 1, PersonID: 1 }, { unique: true });
MemberDraftSchema.index({ UpdatedAt: 1 }, { expireAfterSeconds: DRAFT_KEEP_DAYS * 24 * 60 * 60 }); // same 6 months as the apply form

// ── Notice: an update for the person who sent an application, shown in the portal (spec R29, R44, §12.1) ──
// It says what happened and to which application, never the amount, the income or the reason: those stay on the
// application's page. Email can be added later from the same notices.
// Who it is for (MemberID), and the family it is about (FamilyID), so deleting a family's data removes its notices too.
// For a family: what happened to its applications (R29), to its registration, and to its data requests.
// For staff (spec §12.2): new work for their role. A notice says what happened and to which application or family only.
const NoticeSchema = new mongoose.Schema({
  MemberID: { type: Number, required: true, index: true }, // who it is for: the applicant, not the family head (R29)
  FamilyID: { type: String, required: true, index: true },
  AppID: { type: Number, default: null },
  AppUID: { type: String, default: '' },
  StudentName: { type: String, default: '' },
  Kind: {
    type: String, required: true,
    enum: ['returned', 'approved', 'not approved', 'paid', 'family accepted', 'family not accepted', 'request answered',
      'new application', 'application forwarded', 'bank details submitted', 'bank details returned', 'loan sanctioned', 'loan transfer recorded', 'loan fully disbursed', 'sent in again', 'new family', 'new request',
      // an accepted family changed something the Verifier checked, and the Verifier's answer (spec R73)
      'family changed', 'changes accepted', 'changes sent back',
      // someone the family had added signed in themselves and joined it (spec §4.1)
      'family member joined',
      // a person moved to another family: to the family they left (never where), and the new family's answer (spec §4.8)
      'family member left', 'move accepted', 'move not accepted', 'move waiting',
      // for Administrators: one internet connection reached its daily limit of contact checks (spec §4.1)
      'many checks',
      // the Verifier corrected a person's details on the call (spec §4.5)
      'details corrected',
      // the Trustee proposed a different amount, the family answered it, or the Trustee sent it back to the Committee
      'amount_revision', 'revision consent', 'returned_to_committee'],
  },
  Detail: { type: String, default: '' }, // for a data request, its kind (correction, erasure, complaint)
  At: { type: Date, default: Date.now },
  ReadAt: { type: Date, default: null },
});

// Indexes for the searches made on almost every page, so the database goes straight to the rows instead of reading
// every one (19 Dec 2026): a family's applications, the staff queues and counts, families by status, the activity log
// newest first, and a person's notices newest first. They change no result, only how fast it comes.
ApplicationSchema.index({ FamilyID: 1, AppID: -1 });
ApplicationSchema.index({ Status: 1, CurrentStep: 1, SubmittedDate: 1 });
HouseholdSchema.index({ Status: 1 });
AuditLogSchema.index({ At: -1 });
NoticeSchema.index({ MemberID: 1, At: -1 });

const Member = mongoose.model('Member', MemberSchema);
const Household = mongoose.model('Household', HouseholdSchema);
// Only one person in a family is Self, and every person's UID is different, checked by the database itself too
FamilyMemberSchema.index({ FamilyID: 1 }, { unique: true, partialFilterExpression: { Relation: 'Self' }, name: 'one_self_per_family' });
FamilyMemberSchema.index({ UID: 1 }, { unique: true, partialFilterExpression: { UID: { $gt: '' } }, name: 'unique_uid' });
// An adult's own mobile number belongs to one family once it is sent to the office (spec §4.1, numbers.js); the same
// number again in that family is shared
FamilyMemberSchema.index({ Mobile: 1 }, { unique: true, partialFilterExpression: { MobileOwned: true, MobileShared: false, Mobile: { $gt: '' } }, name: 'one_sent_family_per_number' });
// For the Verifier's checks (19 Dec 2026): which families list a number (the one above covers only some numbers), and
// who was born around a date (the same person in two families, duplicates.js). They change no result, only the speed.
FamilyMemberSchema.index({ Mobile: 1, FamilyID: 1 });
FamilyMemberSchema.index({ DOB: 1 });
const FamilyMember = mongoose.model('FamilyMember', FamilyMemberSchema);
const Application = mongoose.model('Application', ApplicationSchema);
const Payment = mongoose.model('Payment', PaymentSchema);

// Bank account details for paying the loan (spec P2). Never copied into the history.
const LoanDisbursementSchema = new mongoose.Schema({
  AppID: { type: Number, required: true, unique: true, index: true },
  FamilyID: { type: String, required: true, index: true },
  ApprovedAmount: { type: Number, required: true },
  BankDetails: { type: { BankName: String, AccountHolderName: String, AccountNumber: String, IFSC: String }, default: null },
  EncryptedBankDetails: { type: String, default: '' }, // before 25 Dec 2026 only: can no longer be read
  AccountLast4: { type: String, default: '' },
  PDCRequired: { type: Number, required: true },
  RepaymentTermMonths: { type: Number, default: 36 },
  RepaymentStartDate: { type: Date, default: null },
  SubmittedAt: { type: Date, default: null },
  SubmittedBy: { type: Number, default: null },
  TrusteeDecision: { type: String, default: '' },
  TrusteeComment: { type: String, default: '' },
  VerifiedBy: { type: Number, default: null },
  VerifiedByName: { type: String, default: '' },
  VerifiedAt: { type: Date, default: null },
  SanctionedAt: { type: Date, default: null },
  TransferStatus: { type: String, default: '', enum: ['', 'Sanctioned - awaiting fund transfer', 'Partially Disbursed', 'Disbursed'] },
  TransferredAmount: { type: Number, default: 0, min: 0 },
  RepaymentDeadline: { type: Date, default: null },
  RepaymentStatus: { type: String, default: 'Not confirmed complete', enum: ['Not confirmed complete', 'Completed'] },
  ReminderHistory: { type: [{ _id: false, Kind: String, At: Date, EmailStatus: String }], default: [] },
  History: { type: [mongoose.Schema.Types.Mixed], default: [] },
  UpdatedAt: { type: Date, default: Date.now },
}, { optimisticConcurrency: true });
const LoanDisbursement = mongoose.model('LoanDisbursement', LoanDisbursementSchema);

const LoanFundTransferSchema = new mongoose.Schema({
  AppID: { type: Number, required: true, index: true },
  FamilyID: { type: String, required: true, index: true },
  Amount: { type: Number, required: true, min: 0.01 },
  TransferDate: { type: Date, required: true },
  TransactionReference: { type: String, required: true },
  ReferenceKey: { type: String, required: true, unique: true, index: true },
  Method: { type: String, required: true, enum: ['NEFT', 'RTGS', 'IMPS', 'Other'] },
  Remarks: { type: String, default: '' },
  ReceiptFileName: { type: String, default: '' },
  ReceiptStorageKey: { type: String, default: '' },
  ReceiptMimeType: { type: String, default: '' },
  ReceiptSize: { type: Number, default: 0 },
  EnteredBy: { type: Number, required: true },
  EnteredByName: { type: String, required: true },
  RecordedAt: { type: Date, default: Date.now, required: true },
}, { optimisticConcurrency: true });
LoanFundTransferSchema.index({ AppID: 1, FamilyID: 1, TransferDate: 1 });
const LoanFundTransfer = mongoose.model('LoanFundTransfer', LoanFundTransferSchema);
const WorkflowStep = mongoose.model('WorkflowStep', WorkflowStepSchema);
const ApplicationDocument = mongoose.model('ApplicationDocument', ApplicationDocumentSchema);
const Setting = mongoose.model('Setting', SettingSchema);
const AuditLog = mongoose.model('AuditLog', AuditLogSchema);
const PrivacyRequest = mongoose.model('PrivacyRequest', PrivacyRequestSchema);
const StaffNote = mongoose.model('StaffNote', StaffNoteSchema);
const NoteRead = mongoose.model('NoteRead', NoteReadSchema);
const TeamMessage = mongoose.model('TeamMessage', TeamMessageSchema);
const ApplicationDraft = mongoose.model('ApplicationDraft', ApplicationDraftSchema);
const MemberDraft = mongoose.model('MemberDraft', MemberDraftSchema);
const Notice = mongoose.model('Notice', NoticeSchema);

// A one-time code sent to an email in a family (spec §4.1): one waiting code per family and email. Only its scrambled
// form is kept; it is deleted once used, and the whole record a day after the last code was sent.
const EmailCode = mongoose.model('EmailCode', new mongoose.Schema({
  FamilyID: { type: String, required: true, index: true },
  Email: { type: String, required: true }, // the mailbox (people.js emailKey), not the email as typed
  CodeHash: { type: String, default: '' },
  ExpiresAt: { type: Date, default: null },
  Tries: { type: Number, default: 0 },
  SentAt: { type: Date, default: null },
  SentToday: { type: Number, default: 0 }, // codes sent to this email since `Day` began
  Day: { type: String, default: '' }, // the day those were counted, as YYYY-MM-DD in India
  DeleteAt: { type: Date, default: null, index: { expires: 0 } },
  // Verified before the person was saved (their own family had to be closed first): counts for a day
  VerifiedAt: { type: Date, default: null },
  VerifiedBy: { type: Number, default: null },
  VerifiedByName: { type: String, default: '' },
}).index({ FamilyID: 1, Email: 1 }, { unique: true }));

// A mobile number or email refused because another family has it (spec §4.1). Kept only to count the limit of 5
// different ones a day by account and by family: nobody sees it, and the database removes it after a day
const NumberRefusal = mongoose.model('NumberRefusal', new mongoose.Schema({
  FamilyID: { type: String, required: true, index: true },
  ByMemberID: { type: Number, required: true, index: true },
  Mobile: { type: String, default: '' },
  Email: { type: String, default: '' }, // the mailbox (people.js emailKey)
  From: { type: String, default: '', index: true }, // the internet connection, scrambled (20 a day from one)
  At: { type: Date, default: Date.now },
  DeleteAt: { type: Date, default: () => new Date(Date.now() + 24 * 3600000), index: { expires: 0 } },
}));

// The privacy notice in force. Change it together with NOTICE_VERSION in frontend/src/pages/PrivacyNoticePage.jsx.
const NOTICE_VERSION = '2026-12-17';

// The family an email belongs to: the one it was verified in (spec §4.1; owner, 15 Dec 2026). One per mailbox, kept by
// the database, so two families verifying the same email at the same moment cannot both have it (emailcodes.js)
const EmailOwner = mongoose.model('EmailOwner', new mongoose.Schema({
  EmailKey: { type: String, required: true, unique: true },
  FamilyID: { type: String, required: true, index: true },
  At: { type: Date, default: Date.now },
}));

// A person already in one family, whose email another family verified with their code: a request to move them, which
// a Verifier accepts or declines (spec §4.8). The family that typed the email is told nothing about the other family.
const MoveRequest = mongoose.model('MoveRequest', new mongoose.Schema({
  MoveID: { type: Number, required: true, unique: true },
  Status: { type: String, default: 'Waiting', enum: ['Waiting', 'Accepted', 'Declined'], index: true },
  EmailKey: { type: String, required: true },
  ToFamilyID: { type: String, required: true, index: true },
  ToPersonID: { type: Number, required: true },
  ToPersonName: { type: String, default: '' },
  FromFamilyID: { type: String, required: true, index: true },
  FromPersonID: { type: Number, required: true },
  FromPersonName: { type: String, default: '' },
  ByMemberID: { type: Number }, // who typed the code in the new family
  ByName: { type: String, default: '' },
  At: { type: Date, default: Date.now },
  DecidedBy: { type: Number, default: null },
  DecidedByName: { type: String, default: '' },
  DecidedAt: { type: Date, default: null },
  Reason: { type: String, default: '' },
}));

// A sign-in ended with "Sign out" on one device (routes/auth.js). Every pass of that sign-in, refreshed or not, carries
// the same random `Sid`, so all of them stop working at once, on the server too. Only the random number and when its
// passes run out are kept; the database removes the record then, as nothing could use it after that.
const RevokedSession = mongoose.model('RevokedSession', new mongoose.Schema({
  Sid: { type: String, required: true, unique: true },
  ExpiresAt: { type: Date, required: true, index: { expires: 0 } },
}));

module.exports = {
  NOTICE_VERSION,
  MoveRequest,
  RevokedSession,
  NumberRefusal,
  EmailOwner,
  EmailCode,
  RefCounter,
  MemberDraft,
  ApplicationDraft,
  Notice,
  TeamMessage,
  StaffNote,
  NoteRead,
  Member,
  Household,
  Payment,
  LoanDisbursement,
  LoanFundTransfer,
  FamilyMember,
  Application,
  WorkflowStep,
  ApplicationDocument,
  Setting,
  AuditLog,
  PrivacyRequest,
  getNextSequence
};
