# Data Model (simple version)

**Keep the current structure.** Do not redesign it. Add a field only when a step needs it. The schemas are in `backend/models/index.js`; the rules for each field are in `MASTER_SPEC.md` (§4.2 for people, §5.3 for applications, §13 for privacy).

## What exists today
- **Member:** a person who signs in (Google), with a role and a family ID. `TokenVersion` goes up by one on "sign out everywhere", which ends every older sign-in (spec P17).
- **Household:** one per family: its status with the Mandal (Draft, Pending, Accepted, Not accepted) and who decided, the home address, and the family details from the original form: `BusinessType`, `BusinessAddress`, `RationCard` (colour) and `MemberCount`. `Consent` ({ ByMemberID, ByName, At, Version }) records the agreement to the privacy notice when the family was sent to the office (spec P22).
- **FamilyMember:** a person in a household, stored by family ID (no login needed). See "A person's details" below.
- **Application:** a request for one student (`StudentID`), with a status and step, who holds it (`HeldBy` and the times), its history (an approval made over the year's budget has `OverBudget: true`), `Previous` (the application as last sent in, kept while the family corrects it so staff see what changed; spec R8), and `Details`: the answers as sent (`answers`), the policy result (`result`) and the documents to hand in (`handIn`). `Consent` records the agreement to the privacy notice for this application, in the same shape as the household's.
- **ApplicationDraft:** the apply form while a family fills it in, one per family (`FamilyID`): `Step`, `Answers` (a flat list of plain values), who saved it last (`SavedBy`, `SavedByName`) and `UpdatedAt`. Never files. Removed when the application is sent, when the family starts over, with the family's data, and by the database 6 months after `UpdatedAt` (a TTL index; spec §5.3, P6).
- **Notice:** an update in the bell for one person (`MemberID`) about one family (`FamilyID`): `Kind` is returned, approved, not approved or paid (for the applicant); family accepted, family not accepted or request answered (for the family's sign-in accounts); new application, sent in again, new family or new request (for staff). `AppID`, `AppUID` and `StudentName` when it is about an application; `Detail` holds a data request's kind. `At`, `ReadAt`. Never the amount, income, reason or a request's text (spec §12.1). Deleted with the family's data, staff notices about that family included.
- **WorkflowStep:** one row per stage of an application.
- **ApplicationDocument:** one row per uploaded file; the file itself is in storage (`backend/storage.js`).
- **Payment:** one row per payment the Trustee / Treasurer records.
- **StaffNote, NoteRead, TeamMessage:** StaffNote holds the old staff discussion messages (no longer shown; removed by the owner, 24 Nov 2026, and still erased with a family's data). NoteRead records when each staff member last opened the Team chat (AppID 0). TeamMessage is the Team chat. A Team chat message can answer another (`ReplyTo`, a MessageID).
- **PrivacyRequest:** a family's request about its data (spec P11): `Kind` (correction, erasure, complaint), the text, an optional `AppID`, and the decision (`Status` Open, Done or Not done, `Reply`, who and when). Never edited or removed.
- **Setting:** values the Administrator changes: `stageDays` (days each stage may take before it is overdue, { "1": 7, ... }, no defaults), the yearly `budget` ({ "2026-27": { scholarship, loan } }, no default), approval limit, hold settings, `privacyContact` ({ name, contact }) and `documentRoles` (which staff roles may open documents).
- **AuditLog:** who did what, and when. Only ever added to; kept for at least one year. Holds staff opening applications, documents and the new-families list, role and setting changes, decisions on privacy requests and erasures. Never the personal data itself. A change a family makes to its own household also has `FamilyID`, so the family sees it under "Recent changes" (spec R16).
- **Counter:** running numbers for IDs.

## A person's details (FamilyMember)
- **Always:** name, relation, date of birth, gender, blood group (optional, never guessed), current level of education (`EducationLevel`, one list from "1st Std" to "Doctorate"), faculty or field of study (`Stream`, optional, from the 11th Std up; the typed name when "Others"), occupation, `LifeStatus` (optional), `LifeInsuranceAmount`, medical insurance (`MedInsurance`, `MedInsuranceType`, `MedInsuranceDetails`, `MedInsuranceAmount`), interests (`Hobby`, `Ambition`; `Suggestions` is no longer asked and is cleared when saved).
- **Adults only:** `Mobile` (or another family member's, `MobileShared`), `Email` (required), `MaritalStatus` (`IsMarried` is kept in step for older screens).
- **Students only:** `SchoolCollege`, `Education` (studying now), and optional `Board`, `ResultStatus`, `LastResultPct` (empty stays empty), `InHostel`.
- **Adults only (18+):** `BpmDepartment` (from the Mandal's departments, only when `BpmMember` is Yes), `BpmCommittee` (holds a committee position: Yes, No, or `null` when not asked) with `BpmPosition` and `BpmTerm` ("2025-2028" or "Earlier") when Yes; positions, limits and terms are in `backend/committee.js`, and the current term's start year is the `committeeTermStart` setting, and `BpmMember`, `true` (Yes), `false` (No) or `null` (not asked): the person's own answer, checked by the Verifier. `BhanuLifeMember` is no longer asked and is cleared when saved.
- **Earners only:** `AnnualIncome`.
- **Name parts:** `NameParts` and `AadhaarParts` (`First`, `Middle`, `Last`), the three boxes as typed, so a two-word middle name or surname comes back as typed. `Name` and `AadhaarName` are the same parts joined, used everywhere a name is shown. Older records have no parts; the form splits their name as before.
- **BPM Lifetime membership:** `BpmLifetimeMember`, adults only: Yes (true), No (false), or `null` when not asked.
- **Rules the database keeps:** at most one person per family has the relation Self (`one_self_per_family`), no two people share a `UID` (`unique_uid`), and an own mobile number (`MobileShared` false) is on one person only (`one_family_per_number`; the same number again in that family is saved as shared). The form checks these too; the database catches two saves made at the same moment. `Gender` has no default: it is always chosen on the form.
- **Relation:** `Relation` from the list, and `RelationTo`, the `FamilyMemberID` it is relative to: `null` means the person marked Self (everyone added by Self, and every older record); otherwise the family member who added them with their own linked account (spec §4.2). Set from the sign-in when the person is added, never from the browser, never changed afterwards.
- **Linked account:** `AccountID`, the sign-in account (`Member.MemberID`) that is this person (spec §4.1): set for the person who adds themselves as Self with the email they sign in with, and when someone joins with an email the family verified; `null` until then. Only that account can change the person's email. A person is in one family only.
- **Not the same person:** `NotSameAs`, the `FamilyMemberID`s of people in other families a Verifier checked and found not to be this person (spec R17). Kept on both people. Possible duplicates are worked out when needed (same date of birth and the same full name, Aadhaar name, or first name and surname), never stored.
- **The mailbox:** `EmailKey` on a person and on an account (`Member`): the email in the form used to compare it (`backend/people.js` `emailKey`): a Gmail address without dots, capitals or a "+" part, at gmail.com; any other address without capitals. `Email` stays as typed. One-time codes are kept under this key.
- **Email verified:** `EmailVerifiedAt`, `EmailVerifiedBy` (`Member.MemberID`) and `EmailVerifiedByName`: when and by whom in the family the email was verified with a one-time code (spec §4.1); `null` until then, and again when the email changes. The email the saver signs in with, or one already verified in the family, counts as verified at once.
- **On the account (`Member`):** `FamilyID` is the family the account sees; a new account gets an empty one, joining moves it, and leaving (removed) gives it a new, empty one. `JoinedByEmailAt` is when it joined a family that had added it. `InManyFamilies` is no longer set.
- **One-time codes (`EmailCode`):** one per family and email: `CodeHash` (the code, scrambled; never the code itself), `ExpiresAt` (10 minutes), `Tries` (5 at most), `SentAt` (a new one after 1 minute), `SentToday` and `Day` (5 a day to one email, 20 in a family), `VerifiedAt`, `VerifiedBy`, `VerifiedByName` (verified before the person was saved, because their own family had to be closed first; counts for a day), and `DeleteAt`, a day after the last code, when the database removes the record by itself.
- **Refused numbers (`NumberRefusal`):** `FamilyID`, `ByMemberID`, `Name` (who it was typed for), `Mobile`, `At`: a number refused because another family has it. The Verifier sees them on the family; at most 5 a day by account or family; deleted when the family is accepted or erased.
- **When the occupation is Other:** `OccupationOther`, what was typed (required then; empty otherwise).
- **Children under 18 only:** `GuardianConsent` (`ByMemberID`, `ByName`, `At`, `Version`): who agreed, as parent or guardian, and when (spec P21). Set once, never changed.
- **Addresses:** `SameAddress`, or their own `Address`; an optional `TempAddress` (`HasTempAddress`). Every address has house, street, area, landmark, city, state and PIN code.
- **Never stored:** an Aadhaar number or the name as on the Aadhaar card (spec P9). Families upload the Aadhaar card as a document instead.

## An application's answers (Application.Details.answers)
Cleaned on the server (`cleanInput` in `backend/routes/eligibility.js`), so made-up values are dropped. Besides the policy answers (level, stream, class, marks, costs, contribution, other scholarships, hostel, incomes, metro city, property): `board`, `streamDetail`, `courseYears`, `resultStatus`, `achievements`, `tuitionFees`, `reason`, `fatherOccupation`, `motherOccupation`, `dependents`, `siblingsInCollege`, `studentMobile`, and `bpmYears` (recorded only: Rule 1 is on hold).

Staff see the answers through `viewFor` in `backend/workflow.js`: never the incomes, the parents' occupations or the student's mobile; the Verifier sees none of the answers.

## Small additions, when needed
| Needed for | Change |
|---|---|
| Invite by email | Add a small invitation record (email, family, expiry) |
| Consent (Step 5 of `IMPLEMENTATION_PLAN.md`, not built) | Record who agreed, when, and which version of the notice, at registration and on each application. (Children's consent is built: `GuardianConsent`.) |
| Deleting old records after a set time (not built) | An Administrator setting for how long refused and withdrawn applications are kept |

## Later, only if needed
Policy settings, notifications, letters. Add each when its step starts.
