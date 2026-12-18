const express = require('express');
const router = express.Router();
const { Application, Payment, Member, FamilyMember, Household, ApplicationDocument } = require('../models');
const { serverError } = require('../serverError');

const allowed = new Set(['Admin', 'Trustee', 'Committee']);
const money = (n) => Number.isFinite(Number(n)) ? Number(n) : 0;
function matchesDate(date, range, from, to) {
  if (!date || !range || range === 'all') return true;
  const d = new Date(date); const now = new Date(); now.setHours(23,59,59,999);
  if (range === 'today') { const start = new Date(); start.setHours(0,0,0,0); return d >= start && d <= now; }
  if (range === '7' || range === '30') { const start = new Date(); start.setDate(start.getDate() - Number(range)); start.setHours(0,0,0,0); return d >= start && d <= now; }
  return (!from || d >= new Date(from)) && (!to || d <= new Date(`${to}T23:59:59.999`));
}
router.get('/', async (req, res) => {
  if (!allowed.has(req.user?.role)) return res.status(403).json({ success:false, message:'You do not have access to this.' });
  try {
    const [apps, payments, people, households] = await Promise.all([
      Application.find({ Category: { $in: ['Scholarship', 'Education Loan'] } }).sort({ SubmittedDate: -1 }).lean(),
      Payment.find({}).lean(), FamilyMember.find({}).select('FamilyMemberID FamilyID Name NameParts').lean(), Household.find({}).select('FamilyID Surname FamilyName').lean(),
    ]);
    const memberIds = [...new Set(apps.map(a => a.MemberID).filter(Boolean))];
    const members = await Member.find({ MemberID: { $in: memberIds } }).select('MemberID Name Email Mobile').lean();
    const paymentByApp = new Map();
    for (const p of payments) paymentByApp.set(p.AppID, (paymentByApp.get(p.AppID)||0) + money(p.Amount));
    const memberById = new Map(members.map(m=>[m.MemberID,m]));
    const personById = new Map(people.map(m=>[m.FamilyMemberID,m]));
    const householdById = new Map(households.map(h=>[h.FamilyID,h]));
    const rows = apps.map(a => {
      const account=memberById.get(a.MemberID)||{}; const student=personById.get(a.StudentID)||{}; const home=householdById.get(a.FamilyID)||{};
      const paid=paymentByApp.get(a.AppID)||0; const name=student.Name||a.ApplicantName||'';
      const surname=student.NameParts?.Last||account.Name?.trim().split(/\s+/).slice(-1)[0]||'';
      const approved=['Approved','Paid'].includes(a.Status)?money(a.ApprovedAmount):0;
      return { AppID:a.AppID, AppUID:a.AppUID, FamilyID:a.FamilyID, ApplicantName:a.ApplicantName, StudentName:name, Surname:surname,
        FamilyName:home.FamilyName||home.Surname||surname, Category:a.Category, EducationLevel:a.Details?.answers?.eduLevel||a.Details?.eduLevel||'', Status:a.Status,
        SubStatus:a.SubStatus||'', AmountRequested:money(a.AmountRequested), ApprovedAmount:approved, AmountDisbursed:paid,
        PendingDisbursement:Math.max(0,approved-paid), SubmittedDate:a.SubmittedDate, PaymentStatus:approved<=0?'Not Applicable':paid>=approved?'Paid':paid>0?'Partially Paid':'Unpaid',
        Mobile:account.Mobile||'', Email:account.Email||'', Remarks:a.Remarks||'', CommitteeRemarks:a.CommitteeRemarks||'', TrusteeRemarks:a.TrusteeRemarks||'', History:a.History||[] };
    });
    const q=String(req.query.q||'').trim().toLocaleLowerCase();
    const filtered=rows.filter(r=>{
      if(q&&!`${r.AppUID} ${r.AppID} ${r.ApplicantName} ${r.StudentName} ${r.Surname} ${r.FamilyName} ${r.FamilyID} ${r.Mobile} ${r.Email}`.toLocaleLowerCase().includes(q))return false;
      if(req.query.category&&req.query.category!=='all'&&((req.query.category==='loan')!==(r.Category==='Education Loan')))return false;
      if(req.query.status&&req.query.status!=='all'){ const want=req.query.status; if(want==='pending'&&!['Submitted','Returned for corrections'].includes(r.Status))return false; if(want==='review'&&r.Status!=='In Review')return false; if(want==='rejected'&&r.Status!=='Rejected')return false; if(want==='approved'&&!['Approved','Paid'].includes(r.Status))return false; }
      if(req.query.payment&&req.query.payment!=='all'&&r.PaymentStatus.toLowerCase().replaceAll(' ','-')!==req.query.payment)return false;
      if(req.query.level&&req.query.level!=='all'&&r.EducationLevel!==req.query.level)return false;
      if(!matchesDate(r.SubmittedDate,req.query.date,req.query.from,req.query.to))return false;
      if(req.query.min&&r.AmountRequested<Number(req.query.min))return false; if(req.query.max&&r.AmountRequested>Number(req.query.max))return false;
      return true;
    });
    const families=new Map();
    for(const r of filtered){const familyKey=String(r.FamilyID||'').trim();if(!familyKey)continue;let f=families.get(familyKey);if(!f){f={FamilyID:familyKey,FamilyName:r.FamilyName,Students:new Set(),Applications:0,ScholarshipApplications:0,LoanApplications:0,ApprovedApplications:0,RejectedApplications:0,AmountRequested:0,ApprovedAmount:0,AmountDisbursed:0,PendingAmount:0};families.set(familyKey,f)} f.Students.add(r.StudentName); f.Applications++; if(r.Category==='Education Loan')f.LoanApplications++;else f.ScholarshipApplications++; if(r.Status==='Rejected')f.RejectedApplications++;if(['Approved','Paid'].includes(r.Status))f.ApprovedApplications++; for(const k of ['AmountRequested','ApprovedAmount','AmountDisbursed','PendingDisbursement'])f[k==='PendingDisbursement'?'PendingAmount':k]+=r[k]||0; }
    const sum={total:filtered.length,approved:0,rejected:0,pending:0,review:0,scholarship:0,loan:0,requested:0,sanctioned:0,disbursed:0,pendingDisbursement:0,scholarshipDisbursed:0,loanDisbursed:0};
    for(const r of filtered){if(['Approved','Paid'].includes(r.Status))sum.approved++;if(r.Status==='Rejected')sum.rejected++;if(['Submitted','Returned for corrections'].includes(r.Status))sum.pending++;if(r.Status==='In Review')sum.review++;if(r.Category==='Education Loan'){sum.loan++;sum.loanDisbursed+=r.AmountDisbursed}else{sum.scholarship++;sum.scholarshipDisbursed+=r.AmountDisbursed}sum.requested+=r.AmountRequested;sum.sanctioned+=r.ApprovedAmount;sum.disbursed+=r.AmountDisbursed;sum.pendingDisbursement+=r.PendingDisbursement;}
    const kinds={scholarship:{requested:0,approved:0,disbursed:0},loan:{requested:0,approved:0,disbursed:0}};
    const months=new Map();
    for(const r of filtered){const k=r.Category==='Education Loan'?'loan':'scholarship';kinds[k].requested+=r.AmountRequested;kinds[k].approved+=r.ApprovedAmount;kinds[k].disbursed+=r.AmountDisbursed;const d=new Date(r.SubmittedDate);if(Number.isFinite(d.getTime())){const key=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;let m=months.get(key);if(!m){m={month:key,applications:0,disbursed:0};months.set(key,m)}m.applications++;m.disbursed+=r.AmountDisbursed}}
    const page=Math.max(1,Number(req.query.page)||1), limit=Math.min(100,Math.max(10,Number(req.query.limit)||25));
    res.json({success:true, stats:{...sum,approvalRate:sum.total?sum.approved/sum.total:0}, comparison:kinds, monthly:[...months.values()].sort((a,b)=>a.month.localeCompare(b.month)), families:[...families.values()].map(f=>({...f,Students:f.Students.size})).sort((a,b)=>b.AmountDisbursed-a.AmountDisbursed), levels:[...new Set(rows.map(r=>r.EducationLevel).filter(Boolean))].sort(), total:filtered.length, page, limit, applications:filtered.slice((page-1)*limit,page*limit)});
  } catch(e){serverError(res,e)}
});
router.get('/:id', async (req,res)=>{
  if(!allowed.has(req.user?.role))return res.status(403).json({success:false,message:'You do not have access to this.'});
  try { const id=Number(req.params.id); const app=await Application.findOne({AppID:id,Category:{$in:['Scholarship','Education Loan']}}).lean(); if(!app)return res.status(404).json({success:false,message:'Application not found'}); const [payments,documents]=await Promise.all([Payment.find({AppID:id}).sort({PaidOn:1}).lean(),ApplicationDocument.find({AppID:id}).select('-StorageKey').lean()]); res.json({success:true,application:app,payments,documents}); }catch(e){serverError(res,e)}
});
module.exports=router;
