// models/index.js — Mongoose Schemas & Models
const mongoose = require('mongoose');

// Auto-increment sequence helper for numeric MemberID
const CounterSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  seq: { type: Number, default: 1000 }
});
const Counter = mongoose.model('Counter', CounterSchema);

async function getNextSequence(name) {
  const ret = await Counter.findByIdAndUpdate(
    name,
    { $inc: { seq: 1 } },
    { new: true, upsert: true }
  );
  return ret.seq;
}

// ── Member Schema ──────────────────────────────────────────────
const MemberSchema = new mongoose.Schema({
  MemberID: { type: Number, unique: true },
  Name: { type: String, required: true, trim: true },
  Email: { type: String, default: '', trim: true, lowercase: true, index: true },
  GoogleId: { type: String, default: '', index: true },
  Avatar: { type: String, default: '' },
  Mobile: { type: String, default: undefined, trim: true, sparse: true, unique: true },
  PasswordHash: { type: String, default: '' },
  Role: { type: String, default: 'Member', enum: ['Member', 'Approver', 'Admin'] },
  FamilyID: { type: String, required: true },
  Gender: { type: String, default: '' },
  Occupation: { type: String, default: '' },
  AnnualIncome: { type: Number, default: 0 },
  PreferredLanguage: { type: String, default: 'en' },
  IsBPMMember: { type: Boolean, default: false },
  BPMDept: { type: String, default: '' },
  BPMPosition: { type: String, default: '' },
  BPMMemberSince: { type: String, default: '' },
  CreatedAt: { type: Date, default: Date.now }
});

// ── Family Member Schema ───────────────────────────────────────
const FamilyMemberSchema = new mongoose.Schema({
  FamilyMemberID: { type: Number, unique: true },
  FamilyID: { type: String, required: true, index: true },
  Name: { type: String, required: true, trim: true },
  Relation: { type: String, required: true },
  DOB: { type: String, default: '' },
  Gender: { type: String, default: 'Male' },
  BloodGroup: { type: String, default: '' },
  Education: { type: String, default: '' },
  SchoolCollege: { type: String, default: '' },
  IsMarried: { type: Boolean, default: false },
  UID: { type: String, default: '' },
  MedInsurance: { type: Boolean, default: false },
  MedInsuranceDetails: { type: String, default: '' },
  Occupation: { type: String, default: '' },
  AnnualIncome: { type: Number, default: 0 },
  CreatedAt: { type: Date, default: Date.now }
});

// ── Application Schema ─────────────────────────────────────────
const ApplicationSchema = new mongoose.Schema({
  AppID: { type: Number, unique: true },
  AppUID: { type: String, required: true, unique: true },
  MemberID: { type: Number, required: true, index: true },
  FamilyID: { type: String, required: true },
  ApplicantName: { type: String, required: true },
  Category: { type: String, required: true }, // Education Loan, Scholarship, Medical, Welfare
  SubCategory: { type: String, default: '' },
  AcademicYear: { type: String, default: '2023-24' },
  CourseName: { type: String, default: '' },
  InstitutionName: { type: String, default: '' },
  MarksPercent: { type: Number, default: 0 },
  AmountRequested: { type: Number, required: true },
  ApprovedAmount: { type: Number, default: 0 },
  ExtraGrantAmt: { type: Number, default: 0 },
  ExtraGrantReason: { type: String, default: '' },
  Status: { type: String, default: 'Submitted', enum: ['Submitted', 'In Review', 'Approved', 'Rejected'] },
  CurrentStep: { type: Number, default: 1 },
  Remarks: { type: String, default: '' },
  SubmittedDate: { type: Date, default: Date.now },
  UpdatedAt: { type: Date, default: Date.now }
});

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

const Member = mongoose.model('Member', MemberSchema);
const FamilyMember = mongoose.model('FamilyMember', FamilyMemberSchema);
const Application = mongoose.model('Application', ApplicationSchema);
const WorkflowStep = mongoose.model('WorkflowStep', WorkflowStepSchema);

module.exports = {
  Member,
  FamilyMember,
  Application,
  WorkflowStep,
  getNextSequence
};
