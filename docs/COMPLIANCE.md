# Bharapar SETU — Data protection and legal checklist

**Last updated:** 24 Nov 2026 · **Kept up to date:** every change to privacy, security or what the portal collects updates this file, in the same commit.

This maps each legal requirement to what the portal does today. It is a technical status, not legal advice: an Indian lawyer still has to confirm which rules apply to the Mandal (a trust that also gives loans) and whether what is built is enough. Requirement numbers in the "Portal" column refer to `MASTER_SPEC.md`.

**Key:** ✅ done · 🟡 partly done · ❌ not done yet · 📋 not code (trustees, lawyer or hosting)

---

## 1. Digital Personal Data Protection Act, 2023

| Section | What it asks | Status | What the portal does, or what is missing | Portal |
|---|---|---|---|---|
| 2(f) | A child is anyone under 18 | ✅ | Under-18s are treated as children: no mobile or email asked, and a parent's or guardian's consent is recorded for each | §4.2, P21 |
| 2(i) | Who is the Data Fiduciary (responsible for the data) | 📋 | Trustees to confirm the Mandal is the responsible body | — |
| 4(1) | A lawful reason for using personal data (consent or a legitimate use) | ✅ | Consent, ticked when the family is sent to the office and again on each application (see 6) | P22 |
| 5(1) | A notice saying what data is collected and why, before collecting it | 🟡 | A privacy notice page, open without signing in and linked from the sign-in page, Settings (Privacy) and both consent boxes. Missing: families who registered before 23 Nov 2026 have not agreed to it yet; the trustees and lawyer to check the wording; how long records are kept is still to be decided (P6) | P22 |
| 6(1), 6(3) | Consent that is free, specific, informed, clear and in plain language | ✅ | An unticked box when sending the family to the office and a line on each application; the server refuses without it and records who (from the sign-in), when and the notice version | P22 |
| 8(2) | Service providers that hold the data only under a contract | 📋 | Signed data agreements needed with MongoDB Atlas, Render, Vercel, Google and the email service | — |
| 8(3) | Data used for decisions is complete, accurate and consistent | ✅ | The family says how many people it has and cannot register until the list matches; the Verifier phones every family; documents are checked one by one; applications lock and are sent back for fixing; families can ask for corrections; once every 12 months the family confirms everyone's class, school, job and income are still correct before it can send an application; after acceptance, a change to who is in the family, names, dates of birth, phone numbers or addresses applies only once a Verifier accepts it, so the details used stay verified | §4.5, R14, R42, R55a, R73, P11 |
| 8(5) | Reasonable security safeguards | 🟡 | Done: sign-in on every route, role-based access checked on the server, 30-minute sign-out (browser and server), sign out everywhere, website security policy, HTTPS, database encrypted at rest by Atlas, no Aadhaar numbers stored. Missing: **uploaded documents may be on the server's own disk, unencrypted** (check `STORAGE_DRIVER` on Render); backups | P15–P20 |
| 8(6) | Tell the Board and the people affected after a data breach | ❌ | A written breach plan and a way to email the affected families: not built yet | — |
| 8(7) | Delete data when consent is withdrawn or it is no longer needed, unless the law requires keeping it | 🟡 | Done: deletion on request, decided by an Administrator; paid records kept as financial records. Missing: automatic deletion of old refused and withdrawn applications after a period the Mandal chooses | P12 |
| 8(9) | Publish a contact for data questions | ✅ | The Administrator sets a privacy contact and families see it. **The real name and contact still need entering on the live site** | P13 |
| 8(10), 13 | A working way to raise complaints, answered by the Mandal | ✅ | Families send complaints from Settings, under Privacy (from the account menu on every screen), and the account menu shows a dot when the office has replied; an Administrator answers and the answer is recorded. Not yet: emails when a request arrives and when it is answered | P11 |
| 13 | After the Mandal's own process, a person may complain to the Data Protection Board | ✅ | The privacy notice says so | P22 |
| 9(1) | Verifiable consent of a parent or guardian before using a child's data | ✅ | The signed-in family member confirms they are the child's parent or guardian; who, when and the wording version are recorded once per child. Registering and applying wait for it; the person marked Self must be 18 or over. **Lawyer to confirm this is "verifiable" enough (Q-P2)** | P21 |
| 9(3) | No tracking, behavioural monitoring or targeted advertising of children | ✅ | The portal has no tracking, analytics or advertising of any kind | — |
| 11(1) | A summary of a person's data, and who it is shared with | ✅ | "Download our data" on Settings (Privacy), with the "shared with" list | P10 |
| 12(1)–(3) | Correct, complete, update and erase data | ✅ | Families edit their own details, ask for corrections to sent applications, and ask for deletion | P11, P12 |
| 16 | The government may restrict transfers to some countries | 📋 | The database and server are in Singapore, which is not restricted today. Lawyer to confirm no other law requires India | — |
| 33, Schedule | Penalties (up to ₹250 crore for weak security, ₹200 crore for breaches or children's data) | — | Maximum amounts, not automatic fines | — |

## 2. DPDP Rules, 2025

| Rule | What it asks | Status | What the portal does, or what is missing | Portal |
|---|---|---|---|---|
| 3 | A notice that stands on its own, in plain language, listing the data and purposes | 🟡 | The privacy notice page lists the data, the purposes, who sees it, the services used, the rights, the contact and the Board. Missing: the retention periods (P6), and a check of the wording by the trustees and lawyer | P22 |
| 6(1)(a) | Encryption, masking or similar | 🟡 | HTTPS everywhere; database encrypted at rest; no Aadhaar numbers; masked Aadhaar cards recommended. Missing: encrypted document storage | P9, R42a |
| 6(1)(b) | Control who can reach the data | ✅ | Each role sees only what its step needs; staff never see their own family's applications; an Administrator chooses which roles may open documents | P18 |
| 6(1)(c) | Logs and monitoring of access | ✅ | Staff opening applications, documents and the new-families list is recorded; the Administrator reads the activity log | P15, P16 |
| 6(1)(d) | Backups so the service can continue | 📋 | Turn on MongoDB Atlas backups and test a restore | P20 |
| 6(1)(e) | Keep security logs for one year | ✅ | The activity log is never deleted | P16 |
| 6(1)(f) | Contract terms with service providers | 📋 | Same as Act 8(2) | — |
| 7(1), 7(2) | Tell affected people without delay; tell the Board without delay and give details within 72 hours | ❌ | Breach plan and email tool not built yet | — |
| 8(3) | One year minimum retention, only for the Seventh Schedule purposes | 📋 | Do not treat this as "keep everything a year". The Mandal decides how long applications and documents are kept | P6 |
| 9 | Publish who answers data questions | ✅ | Same as Act 8(9) | P13 |
| 10 | Verifiable parental consent, and checking the parent is an adult | ✅ | Same as Act 9(1). The adult check is the person marked Self, at registration | P21 |

## 3. Aadhaar (Sharing of Information) Regulations, 2016 — Regulation 6

| What it asks | Status | What the portal does |
|---|---|---|
| Never publish or display an Aadhaar number | ✅ | The portal never asks for or stores an Aadhaar number, anywhere |
| Keep records with Aadhaar numbers secure and confidential | 🟡 | Uploaded Aadhaar cards may show the number. They open only for the family and allowed staff, and each opening is recorded. Missing: encrypted document storage |
| Never make such records public unless the number is blacked out | ✅ | Documents are never public |
| Send Aadhaar numbers over the internet only encrypted | ✅ | Everything travels over HTTPS; families are told a masked card (last 4 digits only) is fine |

## 4. CERT-In Directions, 28 April 2022

Whether these apply to the Mandal depends on its legal form: **lawyer first**.

| Direction | What it asks | Status |
|---|---|---|
| (ii) | Report certain cyber incidents to CERT-In within 6 hours | 📋 Part of the breach plan, if it applies |
| (iii) | Name a point of contact for CERT-In | 📋 |
| (iv) | Keep system logs for 180 days, inside India | 📋 The server is in Singapore and its logs are kept only briefly. If this applies, logs (and possibly the database) need to move to India (Mumbai) |

---

## 5. Other laws and rules found

These are not in the original checklist. Each needs a lawyer's or accountant's confirmation.

| Law or rule | Why it may matter | What it would mean for the portal |
|---|---|---|
| **IT Act s.43A and the SPDI Rules, 2011** | Until the DPDP Act fully replaces them (most sources say 13 May 2027), they ask a *body corporate* handling sensitive data (financial details, medical records) to publish a privacy policy and keep reasonable security. A trust may not count as a body corporate | If they apply: publish the privacy notice now rather than in 2027 |
| **Income Tax Rule 17AA** (trusts registered under s.12A / 12AB or approved under 10(23C)) | Books of account and supporting documents, including records of loans and how income was applied, must be kept for **10 years** | Supports keeping paid applications and payments after a family asks for deletion (Q-P1). Set the retention for financial records to at least 10 years |
| **The state Public Trusts Act** (Gujarat or Maharashtra, wherever the Mandal is registered) | Trusts must keep accounts and records for audit | Same: financial records must be kept |
| **Money-lending laws** (for example the Gujarat Money-Lenders Act, 2011) and RBI rules | The Mandal gives education loans. Whether a trust giving interest-free loans to its own community needs a licence is a legal question | No code change; lawyer to confirm before loans go live |
| **Google API Services: user data policy** | The portal signs people in with Google. For a public app, Google asks for a privacy policy link on the sign-in consent screen, on the portal's own domain, describing how Google data is used | The privacy notice page doubles as this link. Add it in the Google Cloud console |
| **Rights of Persons with Disabilities Act, 2016** | Services offered to the public should be accessible | The portal already aims for keyboard use, visible focus, labelled fields and good contrast (project rule) |

## 6. Open questions for the lawyer

- **Q-P1:** May paid applications and payments be kept after a family asks for its data to be deleted? (Rule 17AA and the Public Trusts Act suggest yes, for 10 years.)
- **Q-P2:** Is the parent's or guardian's tick, by a signed-in adult and followed by the Verifier's phone call, "verifiable" consent under Rule 10?
- **Q-P3:** Families registered before 23 Nov 2026 have no recorded consent to the privacy notice. Must they be asked to agree before they use the portal again?
- Is the Mandal the Data Fiduciary, and does it count as a body corporate (SPDI Rules) or a CERT-In entity?
- May the data stay in Singapore, or should it move to Mumbai?
- Does giving education loans need a money-lending licence?
- Does the "educational institution" exemption apply? (Probably not: it is for institutions, not organisations that fund education.)

## 7. Dates

- **13 Nov 2025:** the Board and some institutional provisions began.
- **13 Nov 2026:** some further provisions began (including s.6(9) on consent managers, which the portal does not use).
- **13 May 2027:** most duties begin (Sections 4 to 17), and IT Act s.43A is expected to end.

## 8. What to do next

1. **Owner:** check `STORAGE_DRIVER` on Render; turn on Atlas backups and test a restore; enter the real privacy contact on the live site.
2. **Owner and lawyer:** read the privacy notice wording; decide whether families registered before 23 Nov 2026 must agree to it (for example on their next sign-in).
3. **Build:** the breach plan and the email tool; emails for privacy requests.
4. **Build:** retention, once the Mandal chooses the periods (financial records at least 10 years).
5. **Build, if storage is local:** move documents to private, encrypted cloud storage.
6. **Trustees and lawyer:** supplier agreements, the questions in section 6.

## Change log

- **10 Dec 2026 (email codes):** every email entered in a family is now verified with a one-time code (owner's decision; spec §4.1). The portal emails a 6-digit code to the address on the person's entry, which names nobody, and a family member types it in. Purpose: to check the email belongs to the person the family means, so a mistyped email can never let a stranger in (security safeguard, s.8(5)); it also replaces the typed-mobile-number check for joining. Data minimisation: only a scrambled form of the code is kept, never written to logs, cleared once used, and the record deleted by the database a day after the last code. Limits stop the code being used to send unwanted email (1 a minute, 5 a day to one email, 20 a day in a family). Only the person who signs in with an email can change it. The email service already listed as a processor sends the codes; the privacy notice now says why it is emailed (Rule 6(1)(a)). Before launch, the email service must be one that can send the volume (open question on the Gmail limit).
- **8 Dec 2026 (joining):** joining a family by email alone is withdrawn (owner's decision; spec §4.1). A new sign-in now starts with an empty family, and joins a family that added it only when the Google email and the person's own mobile number both match that entry; 3 wrong numbers lock that account out of the entry until the family saves it again. This closes the risk accepted on 7 Dec 2026 (a mistyped email pulling a stranger in): nothing about the family is shown before the number matches. A removed person, or one whose email another member changes, loses access at once (security safeguard, s.8(5)). An adult's own number now belongs to one family: a number refused because another family has it is kept, with the name it was typed for, only so the Verifier can ask about it (purpose limitation, s.5 and 6), never says which family has it, is limited to 5 a day to stop anyone testing numbers, and is deleted once the family is accepted, or with the family's data. The privacy notice now says both (Rule 6(1)(a)); its version stays 8 Dec 2026, as the portal has not launched.
- **8 Dec 2026:** each adult is now asked whether they have a BPM Lifetime membership (Yes or No, owner's decision of 7 Dec 2026; spec §4.2). Purpose: so the office can check membership. It is ordinary personal data, but new, so the privacy notice now lists it and its version moved to 8 Dec 2026 (Rule 6(1)(a)). It is the person's own answer, shown to the family and the Verifier only, in "Download our data", and deleted with the family's data.
- **7 Dec 2026:** a new sign-in now joins a family automatically when that family recorded the person's own email (owner's decision; spec §4.1). The person then sees the family's data, as everyone in it does. Safeguards: the email must be confirmed by Google, only adults not yet linked are matched, a match in more than one family joins none, an existing account never moves, the family is told and the join is in the activity log, and for 7 days the person can tell the office "not my family". The accepted risk is that a family that types a stranger's email pulls them in (the trustees and lawyer may want to review this). A person can now be in only one family; refusing a duplicate never says which other family they are in.
- **7 Dec 2026:** the Bhanu Samaj lifetime member question is removed (owner's decision), so less is collected. Earlier answers are no longer shown to anyone and are cleared when the person is next saved; the privacy notice no longer mentions it.
- **7 Dec 2026:** a Bharapar Pragati Mandal member is also asked whether they hold a committee position, and if so which one and for which 3-year term (owner's decision; spec §4.2). It is their own answer, shown to the family and the Verifier only, in "Download our data", and deleted with the family's data. A position never gives a role or permission. The privacy notice lists it and its version moved to 7 Dec 2026. The Administrator's change of the current term is written to the activity log like other settings.
- **6 Dec 2026:** each adult in a family is now asked whether they are a member of Bharapar Pragati Mandal and a lifetime member of Bhanu Samaj (Yes or No, owner's decision; spec §4.2). Purpose: so the office can check membership. Membership of a community organisation is ordinary personal data here, not sensitive data, but it is new, so the privacy notice now lists it and its version moved to 6 Dec 2026 (Rule 6(1)(a)). It is shown to the family and to the Verifier only, is in "Download our data", and is deleted with the family's data. The Mandal department is asked of those who answer Yes. Not collected: "member since". A department never gives a role or permission.
- **6 Dec 2026:** "Suggestions for Bharapar" is no longer asked in the member form, so less is collected; an earlier answer is no longer shown to anyone and is cleared when the person is next saved.
- **6 Dec 2026:** the member form collects less: the optional "Status" (Dependent, Earning, Studying, Retired) is no longer asked (a student is saved as Studying, anyone else's is cleared when next saved), and a child under 3 is not asked the life insurance amount or interests, and small children are not asked the education board or hostel. Gender is never assumed any more (it was saved as Male when not chosen). The name as on Aadhaar cannot contain numbers (Act 8(3), accuracy).
- **6 Dec 2026:** the half-filled Add or Edit family member form is now saved automatically on the server, like the apply form's draft, so nothing is lost if the page closes or the sign-in ends (owner's decision; spec §4.2). It holds the person's details as typed, including income and a mobile number, so it is kept only for the family (one for each person, never visible to another family), never in the browser, never holds the parent's consent tick, is in "Download our data", is deleted when the person is saved, with the family's data, and 6 months after it was last changed (Act 8(7)). Staff cannot read it.
- **6 Dec 2026:** the separate temporary address is no longer asked for (owner's decision; spec §4.2), so the portal collects less. Someone living elsewhere gives that address as their own. Temporary addresses saved earlier stay on record until the person is next saved, then are cleared; the privacy notice no longer lists a temporary address.
- **6 Dec 2026:** each accepted family gets a reference like BPM-NANDA-0001, and the date they joined is saved with it (owner's decision; spec §4.6). It holds the family head's surname, which is personal data already collected, so no new data is collected. It is shown to the family, the Verifier and the Administrator only, is kept with the household (so it is in "Download our data" and deleted with the family's data), and is kept out of web addresses and the activity log. The counter per surname holds only the surname and a number, with no link to a family; the lawyer may want to confirm that is acceptable.
- **6 Dec 2026:** each family member now also has "Name as on Aadhaar card", typed in a box (owner's decision). Only the name is collected, never the Aadhaar number, so Aadhaar Regulation 6 is unchanged. Purpose: to match the person to their Aadhaar document when applications are checked. It is kept with the person, shown to the family and to the Verifier (who already sees the full family), is in "Download our data", is deleted with the family's data, and a change to it in an accepted family waits for a Verifier like a name change. The privacy notice's list of what is collected should mention it (trustees and lawyer to check the wording).
- **29 Nov 2026:** owner's decision: the Verifier now sees each family in full when accepting it (including income, occupation, blood group and insurance), not only names, relations, ages, numbers and addresses. Purpose: verifying the household by phone and in person. Limited to the Verifier (and the Administrator, to look); Committee and Trustee never see it; every opening is recorded in the activity log. This widens what one role sees, so the privacy notice's "who sees what" should say the office volunteer who verifies families sees the full family record (trustees and lawyer to check the wording).
- **24 Nov 2026:** changes to a verified family wait for a Verifier (R73). After acceptance, a change to who is in the family, a name, relation, date of birth, gender, mobile number, address or the number of people is held, with the rest of that edit, until a Verifier accepts it; the verified details stay in use meanwhile. The old and new values are stored with the household only while they wait, are in the family's "Download our data", and are deleted with the family's data; after the decision the activity log keeps only who decided, when and how many changes, never the values (Act 8(3), 8(5)).
- **24 Nov 2026:** the yearly check-up (R14). Once every 12 months since the last check, before a new application can be sent, someone in the family confirms that each person's class, school or college, job and income are still correct, or fixes them first. The server refuses to send while it is due; the Family Hub shows a reminder. Who confirmed and when is kept with the household (Act 8(3) now done).
- **24 Nov 2026:** second security check, of everything added since the first (notifications, downloads, the Users pages, People pages, review changes): 70 attacks against a local copy, as an outsider and as every role. All refused after three fixes: a crafted address on the payments list and a malformed notice number caused a server error (no data shown; now refused cleanly), and one family could send unlimited data requests, each notifying every Administrator (now at most 5 waiting at once). No known weaknesses in any library (npm audit, server and website).
- **24 Nov 2026:** an Administrator can also download applications (number, family ID, student, kind, course, school, status, stage, date and amounts), families (family ID, status, who registered and decided, and counts of people, students and applications) and the activity log, for Excel. No incomes, phone numbers, addresses, answers or documents are in them. Only Administrators can; each download is recorded in the activity log (who, when, rows, filters; a searched name is not repeated). As with payments, a downloaded file is outside the portal's protection, so the Mandal should keep such files only as long as needed (P6).
- **24 Nov 2026:** the bell now also tells staff about new work (Verifiers: new applications and families; Administrators: new data requests, by kind only, never the text) and tells a family when it is accepted or not and when its data request is answered. Staff are never told about their own family. A staff notice about a family is kept with that family, so it is deleted with the family's data, but it is not in the family's "Download our data". Nothing is emailed yet.
- **24 Nov 2026:** an Administrator can download payments for Excel (names, amounts, bank references). Only Administrators can; each download is recorded in the activity log (who, when, how many rows, which filters), never the data itself; text that could run as a spreadsheet formula is written as plain text. A downloaded file is outside the portal's protection, so the Mandal should keep such files only as long as needed (part of the retention decision, P6).
- **24 Nov 2026:** security test of the whole portal against a local copy: 63 attacks (forged and tampered sign-in passes, another family's people, applications and documents, families using staff powers, staff outside their role or on their own family, database tricks, disguised uploads, other websites calling the API, sign-out-everywhere, rate limits, holds, chat mentions). All were refused. Staff never receive a family's income. No known weaknesses in any library (npm audit). Fixed: too-large or broken requests now get a plain "too large" or "invalid request" instead of a server error.
- **23 Nov 2026:** "Your data and privacy" moved into Settings, under Privacy (`/account/privacy`); "Sign out on every device" is under Settings, Account. The old `/privacy` address leads there.
- **23 Nov 2026:** notices in the portal for the person who sent an application (sent back, approved, not approved, paid in full). Each holds only the application number, the student's name, what happened and when: never the amount, income or reason. Only that person sees them; they are in "Download our data" and deleted with the family's data. How long they are kept otherwise is part of P6. No email is sent.
- **23 Nov 2026:** changes a family makes to its own household (people added, edited or removed, the address, the number of people, sending it to the office) are written to the activity log and shown to that family under "Recent changes" (spec R16). Only who, what kind of change, whose name and when: never the old or new values. Like the rest of the activity log, these entries are kept (Rule 6(1)(e)), so the names in them stay after a family's data is deleted; the lawyer may want to confirm this (Q-P1).
- **23 Nov 2026:** when a family corrects a returned application, the answers as first sent are kept so staff see what changed (spec R8). Each role is shown only changes to what it may already see (never the income to the Committee). The copy is replaced when the application is sent back again, is in "Download our data", and is deleted with the family's data.
- **23 Nov 2026:** the half-filled apply form (with the family's income) is kept on the server, not in the browser, so nothing stays on a shared phone after signing out; old browser copies are removed. Only the family reads it; it is in "Download our data" and is deleted with the family's data and when the application is sent. An unsent form is deleted automatically 6 months after it was last changed (owner's decision, P6), and the privacy notice says so (Rule 6(1)(a) and (b); Act 8(7), 11).
- **23 Nov 2026:** the server's log no longer shows email addresses, names or email text when no email server is set; an unused address that let any staff member read any application's step history (including their own family's) was removed (Rule 6(1)(b); spec P18).
- **23 Nov 2026:** privacy notice page (open without signing in), and consent when sending the family to the office and on each application, recorded with who, when and the notice version (Act 4 to 6 and 13, Rule 3; spec P22).
- **22 Nov 2026:** the family's stated number of people must match the people listed before registering, with a reminder on the Family Hub (R55a; helps Act 8(3)).
- **23 Nov 2026:** data rights (download, requests and replies, sign out on all devices) moved to their own "Your data" page, linked from the top bar on every screen and open before the household is accepted, so they are easy to find (Act 11 to 14).
- **22 Nov 2026:** first version. Built today: no Aadhaar numbers anywhere; masked Aadhaar note; data download, requests and deletion; privacy contact; staff access logging and activity log; sign out everywhere; document roles setting; website security policy; server-side 30-minute sign-out; parent or guardian consent for children.
