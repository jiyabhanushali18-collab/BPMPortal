# Bharapar SETU — Master Specification

> **Services for Education, Tracking & Upliftment**
> Shree Bharapar Pragati Mandal (Regd.)
>
> Version 0.3 (draft) · Last updated 2026-10-28

This document is the single source of truth for **what** Bharapar SETU must do. Every feature, screen and rule built for the portal must trace back to a section here. Development rules (how to code it) live in `CLAUDE.md`; deeper detail lives in `docs/`.

---

## 0. How to read this document

Every requirement carries one of three tags:

| Tag | Meaning | What a developer (or Claude Code) may do |
|---|---|---|
| **[CONFIRMED]** | Agreed by the project owner / Mandal | Build it exactly as written |
| **[PROPOSED]** | Recommended, not yet signed off | Build it so it is easy to change; flag it in the plan |
| **[UNDECIDED]** | Waiting on a Mandal decision | **Do not build business logic for it.** Make it configurable or leave a clear placeholder, and list it in the plan's open questions |

Rules:
- Never invent a business rule that is not in this document. If something is missing, ask.
- When a decision is made, change its tag here first, then build.
- Rule IDs (R1, R2…) are permanent. Retire a rule by marking it **[RETIRED]**, never by reusing its number.

### 0.1 On hold (do not build until the owner reopens them)

| Item | Where | What it means for developers |
|---|---|---|
| **Mandal membership** | R15, Q18, §14.2 | **Rule 1 enforcement reopened by the owner, 17 Dec 2026:** the application asks how many years the parent has been a member of Bharapar Pragati Mandal; the answer is required and the server refuses an application when it is less than 2 years (or missing). The office still checks the membership certificate; the family's answer is a declaration, not a verified mark. Each adult's own membership answer is still asked and checked by the Verifier (owner, 6 Dec 2026; department and committee position/term, 7 Dec 2026). Still do not build the full membership check screen, a "Verified" mark, or a "member since" register flow; keep a place for "member since" on the household. |
| **Loan offer / accept or decline** | R26, "Offer made", "Offer declined", Q19 | Do not build the offer step. Build statuses so new ones can be added later. Until reopened, a loan decision goes straight to Approved. |
| **Approval authority** | §8, Q1 | Build the configurable threshold only. |
| **Email verification codes** [owner, 26 Dec 2026] | §4.1, §4.7, §4.8 | No one-time code is emailed, and a family can be sent with its emails "not verified" (anyone, not only a helper). The "Verify this email" box is hidden. Built, and paused by a server setting: `EMAIL_CODES=on` turns it back on unchanged. While paused, joining a family by a verified email and moves between families cannot happen; reopen together with how families will sign in. |

**Reminder:** the owner asked to be reminded about *loan offers* later. (Rule 1 membership enforcement was reopened on 17 Dec 2026; the full verified membership register remains on hold.)

---

## 1. Product overview

### 1.1 Purpose [CONFIRMED]
Bharapar SETU is an online office for the Mandal's family welfare work. Families register their household and apply for education support. The trust reviews, decides and pays, all in one place. It replaces paper forms, registers and phone calls with a clear, trackable and fair process.

### 1.2 Problems it solves
- Families don't know what they are eligible for or which documents to bring.
- Paper applications get delayed, lost or forgotten.
- Families can't see where their application stands without phoning someone.
- The committee has no single view of what is pending, approved or paid.
- Community records are scattered and out of date.

### 1.3 Goals
1. **Clarity:** families know what they qualify for before applying.
2. **Speed:** applications move through defined stages with deadlines.
3. **Fairness:** every application is judged by the same rulebook, and every decision has a recorded reason.
4. **Transparency:** families can track their application at every step.
5. **Accountability:** every action records who did it and when.
6. **Insight:** trustees see the full picture for budgets and policy.
7. **Privacy:** each family's information is seen only by those who need it.

### 1.4 Success measures [PROPOSED]
- All applications are filed and tracked online.
- Every decision has a recorded reason and actor.
- Median time from submission to decision is within the total of the stage deadlines (see R30).
- No family can see another family's data (verified by tests).

### 1.5 Scope

**First release** [PROPOSED]
- Google sign-in, household registry, education applications (scholarship and loan), eligibility check, document upload, staff review workflow, decisions, loan offer acceptance, payment recording, the **notification service** (§12), official letters, basic trustee dashboard.

**Next phase** [CONFIRMED]
- **DigiLocker** integration.
- **WhatsApp notifications.** The first release builds the notification service so WhatsApp can be plugged in without rework.
- **Mobile-number sign-in with OTP.**

**Later** [PROPOSED]
- Direct bank payment, loan repayment tracking, year-on-year analytics.

**Out of scope** [PROPOSED]
- Online payment collection from families (the portal records payments; it does not move money in the first release).
- Medical and general welfare applications. The data model allows these categories, but they are not built until the Mandal defines their rules. [UNDECIDED]
- Social features, messaging between families, public profiles.

---

## 2. Users and roles

### 2.1 Roles [PROPOSED; the four named roles below CONFIRMED by the owner, 21 Dec 2026]

| Role | Who | Comes to… |
|---|---|---|
| **Family member** | Any person in a registered household who signs in | Manage the household, apply, track, respond to loan offers. Every family member has the same powers. |
| **Verifier (office staff)** | Mandal office volunteer | Check households, membership and documents; return applications for corrections |
| **Committee member** | Education committee | Evaluate applications, decide or recommend amounts |
| **Education Committee Member** | Education committee, named role | Same powers as **Committee member** |
| **Account Committee Member** | Accounts committee, named role | Same powers as **Committee member** |
| **Trustee / Treasurer** | Senior trustee who also handles the accounts (one role, §2.2) | Give final approval where required (§8), record and release payments, oversight reports |
| **Education Trustee** | Trustee working with education, named role | Same powers as **Trustee / Treasurer** |
| **Account Trustee** | Trustee working with accounts, named role | Same powers as **Trustee / Treasurer** |
| **Administrator** | Portal manager | Assign roles, set the yearly policy and budget |
| **Registration helper** [CONFIRMED by the owner, 25 Dec 2026] | Office volunteer who enters families for them | Enter new families on their behalf, with their consent (§4.7). Not staff: no queue, no applications, no other families |

- The four named roles are **stored as their own role values**, but they are **permission-equivalent** to the role they are named after: Education Committee Member and Account Committee Member are Committee members; Education Trustee and Account Trustee are Trustee / Treasurer. The workflow still says "Committee" and "Trustee" at those stages, and notices for either base role reach the named roles too.
- A person can hold more than one staff role. A staff member can also be a family member in their own household.
- The **family head** is not a separate role. It is a label given to the oldest member (§4.4) and carries no extra powers.

### 2.2 Trustee / Treasurer [CONFIRMED]
The Trustee and the Treasurer are **the same person**, so they are **one role: Trustee / Treasurer**.
- In this document, "trustee" means this role at the **approval** stage, and "treasurer" means this role at the **payment** stage.
- If more than one person holds the role, one of them takes each application and only that person acts on it (§7.1.2). The audit log records who did.
- Because one role both approves large amounts and releases payment, there is no built-in second person between those two steps. The checks that remain are the committee's earlier decision, the audit log (§13.3), and the conflict-of-interest rule (R25). If the Mandal wants more, it could require a second trustee for very large amounts (§8).

### 2.3 How roles are granted [PROPOSED]
- Everyone starts as a family member.
- **Only an Administrator can grant or remove a staff role.** Roles can never be self-declared, and they cannot be derived from fields a user can edit themselves.
- **Nobody gets a staff role until a Verifier has accepted their family** [owner, 10 Dec 2026], **except the Administrator role**, which an Administrator can give at once, whatever the person's family's state [owner, 26 Dec 2026]. Taking a role away is always allowed. Because a Verifier never decides their own family, the very first Administrator and Verifier are set up from the server (`scripts/make-admin.js`); their families are then accepted by another Verifier.
- Every role change is recorded (who, when, old role, new role).

> Current code has only three roles (`Member`, `Approver`, `Admin`), and it derives them from editable profile fields. That must be replaced. See §17.

---

## 3. Accounts and sign-in

- **A1 [CONFIRMED]** Sign-in is with a Google account. The account is the Google account itself (Google's own ID), not its email: the email only finds an account made before its first Google sign-in, and a sign-in whose email is already linked to a different Google account is refused: "This email is linked to a different Google account. Please call the Mandal office." (owner, 15 Dec 2026) The account starts with the name Google gives; once the person adds themselves as **Self** (the record linked to their sign-in), the account takes the name they wrote there, everywhere it is shown (owner, 24 Dec 2026).
- **A2 [CONFIRMED by the owner, 22 Nov 2026]** There is no "Remember me". Everyone is signed out after 30 minutes without use (A4), on every device.
- **A3 [CONFIRMED by the owner, 10 Dec 2026]** On first sign-in, a new user has an empty household of their own; one whose email a family has verified joins it with one tap (§4.1).
- **A4 [CONFIRMED]** A user who has not used the portal for 30 minutes is signed out. Coming back to an old tab after that also asks them to sign in again, with a short note saying why. The server enforces it too [CONFIRMED by the owner, 22 Nov 2026]: a sign-in pass lasts 32 minutes and is renewed only while the person is using the portal, so a copied or forgotten pass stops working about 30 minutes after the last use.
- **A5 [PROPOSED]** Account recovery is handled by Google. The portal stores no passwords.
- **A6 [CONFIRMED]** Sign-in by mobile number with OTP is a **next-phase** feature. Not built now.
- **A7 [PROPOSED]** A user can sign out from every page.

---

## 4. Family registry

### 4.1 How a person gets into a household [DECIDED by the owner, 10 Dec 2026: email verified by a one-time code]
A sign-in sees a family only when the family has **verified that person's email with a one-time code (OTP)** and the person signs in with that email and chooses to join. The family adds the person as usual, with their email and mobile number (both required for adults, §4.2).

- **Verifying an email:** every email entered in the family must be verified (owner, 10 Dec 2026).
  - A family member taps **Send code**. The portal emails a 6-digit one-time code to that email. The email shows no names: "Your Bharapar SETU code is 482913. Give it only to the family member who is adding you. It works for 10 minutes."
  - The owner of the email reads the code to the family member (usually on a phone call), who types it in. The email then shows **"Email verified"**. Because the family types the code, a mistyped email can never be verified: its owner does not know the family.
  - One code verifies that email for everyone in the family who uses it. An email the family member saving it signs in with themselves is verified at once (Google has proven it is theirs), and so is one already verified for someone else in the family.
  - A code works for **10 minutes** and **5 tries**; a new one can be sent after **1 minute**, at most **5** a day to one email and **20** a day in one family. Codes are kept only scrambled, never written to logs, and deleted once used or expired.
  - A changed email is not verified until it is verified again.
  - **Test accounts from the portal itself (development setups only):** where the test sign-in is on (never production), the sign-in page shows **Create test accounts** when there are none, and an Administrator can **Rebuild** or **Remove** them on the Admin page. It runs the same seed script, touches only the made-up DEMO accounts and families, and sets the approval limit to ₹50,000 (the old value is saved and restored on Remove). Neither button exists on a real server. The test set is large on purpose (about seventy accounts and 30 extra families that only fill the lists): staff at every stage, families that are half-registered, wrongly registered or not accepted, people joining by verified email, the same person in two families (flagged, held and decided), and scholarships and loans at every stage of the work. It is test data only and holds no real person's details.
  - **Development setups only:** where the test sign-in is on (`DEV_LOGIN=true`, never when `NODE_ENV=production`; the server refuses to start with both), the code is also shown on screen, so the flow can be tried without an email service. It is never shown otherwise.
  - **The same mailbox, however typed:** a Gmail address with or without dots, capitals or a "+" part (and googlemail.com) counts as the same email everywhere: joining, verifying, Self and who may change it. It is still shown as typed. Other providers are compared without capitals only, as a dot there can be another person.
  - The family cannot be sent to the office until every email in it is verified: "Please verify the email for Ravi before sending."
- **Starting a family:** signing in for the first time gives a new, empty family. The person who adds themselves as Self is linked to that entry, if that entry's email is the email they signed in with.
- **Joining:** someone whose own family is still empty, and whose Google email is verified on an adult entry not linked to anyone, in exactly one other family, sees **"Suraj Mange has added you to their family"** (the family member who verified the email) and taps **Join my family**. Nothing moves until they tap it.
  - The account then moves to that family and is linked to that entry. The family gets a notice that they joined, and it is in the activity log (R16).
  - If two adults in that family share that verified email, the account joins the family without being linked to either (the portal does not guess).
  - If the email is verified in more than one family, nothing is offered: "Please contact the Mandal office."
  - With nothing to join, an empty family shows: "If your family has already added you, ask them to put ravi@gmail.com on your details and verify it."
  - Mobile numbers are not checked by WhatsApp for now (owner, 10 Dec 2026).
- **A family the person started themselves** (owner, 10 Dec 2026): when another family verifies their email, a family their own sign-in started (they are its Self) is **closed at once, without asking**, if it was never sent to the office (or came back not accepted) and nobody in it has an application. Everyone in it, its address and half-filled forms are deleted; anyone else signed in to it is left with an empty family; the activity log keeps one line with no names. Every code email warns: "Giving it lets them add you to their family, and closes any family you started yourself on Bharapar SETU that was not sent to the Mandal."
  - When the email typed for someone is **already verified in another family**, it is **saved like any other email, not yet verified, and nothing is said** [owner, 25 Dec 2026, replacing "verify it first" of 15 Dec 2026]: the family typing it sees exactly what it sees for any email, so nobody can find out whether a Gmail is registered by typing it. Such an email does not count towards the daily limit. Every code email says, in the same words for everyone, that giving the code may ask the office to move the person (§4.8).
  - When the owner gives the code, **everything is checked before anything changes** (owner, 15 Dec 2026). If no other family has the email, apart from a family they started themselves that may be closed, that family is closed and the email is this family's. If another family has it verified, the code asks the office to **move** the person (§4.8): nothing changes until a Verifier accepts. If more than one other family has it, the code is refused and the office handles it.
- **Getting in again:** whatever went wrong (a wrong email, removed by mistake, a person who moved), the family fixes the entry and verifies the email, and the person joins. The office is needed only when nobody in the family can sign in.
- **Leaving:** when a person linked to an account is removed (in an accepted family, when the Verifier accepts the removal), the account leaves the family at once: it gets a new, empty family and can no longer see the old one.
- **A signed-in person's email:** only that person can change the email of someone linked to a sign-in, so nobody else can take their place. If they have lost that account, the Mandal office helps.
- **One family per number** (owner, 8 Dec 2026; changed 15 and 25 Dec 2026): an adult's own mobile number belongs to one family, but **only once that family is sent to the office**. A family still being filled in holds no number, so a mistyped number or a stranger's unsent family can never block anyone. **Typing a number that a sent family has is saved and nothing is said** [owner, 25 Dec 2026, replacing the refusal], so nobody can find out who is registered by typing numbers: it is not this family's yet. A number shared inside one family (an adult with no phone of their own) is allowed: the same number typed again in that family is saved as that person's shared phone.
  - When a family is sent, its numbers are checked again and become its own: "The mobile number for Ravi is already registered in another family. …" A family that is not accepted gives its numbers up until it is sent again. A changed number in an accepted family is checked again when the Verifier accepts the change. The database itself keeps one family per number, so two families sent at the same moment cannot both have it.
  - The Verifier still sees "A number is also used by another family" when any other family, sent or not, has the same number.
- **One family per email** (owner, 15 Dec 2026): an email belongs to the family it is verified in. Several people in one family may share it. An email typed in another family but **never verified there blocks nobody**: whoever its owner gives the code to has it, and the other family must change it before it can be sent. A code never verifies an email that another family has verified. An email counted as verified without a code (the email the person saving signs in with) is refused the same way when another family has it. The database itself keeps one family per email, so two families verifying it at the same moment cannot both have it.
- **Daily limit** [retired by the owner, 25 Dec 2026]: typing a number or an email no longer refuses anything, so there is nothing to count. The one refusal left (an email the person saving signs in with, which another family has) is their own email; Administrators are still told if one internet connection has many in a day.
  - **One internet connection** (owner, 15 Dec 2026): at most **20 different** numbers or emails refused a day from one connection, whatever the accounts, so several Google accounts do not get round the limit. Families sharing a connection (an office or a cybercafé) very rarely reach it. The connection is kept only scrambled, for a day. When a connection reaches it, Administrators are told ("Many contact details were checked from one internet connection today") and it is in the activity log, with no personal details. Someone changing connection still gets through; checking phones by SMS code (A6, next phase) is the full answer.
- **One family per person:** adding someone already in the family (same full name, or the same first name and date of birth) is refused with "… is already in your family". The form says so on its first step, with a way to open that person; opening them deletes the half-filled form for the new one [owner, 24 Dec 2026]. A matching name and date of birth in **another** family never refuses anyone or says anything (below; owner, 15 Dec 2026).
- **The same person in two families** (owner, 10 Dec 2026 for children, 15 Dec 2026 for adults too; R17): anyone, child or adult, who may already be in another family is **saved as usual, and the family is told nothing**, so nobody can find out who is registered by typing names and birthdays. A person may be the same as someone in another family when (owner, 10 and 15 Dec 2026):
  - the date of birth is the same and the full name, the name as on Aadhaar, or the first name and surname are the same;
  - the date of birth is the same and either the first name or the surname is spelled a little differently, the other being the same (one letter different in a name of 3 to 6 letters, two in a longer one, such as Hetal and Hetel);
  - the first name and surname are the same and the day and month of birth are swapped (3 Apr and 4 Mar), or the birth year is one apart;
  - the first name, father's name and surname are the same and they were born within 4 months of each other.

  The Verifier sees a note on both families ("Possibly the same person in another family"), with the two entries side by side (name, name as on Aadhaar, date of birth, gender, relation, their family, its status and who registered it, and how many applications each has), what differs said in words, and why they were matched. The Verifier checks on the call or with the Aadhaar card, and marks one of, after being told what it will do:
  - **Not the same person:** the note goes, for that pair only. Twins with near names (Jay and Jai) are expected false alarms, cleared this way once.
  - **Same person** (owner, 15 Dec 2026): the Verifier chooses which family the person belongs to. In the other family that entry is held for good: nothing for them can be approved or paid there, the Verifier sees "registered in another family" on it, and the family sees on that person: "The office found this person is registered in another family. Nothing can be approved or paid for them here. Please call the Mandal office." Removing the entry is done as usual, by the family or the office.

  Both are recorded in the activity log without names; who decided and when is kept on the two entries and shown under "Already checked" on both families. A Verifier can **undo** either (owner, 15 Dec 2026), for example after a mistake: the marks on both entries go, the note comes back, and nothing for that person is approved or paid until it is decided again. Only families **sent to the office** count (owner, 15 Dec 2026): a family still being filled in cannot apply or be paid, and the Verifier cannot open it, so it never causes a note or a hold. Until the Verifier marks one of these, **nothing for that person can be approved or paid** at any stage; the family may still send an application, which waits.

Earlier rules, replaced: joining automatically by email alone (7 Dec 2026), which let a mistyped email pull a stranger in; and the invite-by-email, family-code and ask-to-join options, which were too hard for families who are not comfortable with technology.

### 4.2 Household member details

| Field | Required | Notes |
|---|---|---|
| Full name (first, middle, surname) | **All three required** [CONFIRMED by the owner] | The middle name is usually the father's name. Every part of the name, and the name as on Aadhaar, may contain **only letters**, with a single space, hyphen or apostrophe between letters, and **no part may be Bhanushali, Bhanusali or Bhansali** (the family's own surname is needed, as in the original form) [owner, 6 Dec 2026]; the name as on Aadhaar may contain it, because the card often does ("Ravi-Kumar", "D'Souza"); no numbers, dots or other signs [owner, 6 Dec 2026]. Phones' curly apostrophes are saved as a plain one. The server stores one full name, so the three parts are checked on the form. When a new person is added to a household that already has people, the surname starts as the family head's (§4.4), for every relation, with a note saying so; the person can change it, and it is saved only when they save the form [CONFIRMED by the owner, 6 Dec 2026]. The surname is chosen from a list (Mange, Bhadra, Mav, Gajra, Hurbada, Dama, Kataria) or typed in with "Other" [CONFIRMED, from the original form] |
| Name as on Aadhaar | **Required on the form** [CONFIRMED by the owner, 6 Dec 2026]; **except a child with no card yet, and the middle name** [owner, 24 Dec 2026] | The full name exactly as printed on the person's Aadhaar card, typed in **three boxes like the name above: first name, middle name and last name, first and last required, middle name optional** ("Leave blank if the card has none") [owner, 24 Dec 2026; was all three required, 7 Dec 2026]. For anyone under 18 there is a tick box, **"No Aadhaar card yet"**: ticked, no name is asked or saved, the family and the Verifier see those words, and the name can be added later by editing the child. The date of birth is asked just above, as the tick box depends on the age, with a "Same as the name above" button to copy the name [owner, 7 Dec 2026]. The three parts are saved together as one name. Only the name is asked, never the Aadhaar number. It follows the same rule: letters, with a single space, hyphen or apostrophe between them; never dots. If it contains neither the first name nor the surname, the form shows a gentle reminder to check it, but never blocks saving [owner, 6 Dec 2026]. The first name box must hold the first name only: it cannot contain a space or a surname (the listed ones, or the one chosen or typed). A change to it in an accepted family is a checked detail and waits for a Verifier |
| Relation | Yes | From a fixed list, recorded **once, relative to the person who added them** [owner, 8 Dec 2026]: the form asks "Relation to you". Someone added by the person who created the household (Self), or by an account not linked to a person, is related to Self, as before; someone added by another family member who signs in with their own account (for example Suraj) is related to that member, and is shown as "Son of Suraj". Whom it is to (`RelationTo`) comes from the sign-in, never from the browser, never changes on an edit, and is never recomputed. A person others are related to cannot be removed while they are still in the family [CONFIRMED]. The person marked Self cannot be changed to another relation once anyone else's relation is recorded from them [owner, 10 Dec 2026]; who becomes Self when the head dies or moves out is an open decision. The family head label is shown separately (§4.4). The list also has the relations of the original form: in-laws (father, mother, son, brother, sister), uncle, aunt, nephew, niece, cousin, **cousin brother**, **cousin sister** and guardian [CONFIRMED; cousin brother and cousin sister added by the owner, 21 Dec 2026]. **A relation that says the gender must agree with the gender chosen** (Son, Brother, Father, Uncle, Cousin brother... are male; Daughter, Sister, Mother, Aunt, Cousin sister... are female) [owner, 21 Dec 2026]: the form fills the gender in when the relation is chosen, and both the form and the server refuse a mismatch with "Cousin brother is male, but female is chosen. Please check the relation and the gender." Plain Cousin, Spouse, Guardian and Other say no gender, and the gender "Other" is never refused. Half-brother and half-sister were removed by the owner on 6 Dec 2026; a person already saved with one keeps it |
| Email address | **Required for everyone 18 and over; not asked for anyone under 18** [CONFIRMED by the owner, 22 Nov 2026] | Checked to look like an email address. Family members may share one. A family cannot be sent to the office while an adult has none |
| Gender | Yes | Male / Female / Other. **Never pre-chosen** [owner, 6 Dec 2026]: it starts empty and must be chosen, except that a relation which says the gender (Son, Mother...) sets it, and it can still be changed. The server refuses a person sent without one |
| Date of birth | **Required for everyone** [CONFIRMED by the owner, 6 Dec 2026; was required for adults only] | Needed to decide the family head (§4.4) and the age rules below. A person saved earlier without one is asked for it when next edited, and a family cannot be sent to the office while anyone is missing it |
| Blood group | Optional | Default "Not known". **Never pre-filled** [CONFIRMED] |
| Current level of education | **Required for everyone** [CONFIRMED by the owner, 6 Dec 2026; replaces "Highest education level"] | One list: No schooling, Playgroup or Nursery, Junior KG, Senior KG, 1st Std to 12th Std, Diploma or ITI (1st to 3rd year), Graduation (1st to 5th year), Masters (1st and 2nd year), Professional degree, Doctorate. It is the level the person is at now; someone who is not studying now chooses the last level they studied. It also replaces the student's old "current class or year" box. The exact list is [PROPOSED] until the owner confirms it |
| Faculty / field of study | Optional; asked only from the 11th Std upwards [CONFIRMED by the owner, 6 Dec 2026; replaces the student's "Stream" box] | Science, Commerce, Arts, Engineering, Medical, Law, Management, Computer science or IT, Pharmacy, Education, or **Others**, which opens a box to type it. What is typed is what is kept. The list is [PROPOSED]. People saved before this are asked for the new level when next edited; a student's earlier class or year is carried over where it matches |
| Occupation | **Required for everyone who is not studying** [PROPOSED list; how it is asked changed by the owner, 6 Dec 2026] | Studies and work starts with **"Is this person studying now?" (Yes or No)**. **Yes** saves the occupation as Student (R10) and asks the current level, faculty, school or college, course name (from a diploma up) and the optional student details (no results for Playgroup, Nursery or KG, which have none [owner, 6 Dec 2026]); no occupation, income or status is asked. **No** asks the highest level studied, faculty, then the occupation (Salaried job, Business, Farming, Daily wage or labour, Homemaker, Retired, Not working and the rest; Student is not offered), the yearly income if they earn, and the optional status. **Young children [CONFIRMED by the owner, 6 Dec 2026]:** a child **under 3** by date of birth is not asked anything in Studies and work ("too young for school"); they are saved as No schooling and Not working. A child **under 14** who is not studying is not asked an occupation, and is saved as Not working.. Choosing **Other** opens a box to type the occupation, which is then required [owner, 6 Dec 2026]; screens show what was typed |
| School or college | Required, **only for a Student** | Not shown, and not saved, for anyone else |
| Course name | Required, **only for a Student from a diploma upwards** [changed by the owner, 6 Dec 2026] | For example "B.Com", "B.Tech Civil" or "ITI Electrician". At school the class is the current level of education itself, so no course is asked. The application form asks for the current class again, because it changes every year |
| Yearly income | **Not asked in the family form** [owner, 24 Dec 2026] | Income saved earlier is not shown to anyone, and is cleared when the person is next saved. The scholarship or loan application still asks its own income questions, which eligibility uses (§9) |
| Marital status | Asked for adults only; **required, and never filled in for them** (a spouse starts as Married) | Unmarried, Married, Divorced or Widowed [CONFIRMED, from the original form; required by the owner, 24 Dec 2026] |
| Medical insurance | Yes or No | Only Yes or No: **the policy itself is private and is not asked** (no type, company or scheme, or amount) [owner, 24 Dec 2026; the original form asked them]. Answers saved earlier are not shown to anyone, and are cleared when the person is next saved. **For everyone, babies included, and never pre-answered** [owner, 6 Dec 2026]: it starts unanswered and Yes or No must be chosen. |
| Student details | Optional, **only for a Student** [CONFIRMED, from the original form] | Education board (not for Playgroup, Nursery or KG), last result % (0 to 100), and whether they stay in a hostel away from home (asked from the 7th Std, as on the application form) (the class or year and the stream are now the current level of education and the faculty above) |
| Interests | Optional, for everyone **3 and over** [CONFIRMED, from the original form; not asked under 3, owner 6 Dec 2026] | Hobby or interest, and what they want to become. "Suggestions for Bharapar" was removed by the owner on 6 Dec 2026; an earlier answer is cleared when the person is next saved |
| Membership | **Asked of everyone 18 and over, Yes or No** [owner, 6 Dec 2026; the age is PROPOSED] | At the end of the form: "Is {name} a member of Bharapar Pragati Mandal?". It is the person's own answer; the **Verifier** sees it on the family's page and checks them (R15). A change to it in an accepted family waits for a Verifier. Anyone who answers **Yes to Bharapar Pragati Mandal** is also asked **which department** (required), from the Mandal's departments in the original portal: Accounts, Agricultural Development, Collections, Documentation, Education, Governance, Kutch Work / Development, Medical, Technology, Festival / Sports / Events [owner, 6 Dec 2026]. A member is then asked **"Does {name} hold a position on the Mandal committee?"** (Yes or No), and if Yes the **position** and **term** [owner, 7 Dec 2026]. Positions, from the original portal, with how many may hold each at once: Trustee (6), VP (1), AVP (1), Minister (1), Co-op Team Member (4), Committee Member (no limit). Terms last 3 years; the list is the current term and the three before it, then "Earlier". The **Administrator sets the year the current term started** (Settings, How work moves; 2025 to start, so 2025 to 2028), and the list moves on with it. The limits never stop anyone saving, because each family answers for itself: instead the **Verifier is told** when more people claim a post for a term than it allows. A department or position never gives anyone a role or permission (§2). Every adult is also asked **"Does {name} have a BPM Lifetime membership?"** (Yes or No, required, never pre-chosen) [owner, 7 Dec 2026]: their own answer, shown to the family and the Verifier, and a change to it in an accepted family waits for a Verifier. It does not by itself affect eligibility; Rule 1 is checked from the parent membership years answer on the application (enforced 17 Dec 2026, §9.2). The Bhanu Samaj lifetime member question was **removed by the owner on 7 Dec 2026**; earlier answers are no longer shown and are cleared when the person is next saved |
| Mobile number | **Required for everyone 18 and over; not asked for anyone under 18** [CONFIRMED] | 10 digits. A child's contact is the household's number. If an adult has no phone, they can use **another family member's number** from a pick-list (R56). The same number inside one household is fine; the same number in two households is flagged to the Verifier |

**Home address [CONFIRMED]:** the household's address is entered once, by the person marked Self, together with their own details; that person can change it later by editing themselves. For everyone else the form asks **"Does this person live at the same address?"**, already answered Yes and showing the household's address. If the answer is No, the family gives that person's own address (for example a student away at a hostel). Required parts, for either: house or flat number, street, area, city or village, state (from a list of all states and union territories) and a 6-digit PIN code. The landmark is optional [owner, 17 Dec 2026]. City and state came back from the original form [CONFIRMED]; an address saved before them is asked again, once, the next time it is edited.

**Temporary address [REMOVED by the owner, 6 Dec 2026]:** the form no longer asks for a separate temporary address. Someone who lives somewhere else, even for a while, answers No to "Does this person live at the same address?" and gives that address. Temporary addresses saved earlier are kept and still shown to the Verifier, but cannot be added or edited, and saving a person clears them.

**Not collected [CONFIRMED]:** Aadhaar number (the Verifier sees the uploaded document instead), ration card colour, Mandal member-since year (on hold, R15), business address, "lives in the village", dashboard language, and any life-insurance amount.

**Checks against age and tidying [owner, 6 Dec 2026; the ages are PROPOSED]:** when the date of birth is known, a level the person is too young for is refused: Playgroup or Nursery from 2, Junior KG from 3, Senior KG from 4, the Nth Std from N+4, Diploma or ITI year N from 13+N, Graduation year N from 16+N, Masters year N from 19+N, a professional degree from 18, a doctorate from 21. "Retired" is refused under 35. The life insurance amount is no longer asked at all [owner, 24 Dec 2026]. A child under 3 is not asked the interests. The "Status" question (Dependent, Earning, Studying, Retired) is no longer asked, because the occupation says it; a student is saved as Studying. A surname typed under "Other" is tidied ("mange" and "MANGE" become "Mange"), and one that is really a listed surname becomes that one. "Other Dependent" was removed from the relations, since "Other" covers it; Guardian and Ward stay, because they are opposite relations (your guardian, or someone you are guardian of).

**Member form in four steps [CONFIRMED by the owner, 6 Dec 2026]:** the Add and Edit family member form is shown one short step at a time, with "Step 2 of 4" and four buttons to move between steps. 1 **About them**: relation, gender, names, name as on Aadhaar, date of birth, blood group. 2 **Where they live** (for the person registering the family: **Your family and home**): how many people, the home address, nature of business; for everyone else, whether they live at the home address. 3 **Studies and work**: education, occupation, and the student and income boxes where they apply. 4 **Contact and extras**: mobile and email (adults), marital status, insurance, the parent's consent for a child, and the optional interests. "Next" checks only the current step; saving checks everything and goes back to the first step with a problem. No box was added or removed, and every rule is unchanged.

**Half-filled member form [CONFIRMED by the owner, 6 Dec 2026]:** what is typed in the Add or Edit family member form is saved automatically a moment after the person stops typing, so nothing is lost if the page closes, the phone dies or the sign-in ends. It is kept on the server (not in the browser), one for each person being added or edited, readable only by that household, like the apply form's draft. Opening the form again puts it back, with a note and "Start again". The Family page shows each one with "Carry on" and "Discard"; Discard asks first [owner, 24 Dec 2026]. It is deleted when the person is saved or sent to the office, with the family's data, and 6 months after it was last changed. The parent's consent tick is never kept; it is given each time.

### 4.3 Rules
- **R10 [CONFIRMED]** A person is treated as a **student** if their occupation is **Student**. That is the one place it is decided, and it is what asks for the school or college and what they are studying. The form asks it as "Is this person studying now?"; Yes is saved as the occupation Student [owner, 6 Dec 2026]. Holding a degree does not make someone a student. (Older records that only have a school or college written in are still treated as students until they are edited.)
- **R11 [CONFIRMED]** **Anyone in the household can add, edit or remove household members.** "Anyone" means any signed-in person who belongs to that household. People outside it have no access.
- **R12 [PROPOSED]** A member who has an application in progress cannot be removed. Removal is a soft delete that keeps the history. *(Built: the server refuses to remove someone with an application in progress, and the person who registered the family cannot be removed while others are in it. Finished applications keep the person's name. A true soft delete is not built yet.)*
- **R13 [PROPOSED]** Every detail is marked **self-declared** or **verified** (checked by the office). Verification is done only by staff.
- **R14 [CONFIRMED by the owner, 24 Nov 2026] Yearly check-up** ("Please check your family's details once a year").
  - *In one line:* once a year, before the first application of that year, the family confirms that its details are still correct.
  - *How it works:* the portal shows each person with their class, school or college and job, and asks "Is this still correct?" The family taps **Yes, correct**, or fixes what changed first. Any household member can do it. It takes about a minute.
  - *Why:* the Mandal decides money based on the student's **current** class, school and the family's **current** income. A family that registered two years ago would otherwise be judged on old facts.
  - *Example:* last year Riya was in Class 10 and her father earned ₹30,000 a month. This year she is in Class 11 at a new school and he earns ₹45,000. Without the check-up, her application would be judged on last year's facts.
  - It does not block browsing the portal; it only has to be done before submitting.
  - *When it is due:* **12 months after the last check** (owner, 24 Nov 2026), so each family has its own year; there is no fixed month. Registering, or being accepted by the office, counts as the first check.
  - *Built (24 Nov 2026):* when it is due, the apply form shows each person and asks "Yes, all correct" before the form opens, and the Family Hub shows a reminder. The server refuses to send a new application while it is due (saving the half-filled form still works); correcting a returned application is not held up. Who confirmed it, and when, is kept with the household.
- **R15 [PARTLY ON HOLD: full verification register] Mandal membership** (belonging to the Mandal, **not** being staff). Rule 1 itself is enforced from 17 Dec 2026 using the parent membership years answer on the application (required, at least 2 years, server-checked); the office still checks the membership certificate. Do not build the verification register, a "Verified" mark, or "member since" yet (§0.1).
  - *In one line:* the portal records whether a family is a member of the Mandal and since when, and only the office can confirm it.
  - *What it means:* a **member** is a family that belongs to the Mandal community, like a registered member of a society. It has nothing to do with being a committee member or an approver; those are staff roles (§2). Policy Rule 1 says support goes only to families that have been Mandal members for **at least 2 years**.
  - *How it works:* the family says "we are members" (a claim). A **Verifier** checks the Mandal's own membership register or the family's membership certificate, then marks it **Verified** with the start date. Nobody can tick it themselves.
  - *Why:* the portal cannot know who belongs to the Mandal; only the office register can. Without this, anyone could tick the box and pass Rule 1.
  - *Example:* Ramesh says he has been a member since 2015. The Verifier finds him in the register and records "Member since 2015, verified". Rule 1 then passes automatically on every later application. Nobody re-checks each time.
  - Whose membership counts (the oldest member, either parent, or any member) is [UNDECIDED] (Q18).
- **R55 [CONFIRMED] Register the household, and be accepted, before anything else.**
  - After signing in, a family can use only the Family Hub. It must **register its household**: add themselves (relation "Self") and everyone who lives in the home, then tick "Everyone who lives in my home is listed." Any household member can do this.
  - The household then **waits for the Mandal to accept it**. A **Verifier** looks at who is listed and either **accepts** it or **does not accept** it with a reason the family can read. The Administrator can see the waiting list but does not decide. Nobody decides on their own household.
  - Until it is **accepted**, the family sees and can do nothing else: no Dashboard, no Applications, no applying. The server refuses every such request, not just the screen. A family that is not accepted can fix its list and **send it again**.
  - At **every** application, on the last step, the family ticks the same statement again. The server refuses an application without it.
  - What the portal records: when the household registered and who ticked, and who accepted it or did not, when, and why.
  - **The family sees who verified it [CONFIRMED].** Once a household is accepted, the Family Hub says so ("Your household is verified"), names the Verifier and the date, and the family can open that person's profile, the same profile described in R28: name, role, designation and what they decided for this family (the household, and any applications). No personal contact details. If the household was not accepted, the family sees who reviewed it, with the reason.
  - **[CONFIRMED by the owner, 29 Nov 2026]** Accepting families is its own job, separate from reviewing applications: a **Families** page for the Verifier and the Administrator, with Waiting, Accepted and Not accepted families, and a page for each family. The Verifier sees the family **in full**: the household (address, business, how many live there, consent to the privacy notice), every person's details including occupation, income, education, blood group, insurance, contact details and addresses, the sign-in accounts, the family's applications and its history. An Administrator can look but not decide. Committee and Trustee never see it, nobody sees their own family, and every opening of a family's page is recorded in the activity log. Accepted families stay viewable (read-only). Each accept or send-back is kept in the family's history with the reason. *(This replaces: "Verifiers see names, relations, ages and gender of the people listed; never income or other private details.")* **Accept family** asks "Are you sure?" first, as it cannot be undone [owner, 24 Dec 2026].
  - *Why:* the Mandal needs to know who lives in the village and that a household is real before it can see or ask for anything. A person missing from the household cannot be a student on an application, so people are added when they need the portal.
  - *Not decided yet:* how to find people a family forgot to list, and warnings for a mobile number or a name and date of birth that appears in two households.
- **R55a [CONFIRMED by the owner, 22 Nov 2026] The family says how many people it has, and the list must match.** The number is the **first question on the first person's form** (the person marked Self), before their own details: how many people are in the family, counting themselves and anyone studying or working away from home. To change it later, **Correct the number** on the Family Hub opens a small box with just that number [owner, 26 Dec 2026]. Whenever the number and the people listed differ, the Family Hub points it out ("You said 5 people are in your family, but only 4 are listed"), with **Add family member** and **Correct the number** (a small box with the number, filled in with how many are listed), and shows "4 of 5". If sending fails because they differ, that box opens by itself [owner, 26 Dec 2026]. [Changed by the owner, 22 Nov 2026.] The family cannot be sent to the office until the number is given and matches the list (checked on the server). After the family is accepted, the reminder still shows but blocks nothing. When applying, the "everyone is listed" tick shows how many people are listed.
- **R56 [CONFIRMED] Who is the contact, and how a household is verified.**
  - The **contact** for a household is the person marked "You" (who registered). Notices about an application go to the person who sent it in.
  - A **Verifier** verifies a new household by **phoning** that number and confirming who they are and that everyone in the home is listed. The Verifier sees the adults' mobile numbers (tap to call), the home address, and how many people the family said live in the home next to how many are listed, on the family's page under **Families** (a page of its own, apart from Review); nobody else outside the office sees them. Things worth a second look (an incomplete address, a missing number, a number another family also uses, a different count) are listed at the top. The Verifier accepts the family or sends it back with a reason, and goes back to the Families list, which says what was done ("The family was accepted."); the Verifier opens the next family themselves [CONFIRMED by the owner, 20 Dec 2026; earlier the next family opened straight away, which could leave the Verifier unsure which family was on screen].
  - If the contact does not answer, the Verifier tries another adult listed. If nobody answers the household stays waiting; it is never rejected automatically. The Verifier may choose "Not accepted" with a reason such as "We could not reach you", and the family fixes the number and sends it again. A family may also visit the office.
  - A phone call proves the number works and the person answers, not that they belong to the village; the Verifier uses local knowledge.
- **R16 [PROPOSED]** Because anyone can edit, **every household change is recorded** (who, what, when) and shown to the household under "Recent changes" (§13.3). *(Built 23 Nov 2026: adding, editing and removing a person, the home address, the number of people, and sending the family to the office are written to the activity log with the family's ID; the Family Hub shows who did which, to whom, and when. The old and new values are not kept.)*
- **R73 [CONFIRMED by the owner, 24 Nov 2026] Changes to a verified family wait for a Verifier.**
  - *In one line:* once a family is accepted, a change to what the Verifier checked is sent to the office and applies only if a Verifier accepts it; the family's details stay as verified until then.
  - *What counts:* adding or removing a person; a person's name, relation, date of birth, gender or mobile number; the home address, a person's own address; and the number of people in the family. Class, school, job, income and the rest do not count: they are checked with documents on every application, and the yearly check-up (R14) keeps them current.
  - *How it works:* the family edits as usual. If the edit changes something that counts, **the whole edit** (including anything else changed in it) is sent to the office as one set and nothing changes yet. An edit that changes nothing that counts saves at once. The member form's buttons are **Save changes** and **Don't save and exit** (which leaves the details untouched). One save is one set, even when it saves the home address and the person together.
  - *While it waits:* the family keeps using the whole portal and **can still apply, on its verified details**. Only one set waits at a time: until it is decided, the family cannot send another change that counts, or edit a person (or the address) that is waiting. **A sent change cannot be taken back** by the family. Staff see a note on the family's applications that a change is waiting.
  - *The Verifier:* sees each change, now and wanted, under **Families, Changes**, with the numbers to call, and **accepts** it (it is applied, and shows under "Recent changes" as made by the person who sent it) or **sends it back** with a reason (nothing is applied; the family sees the reason). A Verifier or an Administrator decides [owner, 26 Dec 2026], never for their own household. Verifiers are told by the bell; the family is told of the decision.
  - *Kept:* the values only while the set waits. After a decision only who decided, when and how many changes are kept, in the activity log.
  - *Not covered:* a family still registering or waiting to be accepted; the Verifier checks the whole household then.
- **R19 [CONFIRMED by the owner, 10 Dec 2026]** A person joins a household only when the family has added them and verified their email with a one-time code, and they sign in with that email (§4.1).

### 4.6 Family reference [CONFIRMED by the owner, 6 Dec 2026]
- A family gets a reference like **BPM-NANDA-0001**, given **once, when a Verifier accepts the family**, and **never changed**.
- BPM is fixed. NANDA is the surname of the family head (§4.4) at that moment: the last word of the head's name, in capitals, letters and digits only. 0001 counts the families of that surname, in order of acceptance, and restarts for each surname. There is no year in it. The date they joined (the day of acceptance) is saved with the family as its own date.
- A number is never reused. A later correction of a surname does not change the reference.
- The family ID stays what the server uses to find and protect a family; the reference is a label to quote, shown to the family, the Verifier and the Administrator, and searchable on the Families page.
- Families accepted before this was built got a reference in order of acceptance (`npm run backfill:refs`).
- The surname is personal data, so the reference is never put in web addresses or logs.
- The year is shown **beside** the reference, never inside it [owner, 7 Dec 2026]: the Family Hub shows "Details confirmed for 2027" (the year of the last yearly check-up, R14), and the Verifier's family page shows the joining date and "Last confirmed". The reference itself never changes.

### 4.4 Family head [CONFIRMED]
- **H1 [CONFIRMED]** The family head is decided by **age**: the oldest member of the household.
- **H2 [PROPOSED]** "Oldest" means the earliest date of birth among adults (18 and over). It is recalculated automatically whenever members are added, edited or removed.
- **H3 [PROPOSED]** Until dates of birth are entered, the person who created the household is shown as the head.
- **H4 [PROPOSED]** The head is a label only. It has no extra powers, because anyone can edit and apply. It is used to show "Family head: …", for letters addressed to the household, and for the household's membership (subject to Q18).
- **H5 [PROPOSED]** The head does not need a login. A grandfather with no Google account can still be the head.

### 4.7 Families entered by a Registration helper [CONFIRMED by the owner, 25 Dec 2026]

Some families cannot register themselves. A **Registration helper** sits with them, in person or on the phone, and enters the family for them.

- **The role:** granted and removed only by an Administrator, like every role (§2.3), and only to someone whose own family is accepted. It is **not a staff role**: no work queue, no applications, no Families page, no Team chat, no Overview, no Admin.
- **What the helper does:** starts a new family and fills in the same household screens a family uses (home address, number of people, each person). Every rule is the same as for a family (§4.1 to §4.3), including an email for every adult. **The email codes are optional for a helper** [owner, 26 Dec 2026, replacing "a verified email for every adult" of 25 Dec]: the helper may send the family with the emails still "not verified", after reading each one back to the family; the Verifier's phone call checks the family. A code can still be used if the person has their email open. **Still to build before families are allowed to sign in:** when someone signs in with Google using an email listed (not verified) in a helper-entered family, they are offered "Join my family", and joining marks the email verified, as Google has proved it is theirs.
- **Whose family it is:** always the family's own. It is named after its head (the person marked Self) everywhere the office sees it, never after the helper; the helper is shown separately as "Entered for the family by" [owner, 26 Dec 2026].
- **Sending it to the Verifier:** the helper may send the family to the Verifier [owner, 25 Dec 2026], after ticking that **the family agreed and gave these details**, as well as the usual "everyone is listed" and privacy notice boxes. The consent is recorded with the helper's name, the date and that it was given through a helper. The same for a child's parent or guardian. The Verifier accepts or declines it as usual, and sees that a helper entered it.
- **The family takes over:** when the head of the family (or any adult whose email was verified) first signs in with Google, they see "[helper] has added you to your family" and tap **Join my family** (§4.1). From then on the family manages its own account.
- **How long the helper can work on it:** only on families they entered, and only until someone in the family has signed in and joined, or the Verifier has accepted the family. After that, only the family (and the office, as usual) can change it. A change made on a screen that still shows a family the helper no longer has open (it was accepted or taken over, or another tab opened a different family) is refused with "Nothing was saved. Please reload the page", so it never lands in the wrong family [26 Dec 2026, found in testing].
- **What the helper never does:** see or change any family they did not enter, start or see applications, download a family's data, send privacy requests for it, or accept or decline families. Everything they do is recorded in the activity log in their own name.
- **A list for the Administrator** [owner, 26 Dec 2026]: Admin → Downloads has "Families entered by Registration helpers", one row per family, for Excel: family ID, reference, the head's name, how many people, status (being entered, waiting, accepted, not accepted), which helper entered it and when, when it was sent and decided, whether the family has signed in, and whether it is closed. A status filter. No phone numbers, emails, addresses or incomes. Each download is recorded in the activity log. The helper does not get this download.
- **Families to phone** [owner, 26 Dec 2026]: a family the helper entered that nobody in it has signed in to **14 days** after it was entered (and not closed) is marked in the helper's list ("Not signed in yet, … days after you entered it. Phone them…"), which can show those alone; the Administrator's download has the same filter and a "Days since entered" column. It is only a reminder: nothing is closed or deleted.
- **No limit on how many families** a helper may enter. The usual limits still apply: saves per minute per person, email codes per family and per email each day, and refused numbers or emails per day.
- Open: whether a family with no email and no Google account at all may be entered (they could never take over); not allowed for now [owner, 25 Dec 2026].

### 4.8 Moving to another family [CONFIRMED by the owner, 25 Dec 2026]

A person already in one family (for example a daughter who marries, or someone registered alone) moves to another family. The rule is built so that **nobody can find out who is registered** by typing emails.

- **The new family adds them as anyone else**, with their email. It is saved, not yet verified, with the same words as for any email (§4.1).
- **The code email decides.** Every code email says the same thing to everyone: giving the code lets the family add you; if you are already in a family on Bharapar SETU, it asks the Mandal office to move you to theirs, and the office checks it first. Only the owner of the mailbox reads it, so only they decide.
- **When the right code is typed** and the person's email is verified in another family, a **move waits for a Verifier**. The new family sees: "The code is right. This person is already registered with the Mandal, so the office will check the move and let you know." (By then the person has read the code to them, so this tells them nothing they did not know.) The person shows "waiting for the Mandal office" and cannot be verified another way meanwhile.
- **The Verifier** sees, on the Families page under **Moves**, the person, the family they leave and the family they join (by reference, with each family's status), who asked and when. They call if needed, then:
  - **Accept the move:** the person's entry leaves the old family; the email becomes the new family's and is verified there; a sign-in of theirs leaves the old family at once and the person joins the new one with one tap ("Join my family", §4.1). Both families are told: the old family only that the person moved to another family, **never where**; the new family that the move was accepted.
  - **Do not accept**, with a reason the family that asked sees. Nothing changes in either family.
- **The usual checks still apply:** a person with an application in progress, or the person others in their old family are recorded from (Self while others remain), cannot leave yet; the Verifier is told why and the move waits.
- **A family left with nobody in it** after a move is **closed and kept** for its records ("Everyone moved to another family"), as the law may require some records to be kept (paid applications). Nobody signs in to it or applies from it. Deleting it is a data request (§13.4) for an Administrator. It keeps the status it had, but leaves the Verifier's Waiting and Accepted lists and their counts, and shows on its own **Closed** tab on the Families page [owner, 25 Dec 2026].
- A Verifier or an Administrator decides a move [owner, 26 Dec 2026], never one that involves their own family (R25).
- Later, not built yet: a "Move person" action for the Verifier, for people who cannot sign in or read a code.

### 4.5 Family verification [PROPOSED]

**Principle:** don't verify everyone up front, as that is too heavy for volunteers. Verify **what money depends on, at the moment it matters.**

| What is checked | By whom | When | How |
|---|---|---|---|
| Who is in the household | The family (self-declared) | Registration | Entered by members |
| Someone joining | The family adds them and verifies their email | Before they join | One-time code to their email, typed in by the family (R19) |
| Mandal membership and since when | Verifier | First application, then each year | Against the Mandal's register or certificate (R15) |
| The student really belongs to the household | Verifier | Document check | Student's or parents' Aadhaar and school records show matching names |
| The same student claimed twice | System flags, Verifier decides | When added, and on every approval and payment | The same date of birth with the same full name, Aadhaar name, or first name and surname in another household (§4.1), or another application (R17); held until the Verifier clears it |

Once a household is verified, it stays verified, and **its verified details stay in use**. A later change to what the Verifier checked is not applied until a Verifier accepts it (**R73**).

**Corrections by the Verifier** [CONFIRMED by the owner, 16 Dec 2026]. While a family waits to be accepted, the Verifier may correct a person's details on the call instead of sending the family back:
- **Small mistakes, with no reason needed:** the spelling of the name and of the name as on Aadhaar, gender and blood group.
- **The date of birth, relation and mobile number only with a reason**, chosen from: "Checked on the Aadhaar card", "Checked on another document", "Confirmed with the family on the call". Anything the Verifier cannot back up goes back to the family, as before.
- **Email is never corrected by the office:** it needs its owner's code (§4.1).
- **The same checks as the family's own form:** the name rules, the name as on Aadhaar cannot be removed, the age against the level of education and occupation, someone already in the family, Self, and the mobile number rules. A correction that would make a child an adult, or the other way round, goes back to the family.
- **The family is told every time**, in the bell and in Recent changes, with the old and new values and the reason: "The office corrected Hetal's date of birth from 3 Apr 2005 to 4 Apr 2005 (checked on the Aadhaar card)". If it is wrong, they call the office.
- The old and new values are kept with the family and deleted with its data; the activity log keeps who, when, which details and the reason, never the values.
- After a correction to a name, name as on Aadhaar or date of birth, any "same person" decision about that person is cleared, so the Verifier looks again (§4.1).
- **The household's details too** (owner, 16 Dec 2026): the house, street, area and landmark of the home address with no reason; the city, state, PIN code, business or work, business address and the number of people in the family only with a reason, chosen from: "Checked on the ration card", "Checked on another document", "Confirmed with the family on the call". The same checks as the family's own address form; the family is told the same way ("The office corrected your family's details").
- Never on the Verifier's own family, and only while the family is waiting; an accepted family's changes go through R73.
- Open (for later, once there is more than one Verifier): the Verifier who corrected a family should not also accept it.

**Why this is enough:** the risk of "anyone can edit" is someone adding a stranger as a "son" to claim money. The safeguards are joining only with an email the family has verified, the change record (R16), verification at document check, and the lock on removing people with open applications (R12).

---

## 5. Applications

### 5.1 Who can apply
- **R1 [CONFIRMED]** Any registered student or family member can apply, subject to the Mandal's eligibility rules (§9).
- **R2 [RETIRED]** Application window. Replaced by R18.
- **R3 [CONFIRMED]** **Any member of the household can create and submit an application.** Being the family head is not required.
- **R4 [RETIRED]** One active application per student per category per year. Replaced by R18 and R17.
- **R17 [PROPOSED; the household part CONFIRMED by the owner, 10 Dec 2026]** If the same student already has an active application in the same category and year, show a **warning** and tell the Verifier. It does **not** block submission. A student who may be the same person as someone in another household is held: no approval or payment until the Verifier marks them not the same person (§4.1). *(Built 23 Nov 2026: "still going" means submitted, in review, returned for corrections, or approved and not yet paid. The family sees the warning when applying; the Verifier sees the other application numbers on the review page.)*
- **R18 [CONFIRMED]** **Applications can be submitted at any time of year, with no limit on how many.**
- **R18a [CONFIRMED by the owner, 23 Dec 2026]** **Scholarship and loan applications can be closed.** They are **closed until an Administrator opens them** (Admin → How work moves), so at launch on 27 Dec 2026 the portal is for family registration only. While closed, nobody can start, send or change an application, check eligibility, or act on one as staff; what is already there can still be read. Families are told that applications will open later. Family registration and everything else work as usual. Each change of the switch is recorded.
- **R75 [CONFIRMED by the owner, 17 Dec 2026]** **Already given this year.** The rulebook's limits are per academic year, but each application is worked out on its own. So the committee, the Trustee / Treasurer and the Administrator see, on each application, what the same student has already been given in the same academic year for the same kind of support (approved or paid), and how much is left under the policy: "Already given to Riya this year: ₹30,000 (APP-26-0004). Left under the policy: ₹0." It is a warning; they still decide (R18, R41). The Verifier does not see amounts, as now.

### 5.2 Categories

| Category | Status |
|---|---|
| Education scholarship (grant) | [CONFIRMED] in scope |
| Education loan | [CONFIRMED] in scope |
| Medical support | [UNDECIDED], not built |
| General welfare | [UNDECIDED], not built |

### 5.3 Applying (guided form) [PROPOSED]
1. Choose the student from the household.
2. Course details: education level, stream, standard or year, institution, course name, education board, how many years the course lasts (not for school), last result %, ATKT (yes/no), and special achievements or awards (optional).
3. Expenses: total expenses, school fees/bus/uniform (and tuition for Std 9–12) for school levels, the tuition fees part of the total (optional), parent's own contribution (also for PG), other scholarships received, hostel (whether away, months, and actual monthly cost), whether fees are already paid and the date (Rule 4), and confirmation the term is current or coming. For a scholarship: "How will this scholarship help?" (required).
4. Family income: father, mother and other monthly income, the father's and mother's occupation, and how many years the parent has been a member of Bharapar Pragati Mandal (required, at least 2 — Rule 1); metro city (yes/no); for special-case questions, whether the family owns a four-wheeler, owns a house/immovable property in the city, or carries on large-scale farming (yes/no each). For a loan: number of dependents and brothers or sisters also in college (optional). Course details also include the last three years' result percentages (needed for an enhanced grant).

The extra questions in steps 2 to 4 came back from the original form [CONFIRMED by the owner, 22 Nov 2026]. They are saved with the application. Like the income, the parents' occupations are never shown to staff. The committee, Trustee and Administrator see the other new answers on the review screen (board, stream, course length, result status, tuition fees, achievements, the reason, dependents, siblings, and membership years, which are the family's declaration and are checked by the office against the membership certificate); the student's mobile number is not shown to staff either. The Verifier sees none of them [CONFIRMED by the owner, 22 Nov 2026].
5. **Instant eligibility result:** eligible or not, maximum amount, the rules applied, warnings, and the document checklist (§9).
6. Upload the documents.
7. Review and submit. An acknowledgement with a reference number is issued.

**The amount [CONFIRMED by the owner, 23 Nov 2026].** For a **scholarship** the family does **not** name an amount. It asks for the **costs still to be covered** (total costs, less the family's own contribution and other scholarships, plus any hostel allowance), which the portal works out and shows, and the committee decides how much to give, never more than that. A reason is needed when it gives less. For a **loan** the family says **how much it wants to borrow**, up to the costs still to be covered, because a loan is paid back.

The applicant can save a **draft** at any step. **[CONFIRMED by the owner, 23 Nov 2026]** The draft is kept on the server (not in the browser), one per family, readable only by that household. It is deleted when the application is sent, when the family starts over, and automatically **6 months after it was last changed** (see P6). The **applicant** is the person who submits; the **student** is the person the support is for. They can be the same person.

### 5.4 Editing and locking
- **R5 [CONFIRMED]** Once submitted, an application is **locked**. The applicant cannot edit it.
- **R6 [CONFIRMED]** Authorised staff can **return it for corrections** with a written note. The applicant can then edit and resubmit.
- **R7 [PROPOSED]** Only the fields or documents named in the return note need changing, but the applicant may edit any field while it is returned. *(Built so far: while returned, the family can change the documents and send the application in again. Editing the other answers is not built yet.)*
- **R8 [PROPOSED]** Every submission is stored as a version, so staff can see what changed between submissions. *(Built 23 Nov 2026, in a simpler form: the version last sent in is kept when the family starts correcting a returned application, and staff see "What the family changed", limited to what their role may see. It is replaced when the application is sent back again.)*
- **R9 [PROPOSED]** The applicant can **withdraw** an application at any point before a decision. A withdrawn application cannot be reopened; a new one must be created. For a loan offer, the applicant declines it instead (R26). *(Built: a family can withdraw an application that is submitted, in review or returned, with an optional reason. A decided application cannot be withdrawn.)*

---

## 6. Application lifecycle

### 6.1 Statuses [PROPOSED]

| Status | Meaning | Applicant can edit? | Who acts next |
|---|---|---|---|
| **Draft** | Being filled in | Yes | Applicant |
| **Submitted** | Waiting for document check | No | Verifier |
| **Document check** | Verifier is checking | No | Verifier |
| **Returned for corrections** | Sent back with a note | Yes | Applicant |
| **Committee review** | Committee evaluating | No | Committee |
| **Awaiting final approval** | Needs trustee approval *(only if §8 requires it)* | No | Trustee / Treasurer |
| **Offer made** *(loans only)* | Decided; the applicant must accept or decline the offered amount and terms | No | Applicant |
| **Approved** | Amount sanctioned. For a scholarship: on decision. For a loan: after the applicant accepts | No | Trustee / Treasurer |
| **Not approved** | Rejected, with reason | No | (final) |
| **Offer declined** | Applicant declined the loan offer | No | (final) |
| **Paid** | Payment recorded | No | (none, or loan repayment) |
| **Closed** | Fully complete (grant paid, or loan repaid) | No | (final) |
| **Withdrawn** | Withdrawn by the applicant | No | (final) |

### 6.2 Flow

```
Draft ──submit──▶ Submitted ──▶ Document check ──▶ Committee review ──▶ [Awaiting final approval]
                     ▲               │                    │                        │
                     │               ▼                    ▼                        ▼
                     └──resubmit── Returned for corrections ◀──────────────────────┘

Committee review / Final approval ──▶ Not approved

Scholarship:  decision ──▶ Approved ──▶ Paid ──▶ Closed
Loan:         decision ──▶ Offer made ──accept──▶ Approved ──▶ Paid ──▶ Closed
                                       └─decline─▶ Offer declined

(Any status before a decision) ──withdraw──▶ Withdrawn
```

### 6.3 Stages shown to families [CONFIRMED layout]
Families see four simple stages. **The layout is confirmed. The remaining stage details will be confirmed later [UNDECIDED].**

| Stage shown | Statuses inside it | Owner |
|---|---|---|
| 1. Document check | Submitted, Document check, Returned | Verifier |
| 2. Committee review | Committee review | Committee |
| 3. Financial approval | Awaiting final approval, Offer made, Approved | Committee / Trustee *(see §8)* |
| 4. Disbursement | Paid, Closed | Trustee / Treasurer |

> The website and the server both use these four names (23 Nov 2026). While an application is with staff, its status reads "Submitted" at Document check, "Committee review" at step 2 and "Awaiting final approval" at step 3.

### 6.4 Transition rules
- **R20 [CONFIRMED]** Only staff can move an application between statuses. The exceptions are submit, resubmit, withdraw, and accept/decline a loan offer, which only the applicant does.
- **R21 [PROPOSED]** Every transition records who, when, the old status, the new status and a comment.
- **R22 [PROPOSED]** "Returned for corrections" and "Not approved" **require** a written reason that the applicant can see. Staff may also add **internal notes** that the applicant cannot see.
- **R23 [CONFIRMED, owner, 19 Dec 2026]** A returned application, when sent in again, goes back to **Document check** if the family added a document or changed an answer, so the Verifier checks the documents and the Committee looks at the figures again. If the family only explained or answered, it goes straight back to the stage that sent it back. *(Earlier: always Document check, PROPOSED.)*
- **R24 [PROPOSED]** Any staff stage (document check, committee, trustee) can return an application for corrections.
- **R26 [ON HOLD]** *Do not build yet (§0.1).* **Loan offers.** The amount decided may be lower than the amount requested. The applicant then sees the requested amount, the offered amount, the reason and the repayment terms (Rule 16), and can **accept or decline**.
  - Nothing is paid until the offer is accepted.
  - Declining ends the application as "Offer declined".
  - **How long an offer stays open** before it lapses is [UNDECIDED] (Q19). Suggestion: 30 days, with a reminder after 15. A lapsed offer ends as "Offer declined", and the family can ask the committee to offer again.
  - While an offer is open, its amount counts as committed in the budget (R33).
  - **Reduced scholarships** [UNDECIDED] (Q19). Suggestion: no acceptance step. A scholarship is a gift with nothing to repay, so the family is simply told the amount and the reason.

---

## 7. Review work (staff side)

### 7.1 Work queue [CONFIRMED layout]
- Each staff member sees a queue of applications waiting at **their** stage, oldest first, with overdue ones highlighted.
- Filters: academic year, category, education level, status, overdue.
- Opening an application shows what that role needs (§7.1.1), plus the history.

### 7.1.1 What each role sees [UNDECIDED, to confirm]
- **R27 [CONFIRMED]** Nobody should be overwhelmed. Each role gets a **short summary card** by default. More detail opens only on request, and opening sensitive documents is logged (P4).

The table below is a **starting suggestion** for the Mandal to adjust:

| Role | Sees on the card | Opens on request (logged) | Does not see |
|---|---|---|---|
| Verifier | Student, category, level, amount requested, date submitted, days waiting, document checklist, membership status | Uploaded documents (including Aadhaar and income certificate) | Bank details |
| Committee | Student, course, institution, last result %, amount requested, eligibility result (limit, special case yes/no), verifier's note | Marksheets, fee documents, income certificate | Aadhaar numbers, bank details, blood group, medical insurance |
| Trustee / Treasurer | **At approval:** student, category, amount requested and recommended, committee note, exception flag, budget remaining. **At payment:** payee name, approved amount, payment method, bank details, reference | The full application, read-only | At the payment stage: income, marks, notes, household details |

### 7.1.2 Who works on an application [CONFIRMED by the owner, 15 Nov 2026]
Staff are busy volunteers, and two people must never work on the same application at the same time. So each application is **held by one person at a time** at its stage.
- **R68 [CONFIRMED]** **Take it, then it's yours.** A staff member of the stage's role chooses an application from the shared list, opens it and takes it ("Take this application"). There is no automatic "take the next one": staff choose what they work on (owner, 24 Nov 2026). Only the holder can check its documents, decide, or record a payment. Everyone else on the staff can still read it; a second opinion is asked for in the Team chat (R64). The holder keeps the application.
- **R69 [CONFIRMED]** **Nobody takes an application from someone else.** It leaves its holder only when: (a) the holder hands it back to the shared list, or passes it to a named colleague of the same role; (b) it goes back to the list on its own after a number of quiet days, and the holder gets an email the day before; or (c) the Administrator reassigns it, for example when someone is away, with a written reason.
- **R70 [CONFIRMED]** When an application moves to another stage, is sent back to the family, or is closed, nobody holds it any more. If the next stage is for the same role (Trustee approval, then payment), the same person keeps it.
- **R71 [CONFIRMED]** The server enforces all of this. Staff never take or receive an application from their own household (R25). Every take, hand-back, pass, automatic release and reassignment is recorded in the audit log.
- **R72 [PROPOSED, a setting]** **Quiet days before release:** 3. **Most one person may hold at once:** 5. Both are settings the Administrator can change (Q27, Q28). Working on an application (checking a document, deciding, recording a payment, or writing in its discussion) resets the quiet days. The Administrator may reassign past the limit.
- **Still to decide [UNDECIDED]:** whether the Committee decides as one member or needs more than one to agree (Q29). Until then, one Committee member decides, as today.

### 7.2 Actions per stage [PROPOSED]

| Stage | Actions |
|---|---|
| Document check | Mark each document verified or rejected, verify household and membership, **pass to committee**, **return for corrections** |
| Committee review | Set the amount, add notes, **approve** / **recommend to trustee** / **reject** / **return**. For a loan, approving **makes the offer** (R26) |
| Final approval | **Approve** (may change the amount, with a reason) / **reject** / **return** |
| Disbursement | Record the payment (date, amount, method, reference, paid to) |

### 7.2.1 Staff discussion [REMOVED by the owner, 24 Nov 2026]
There is no longer a discussion thread on each application (R57–R61 are withdrawn). Staff use the Team chat (§7.2.2) instead, pointing to an application with `#APP-…` when they need a colleague's view. Messages written before this stay stored and are still removed when a family's data is erased (P12), but they are no longer shown anywhere.

### 7.2.2 Team chat [CONFIRMED by the owner, details decided by the builder]
A place where all staff (Verifier, Committee, Trustee and Administrator) talk to each other about the work in general. The case thread (§7.2.1) stays for talk about one application.
- **R62 [CONFIRMED]** There is one **Team** chat for all staff, in its own **Team** tab. It has a list of the team: name, role and designation (set by an Administrator). The list never shows personal phone, email, address or photo. Families never see the chat or the list.
- **R63 [CONFIRMED]** A message can **mention** colleagues (`@Name`). A mentioned person sees a highlighted message and a badge on the Team tab. Only staff can be mentioned.
- **R64 [CONFIRMED]** A message can point to an application (`#APP-26-0008`). Only the applicant's name and the stage are shown, and only to a staff member who may open that application (never their own household's). Opening it follows the normal rules. Do not paste family details into the chat.
- **R65 [PROPOSED]** All staff including the Administrator can write. **No private one-to-one messages for now** (owner decided, 15 Nov 2026), so everything stays on the record. Messages are plain text up to 1,000 characters, no attachments, cannot be edited or deleted, and are kept. The same income warning as R60 is shown. Posting is recorded in the audit log without the text. Mandal to confirm, especially private messages and how long messages are kept.

- **R66 [PROPOSED]** **Reporting a message.** Any staff member can report a message written by someone else because it contains private details. Only an Administrator sees how many reports a message has, and can **hide** it. A hidden message shows "Removed by an administrator because it contained private details" and its text is no longer sent to anyone. The original is kept for the record, not shown. Reporting and hiding are recorded in the audit log without the text. This is the only exception to R65 (messages cannot be deleted). Mandal to confirm.
- **R67 [PROPOSED]** **Alerts for a mention.** A staff member who is mentioned in the Team chat gets an email saying who mentioned them and that they should open the Team tab. The email never contains the message. At most one such email is sent to a person every 15 minutes. If their account has no email, or email is not set up, only the badge is shown. Phone (push) alerts are not built; they come with the notification phase (§12).
- **R67a [CONFIRMED by the owner, 22 Nov 2026]** **Replies.** Any staff member can reply to any message, their own included. The reply shows a short quote of the message it answers, and choosing the quote jumps to it. The person being answered is told as if mentioned (R67). A removed message (R66) cannot be answered and is never quoted. An application in a message (R64) shows as a link with the student's name, its number and its stage.
- The chat shows the latest 100 messages, an older set of 50 on request ("Load earlier messages"), and refreshes by fetching only what is new.
- **R74 [CONFIRMED by the owner, 16 Dec 2026]** **Who is around.** The Team list shows each staff member as **Online now** (used the portal in the last 5 minutes, with a green dot and the words), **Active today**, **Active yesterday**, **Active 3 days ago**, or **Not active yet**, counting days in India. Only staff see it, in the Team list; families never do, and nothing is recorded about families. Exact times are never shown or sent to anyone: the server keeps only the latest time each staff member used the portal, updated at most once a minute, never a history. It cannot be hidden for now, as the team is small. Staff are told in the privacy notice.
  - **Busy or Away, set by the person [CONFIRMED by the owner, 20 Dec 2026].** Shown the way chat apps show presence: a small **badge on each staff member's picture**, with its own shape as well as colour, so it never relies on colour alone: **Available** (online now) a green tick, **Busy** a red minus, **Away** an amber clock, not online grey with no mark; the words always come with it. A staff member sets their own status only from the **menu on their picture in the top bar** (Available, Busy, Away, then Settings and Sign out): **Busy** for 1, 2 or 4 hours or the rest of today, or **Away** until tomorrow, for 3 days, for a week, or until a chosen day up to a month ahead (picked from a list in the same menu). Every status ends on its own; choosing Available ends it early. Nobody else, the Administrator included, sets it. It shows on the badge in the top bar and the Team list (with the words, "Busy until 4:30 pm", "Away until 24 Dec"), next to the name when passing an application to a colleague, as a hint when mentioning someone, and on the Administrator's page for that person. Settings shows no status (owner, 20 Dec 2026). It **changes no rule**: mentions still email, applications held stay held (R69), and work can still be passed to them. No free-text note. Only the status and when it ends are kept, removed once it ends, never a history; families never see it, and their own button in the top bar stays a plain link to Settings.

### 7.3 Conflict of interest
- **R25 [PROPOSED]** No staff member can act on an application from their own household. Such applications are hidden from their queue, and the action is blocked on the server.

### 7.4 Seeing who approved [CONFIRMED principle, content UNDECIDED]
- **R28 [CONFIRMED]** The applicant can view the **profile of each person who decided on their application**, and sees who approved it.
- **What the profile shows [CONFIRMED]:** the person's name, their role in the portal, their designation in the Mandal (set by an Administrator, for example "Vice President, Education Committee"), and what they decided for **this family's** applications (what, at which stage, when, the amount, and the reason when it was sent back or not approved).
- **What it never shows:** personal phone, email, home address or photo. Questions go to the Mandal office. A family can open only the profile of someone who acted on one of its own applications; there is no staff directory.
- **Which people are shown [CONFIRMED]:** every person who acted (the Verifier, the Committee member and the Trustee / Treasurer), each with what they did, and an "Approved by …" line on the application once it is decided. The notes staff make when approving stay inside the office.

---

## 8. Approval authority (who has the final say on amounts) [UNDECIDED]

Waiting on the Mandal's policy; to be discussed later. Options:

| Option | Rule |
|---|---|
| A | Committee recommends, trustee approves every amount |
| B | Committee approves; treasurer only records and releases payment |
| C | Committee approves amounts up to a set limit; larger amounts also need trustee approval |

**Build guidance:** build approval as a **configurable threshold**:
- Option A = limit of ₹0.
- Option B = no limit.
- Option C = a set amount.

Until the Mandal decides, the threshold is a setting that only an Administrator can change, and it has **no default business value**. Every amount above the threshold goes to "Awaiting final approval".

Related, also [UNDECIDED]:
- The threshold amount, and whether it differs for grants and loans.
- Whether special cases (loan converted to scholarship, extra grants, policy exceptions) always need trustee approval.
- Whether one trustee or two must approve very large amounts.
- Who covers when an approver is unavailable or has a conflict.

**Fixed regardless of the option chosen** [PROPOSED]:
- When the committee approves on its own (Option B, or below the limit in Option C), the Trustee / Treasurer only records and releases payment.
- An approved amount can never exceed the eligibility maximum (§9) unless it is recorded as an exception with a reason, and an exception always needs trustee approval.

---

## 9. Eligibility rulebook

### 9.1 Source
The rules below come from the **Bharapar Policy 2023-24** as currently encoded in `backend/routes/eligibility.js`. They are tagged **[PROPOSED]** until the Mandal confirms the policy for the current academic year.

- **R40 [PROPOSED]** The rulebook is versioned per academic year. Values (limits, percentages, document lists) are settings changed by an Administrator, not hard-coded.
- **R41 [PROPOSED]** The eligibility result is **guidance**. Staff make the decision. The result shown at submission is stored with the application.

### 9.2 Membership and income rules

| Rule | Policy | Effect |
|---|---|---|
| Rule 1 | Parent must be a Mandal member for ≥ 2 years | **Enforced 17 Dec 2026 [owner]:** the parent membership years answer is required and must be at least 2; the form and the server refuse missing or less than 2 years. The office still checks the membership certificate (full R15 verification register remains on hold) |
| Rule 14 | Special case: monthly income below ₹75,000 (metro) or below ₹50,000 (other), **and** the family does not own a four-wheeler **or** does not own a house/immovable property in the city **or** does not carry on large-scale farming | Enhanced limits. In a special case, the Education Committee **may** let the family off the parent's 25% share, in any city (the policy document does not limit the waiver to outside the big cities, unlike the rulebook; flagged for owner confirmation): the form warns instead of refusing, and the committee decides [owner, 16 Dec 2026: follow the rulebook; boundaries, strict "below", and three property/farming conditions follow the policy document, 17 Dec 2026] |
| Rule 15 | Annual income > ₹20 lakh | Expenses ≤ ₹5 lakh: not eligible for a scholarship; a loan may be granted and is worked out as usual, at any study level. Expenses > ₹5 lakh: may still apply for a scholarship, the committee decides; the amount is worked out as usual with a note saying so [fixed 17 Dec 2026 to follow the rulebook; loan choice on the form only for PG/professional or this Rule 15 case, 17 Dec 2026] |
| Rule 4 | No application after 15 days of fee payment; only the current or a coming term/semester, never a past one | The form asks whether the fees are already paid, the date, and asks the family to confirm the term is current or coming. The server refuses a late or past-term application. Applying before payment is allowed. The 15 days count to the day the application was **first sent**, so a family that applied in time can still correct it after the office sends it back, however long the review took [owner, 19 Dec 2026] |
| Rule 5 | Application preferably before fee payment; pay the school/college directly where possible | Shown as guidance in the form. Who is paid stays free text (R51) |

### 9.3 Grant limits per academic year

| Level | Maximum | Enhanced |
|---|---|---|
| Std 1–8 | ₹20,000, only school fees, bus and uniform (counted from the school-costs answer, 17 Dec 2026) | — |
| Std 9–12 | ₹30,000, only school fees, bus, uniform and private tuition | ₹75,000 for Std 10 to 12 if the last three years' results are each above 80% **and** special case (Rule 7A(iv), policy document, 17 Dec 2026; "above" is strict). Std 9 stays eligible for the base grant only |
| Diploma / ITI / vocational, any subject | ₹50,000 | ₹75,000 if special case and last three years' results each above 80% (Rule 7B(iii); the policy document's stream split is treated as applying to graduation, as in the rulebook) [consistency decision, 17 Dec 2026] |
| Graduation: Commerce / Arts / Law / Management | ₹50,000 | +50% if special case and last three years' results each above 80% (Rule 7B(iii), policy document, 17 Dec 2026) |
| Graduation: Science / Engineering / Medical / IT / Architecture / Design | ₹1,00,000 | +50% if special case and last three years' results each above 80%, so ₹1,50,000. The rulebook's table and Rule 7B(iii) say ₹1,50,000; its Example 2 says the limit stays at ₹1,00,000, which is taken to be a mistake in the example |
| PG / Professional | **Loan only**, max ₹2,00,000 (Rule 7C), parent contributes at least 25% | Loan may convert, in whole or part, to a scholarship if special case and last result above 80% — formal committee decision (Rule 7D) |

### 9.4 Calculation rules
- **Rule 11:** other scholarships and amounts from any other institute, trust, school, college or seva samaj are deducted. Net expenses = total expenses (for school levels, the school fees/bus/uniform/tuition actually counted) − parent's contribution − other scholarships/amounts.
- **Rule 7B(i):** for Diploma / Graduation / PG, the parent must contribute at least 25% of **total educational expenses** (including expenses not counted for the scholarship; rounded up to the nearest rupee) from own funds [policy document, 17 Dec 2026; previously net of other scholarships per the rulebook]. In a special case (in any city, per the policy document; the rulebook says outside the big cities only — flagged for confirmation) the form warns instead of refusing, because the committee may waive it (Rule 14) [owner, 16 Dec 2026: follow the rulebook].
- **Rule 8:** the parent's contribution must come from their own funds, not from other scholarships or community funds (shown as a warning; the parent contribution declaration is on the document list).
- **Rule 7A(iii):** hostel allowance of up to ₹1,500 per month, or the actual monthly hostel/accommodation cost if lower, for students in Std 7 and above who study away from home. It is added on top of the grant. The receipt is required when it applies.
- **Rule 7B(iv):** ATKT promotion at Diploma / Graduation: the committee *may* reject. Shown as a warning, not an automatic rejection; the family must disclose it.
- **Eligible amount** = the lowest of: net expenses, the policy limit, and the amount requested. The hostel allowance is then added, and the total is capped at the amount requested. *(For a scholarship the amount requested is the costs still to be covered, §5.3, so the cap is the family's own costs.)* The policy example's "amount applied for" is not collected for scholarships (owner, 23 Nov 2026); it applies to loans.
- **Refund (policy document):** if the student does not complete the term/academic year, the scholarship for the full course is refundable within one month, except for health or other genuine reasons; the Education Committee's decision is binding. Shown to families in the form; no refund workflow is built.
- **Order of processing (policy document):** first come, first served; when funds are scarce, need rather than merit. The queue is oldest first and there is no merit scoring; the budget warning is the safeguard.
- **Mandatory policy limit (server-side):** an approval at Committee or Trustee stage cannot be more than the policy amount (or, for a PG loan, the annual loan limit). The exception path in §8 (a recorded reason plus trustee approval) is not built and remains on hold; §8 itself is still UNDECIDED. This is stricter than R41 ("guidance") and is flagged for the owner.

### 9.5 Loans
- **Loan only for PG/professional, except Rule 15:** a loan is only for post-graduation or professional courses (Rule 7C), unless the family income is above ₹20 lakh a year and the yearly costs are up to ₹5 lakh (Rule 15), when a loan may be granted at any study level. The form shows the Loan choice only for PG/professional courses or when Rule 15 applies, and the server refuses any other loan application. [owner, 17 Dec 2026]
- **Rule 16:** repayment of ₹3,000 per month per ₹1 lakh, over 3 years (36 instalments). Repayment starts from the first year after the course is completed, the student quits education, or the student starts earning, whichever is earlier [policy document wording, 17 Dec 2026].
- **Rule 16(iii):** post-dated cheques for every instalment must be submitted before disbursement. They are on the document list of **every** loan, at any level.
- **Rule 7C:** a post-graduation or professional loan of more than ₹2,00,000 a year is refused when the application is sent. Minimum parent contribution of 25% of total educational expenses is checked as for graduation; in a special case the form warns instead of refusing (any city per the policy document; flagged).
- **Rule 7D:** the Committee may convert a PG/professional loan (whole or part) to a scholarship when the stored result says special case and the last result is above 80% (strict). The conversion is a checkbox on the Committee review decision, recorded in the history as converted from loan; the Committee still enters the approved amount. The loan offer step (R26) remains on hold.
- **Rule 16 (repayment):** during repayment all payments received are first adjusted against loan dues, and other ugharani/vachan purti after that. Recorded as policy text; no repayment ledger is built while R26/R53 are on hold.
- The applicant accepts or declines the offer before any payment (R26).
- **Interest: none for Mandal members** (rulebook Rule 16) [owner, 16 Dec 2026: follow the rulebook]. The portal adds no interest.

### 9.6 Required documents per level

| Level | Documents |
|---|---|
| Std 1–8 | Student Aadhaar, school fee receipt, income certificate, bank account details (student or parent), Mandal membership certificate |
| Std 9–12 | Student Aadhaar, parents' Aadhaar, last 3 years' marksheets, school fee receipt, income certificate, bank account details (student or parent), membership certificate, 4 passport photos. Private tuition receipts when private tuition is part of the costs (Rule 7A, policy document) |
| Diploma / Graduation | Student Aadhaar, parents' Aadhaar, last 3 years' marksheets, college fee receipt, admission letter or bonafide, fee structure letter, income certificate, bank account details, 6-month bank statement, membership certificate, 4 passport photos, parent contribution declaration |
| PG / Professional and loans | As Diploma / Graduation, plus 36 post-dated cheques (handed in at the office) |

The lists follow the rulebook's checklist (section 13) [owner, 16 Dec 2026: follow the rulebook], with the policy document's private tuition rule for Std 9–12 applied [17 Dec 2026]: private tuition is an eligible cost only in Std 9–12 and needs receipts when paid; Std 1–8 tuition receipts are not asked. The bus or uniform proof, the community certificate, and the loan list's IT returns and salary slips are no longer asked.

From the original form [CONFIRMED]: **bank account details** (student or parent) are also needed for Std 1–8, Std 9–12 and PG, which have no bank statement on the list; and a **hostel receipt** is needed whenever the hostel allowance applies.

- **R42 [CONFIRMED]** Documents are part of the application: one guided flow (details, money, documents, review, submit). Every document on the list must be added before the application is sent, or marked "I'll hand this in at the office". The application and its documents are sent together and are then **locked** (R5). Items that are always handed over physically (post-dated cheques, passport photos) are listed as "Hand this in at the office" and are not uploaded.
- **R42a [CONFIRMED by the owner, 22 Nov 2026]** Each Aadhaar card on the list says that a masked Aadhaar card (only the last 4 digits shown) is fine.
- **R43 [PROPOSED]** Accepted file types are PDF, JPG and PNG, up to 5 MB each, and up to 5 files for each document. The type is checked from the file itself, not its name. Phone photos are made smaller automatically before upload. Documents are private: only the family and staff in other households can open them.
- DigiLocker sharing is a **next-phase** feature (§1.5). First release is upload only.

---

## 10. Yearly policy, deadlines and budget [PROPOSED]
- **R30** Each stage has a deadline. Suggested: document check 7 days, committee 14 days, final approval 7 days, payment 7 days. Overdue items are flagged. *(Values [UNDECIDED].)* *(Built 23 Nov 2026: the days for each stage are an Administrator setting with no defaults; the queue marks an application "Overdue" once it has waited longer than its stage allows, counted from when it reached the stage, and the Overview shows how many. A stage with no number is never flagged.)*
- **R31 [RETIRED]** Application window. Replaced by R18 (apply at any time).
- **R32** An Administrator sets the yearly budget for scholarships and for loans. *(Amounts [UNDECIDED].)* *(Built 23 Nov 2026: on the Admin page, for this academic year or the next, with no default; an empty amount means not set.)*
- **R33** The dashboard shows budget committed (approved or offered, but not paid), paid, and remaining. A loan counts from its final approval, and what has been transferred counts as paid (23 Dec 2026). *(Built 23 Nov 2026: on the Overview for the Trustee / Treasurer and the Administrator, by kind, for this academic year. The Trustee / Treasurer and the Administrator also see what is left on each application.)*
- **R34** An approval that would exceed the remaining budget shows a warning. It is not blocked. *(Built 23 Nov 2026: on the final approval, whoever gives it (Committee within the limit, or Trustee / Treasurer) is warned and can choose "Approve anyway", which is recorded in the history. The Committee's warning shows no budget figures. Nothing warns while no budget is set.)*
- **R35** At year end, open applications are not deleted; they stay in their academic year.

> **Note:** with no window and no cap (R18), requests arrive in any order throughout the year. The budget warning (R34) becomes the main safeguard. Should the Mandal later want a window or a cap, that is a policy decision and a separate change.

---

## 11. Payments and loans
- **R50 [PROPOSED, built]** The treasurer records each payment: amount, date, method (bank transfer / cheque), reference number, and who was paid. Only the Trustee / Treasurer can; the Administrator can see the payments. The date cannot be in the future or before the application was sent. Each payment is written to the history and the audit log (who, when, how much).
- **R51 [UNDECIDED]** Who is paid: the student's account, the parent's account, or the institution directly. *Until decided, "Paid to" is a free-text name typed by the treasurer, and the portal makes no rule about who it may be.*
- **R52 [PROPOSED, built]** A payment cannot exceed what is still unpaid of the approved amount. Split payments (instalments) are allowed up to that total. The application becomes **Paid** when the whole approved amount has been paid; until then it stays Approved and in the treasurer's list. The family sees each payment (amount, date, method, paid to, reference) on its application.
- **R53 [PROPOSED; waits on R26, which is on hold]** *Until loan offers are built, the portal does not record payments for loans.* For loans, payment is allowed only after the offer is accepted (R26) and the loan agreement and post-dated cheques are recorded. A repayment schedule is created on payment. Repayments received are recorded by the treasurer. Families see their schedule and balance.
- **R54 [PROPOSED]** Direct bank payment from the portal is a later release.

---

## 12. Notifications and official documents

### 12.1 Notification service
- **R29 [CONFIRMED]** Notifications go to **the person who submitted the application (the applicant)**, **not to the family head by default.** Whether other household members get a copy is [UNDECIDED] (Q23). The default is no copies.
- **R44 [CONFIRMED]** The first release builds the **notification service** itself: one place that sends a message when something happens, which can use more than one channel. **WhatsApp is the next phase** and plugs into the same service.
- **Channels switched on now** [PROPOSED]: an in-portal notice, and email to the applicant's Google address. Neither needs a new decision. The final channel mix is [UNDECIDED] (Q12).
- **Privacy** [PROPOSED]: messages say that there is an update and which application it is. Amounts, income and reasons stay in the portal.

*(Built 23 Nov 2026, in the portal only; email is for later: a bell in the top bar shows the applicant's updates, with the number not read yet. Notices are made when an application is sent back, not approved, approved in the end, and paid in full. Not for each part payment, and not when it only moves to the next stage. They say what happened and to which application, never the amount, income or reason. Opening the application marks them read. They are in "Download our data" and deleted with the family's data; how long they are kept otherwise is part of P6.)*

**Events that notify the applicant** [PROPOSED]
- Submitted
- Returned for corrections
- Offer made (response needed)
- Approved
- Not approved
- Paid
- Reminder before each loan instalment

**Staff** are notified when an application reaches their stage, and get a daily summary of their queue and of overdue items.

*(Built 24 Nov 2026, owner's decision, in the portal only: the bell is shown to everyone signed in, also to a family that is not accepted yet. A family is told when its registration is accepted or not accepted, and when the office answers one of its data requests (every sign-in account of the family). Verifiers are told about each new application, each one sent in again after corrections, and each new family to accept. Administrators are told about each new data request, by its kind (delete, correct, question or complaint), never its text. Staff are never told about their own family. When something new arrives while a person is using the portal, a short message appears under the bell for a few seconds. The office's notices are not in a family's "Download our data". The email channel and the daily summary are still to be switched on.)*

### 12.2 Official documents [PROPOSED]
Generated automatically. Each carries the Mandal's name, a reference number and the date. Each is downloadable from the family's account and kept on record.

| Document | Created when |
|---|---|
| Application acknowledgement | Submitted |
| Loan offer letter | Offer made |
| Sanction letter | Approved |
| Letter giving the reason | Not approved |
| Payment receipt | Paid |
| Loan agreement | Before a loan is paid out |
| Repayment statement | On request, throughout the loan |
| Membership certificate | Membership verified |

---

## 13. Permissions

### 13.1 Permission matrix [PROPOSED]

"Own" means the user's own household. Every rule is enforced **on the server**; hiding a button is not enough.

| Action | Family member | Verifier | Committee | Trustee / Treasurer | Admin |
|---|---|---|---|---|---|
| View household | Own | Yes¹ | Yes¹ | Yes¹ | Yes |
| Add / edit / remove household members | Own (R11) | Correct only, recorded | No | No | Yes |
| Invite someone to sign in (R19) | Own | Fallback link only | No | No | Fallback link only |
| Create and submit an application | Own (R3) | No | No | No | No |
| View an application | Own | Yes | Yes | Yes | Yes |
| Withdraw an application | Own | No | No | No | No |
| Accept / decline a loan offer | Own | No | No | No | No |
| See the approver's profile | Own application | — | — | — | — |
| Verify household, membership, documents | No | Yes | No | No | No |
| Return for corrections | No | Yes | Yes | Yes | No |
| Decide or recommend an amount | No | No | Yes | §8 | No |
| Record a payment | No | No | No | Yes | No |
| View reports and dashboards | No | Queue | Queue | Yes | Yes |
| View the activity log | Own household only | No | No | [UNDECIDED] | Yes |
| Assign roles, set policy, budget, threshold | No | No | No | No | Yes |

¹ Only for households that have an application at their stage, and only the fields needed (§7.1.1).

A **Registration helper** has none of these powers, except adding, editing and sending to the office a family they entered themselves, until that family is taken over or accepted (§4.7).

Education Committee Member and Account Committee Member follow the Committee column. Education Trustee and Account Trustee follow the Trustee / Treasurer column (§2.1).

Staff never act on their own household (R25).

### 13.2 Data privacy [PROPOSED]
- **P1** Each family sees only its own data. There is no way to search or list other families or members.
- **P2** Sensitive fields (income, date of birth, blood group, Aadhaar documents, bank details) are shown to staff only at the stage that needs them. **Loan bank details** (CONFIRMED, owner asked 23 Dec 2026): lists show only the last four digits of the account number. The Account Trustee may show the full number, one loan at a time, while the details are being checked or money is still to be sent, never for their own household; each look is recorded (P15). Bank details are stored in the loan's own record like the rest of the family's data, without a separate key [owner, 25 Dec 2026: simpler, nothing extra to keep safe]; the database encrypts what it stores. Details sealed with a key before then can no longer be read and cannot be sanctioned: the Account Trustee returns them so the family sends them again.
- **P3** Uploaded documents are private: they open only for the owning family and authorised staff, via short-lived links.
- **P4** Every view of a sensitive document by staff is logged.
- **P5** A user's identity always comes from their signed-in session, never from an ID sent by the browser.
- **P6** Data retention: [UNDECIDED] (how long applications, documents and closed loans are kept). Decided so far: an unsent application form (draft) is deleted 6 months after it was last changed [CONFIRMED by the owner, 23 Nov 2026].
- **P7** Backups. [CONFIRMED, owner 26 Dec 2026] The Administrator downloads a full backup from **Admin → Downloads → Full backup** whenever they choose: the whole database in one file, locked (AES-256) with a password they type then, which is never kept. Each download is recorded in the activity log; at most 5 an hour. `backend/scripts/restore.js` checks or restores a backup; `backup.js` makes the same copy from a computer (for example by Windows Task Scheduler). See `docs/BACKUPS.md`.
- **P8** Dangerous admin operations (bulk delete, purge) do not exist in the live portal. The one exception is erasing a single family at its own request (P12), decided by an Administrator and recorded.
- **P9 [CONFIRMED by the owner, 22 Nov 2026]** The portal never asks for, or stores, an Aadhaar number or the name as on the Aadhaar card: not on the family form and not on the application. Families upload the Aadhaar card as a document, and the Verifier checks it.

### 13.4 Family data rights [CONFIRMED by the owner, 22 Nov 2026; DPDP Act sections 8(9), 8(10), 11 to 13, Rule 9]
These follow the legal checklist the owner shared. A lawyer still has to confirm what applies to the Mandal.
- **P10 Your data.** In Settings, under Privacy (`/account/privacy`, opened from the account menu at the top of every screen, open even before the household is accepted; moved off the Family Hub and then into Settings by the owner, 23 Nov 2026), anyone in the family can download everything the portal holds about the family (people, home address and family details, applications with their answers, the list of documents, payments, and its own requests) as one file. The page also says who the data is shared with: the Mandal's staff by role, and the services that host the portal.
- **P11 Requests.** Anyone in the family can send the office a request: **correct something** (for a locked application, naming it), **delete our data** (this also withdraws consent), or **a complaint** about how the data is used. Each request has a status (Open, Done, Not done) and a written reply. A request is never edited or removed.
- **P12 Deleting a family's data.** An Administrator decides; the reply is required when it is not done. Before deleting, the screen says what is removed and what is kept, and the Administrator types the family's ID to confirm. It cannot be done while an application is still going (sent, in review, returned or approved), when a loan has been approved (at any step after that: waiting for bank details, bank details sent, returned or not accepted, or sanctioned), or when a loan has been paid out. A student with such a loan cannot be removed from the family either (R12). When done, the portal removes the people, the home address and family details, the sign-in accounts, every uploaded document, and every application that was not paid. Paid applications and their payments are kept as financial records, with their answers and documents removed. Whether those records may be kept, and for how long, is for a lawyer to confirm (Q-P1).
- **P13 Privacy contact.** An Administrator sets the name and the phone or email of the person who answers privacy questions. Families see it with their data and requests. Until it is set, families are told to contact the Mandal office.
- **P14** An Administrator never decides a request from their own family.
- **P21 [CONFIRMED by the owner, 22 Nov 2026; DPDP Act s.9, Rule 10] Parent or guardian consent for children.** When a child under 18 is added (or an older record of one is edited), the signed-in family member ticks that they are the child's parent or guardian and agree to the Mandal keeping the child's details and using them to register the family and to decide applications for the child. The portal records who agreed (from the sign-in), when, and the version of the wording; it is asked once per child and never changed afterwards. A family cannot be sent to the office while a child has no consent, and no application can be made for such a child. The person marked Self must be 18 or over, which is checked when the family is sent to the office, so that an adult is responsible. Whether this counts as "verifiable" consent under Rule 10 is for a lawyer to confirm (Q-P2).

- **P22 [CONFIRMED by the owner, 23 Nov 2026; DPDP Act s.5, s.6, Rule 3] Privacy notice and consent.** A privacy notice page in plain English, open without signing in and linked from the sign-in page and Settings (Privacy), says what is collected, why, who sees it (by role, and the services that run the portal), how long it is kept (not decided yet, P6: the notice says so), the family's rights, the privacy contact (P13), and that a person may complain to the Data Protection Board. Each version has a date. Sending the family to the office needs an unticked box, "I have read the privacy notice and agree", and each new application needs a one-line agreement too; the server refuses without it and records who agreed (from the sign-in), when, and the notice version. Sending an application in again after corrections does not ask again. Families registered before this was built have no consent recorded: whether to ask them again is an open question (Q-P3).

### 13.5 Security additions [CONFIRMED by the owner, 22 Nov 2026; DPDP section 8(5), Rule 6(1)(b) to (e)]
- **P15 Staff viewing is recorded.** Besides documents (P4), the activity log records each time staff open an application and each time they open the list of new families. A record holds who, when, the role and which application or list; never the personal data itself.
- **P16 Activity log screen.** An Administrator reads the activity log on its own page (Admin → Activity log), newest first and grouped by day, one row per event: the time to the second, who, the action with its kind (viewed, decision, admin change, security, work), and what it was about. Shown page by page (10 or 25 a page; 10 unless 25 is chosen) with the total, first / previous / numbered / next / last pages; the page and filters are kept in the address. Filters: action, person, and a date range (Indian time). A row opens to show what was recorded about it. "Go live" adds new events every 10 seconds. Nothing deletes it; entries are kept for at least one year (Rule 6(1)(e)).
- **P17 Sign out everywhere.** Anyone can end every sign-in on every device. An Administrator can do the same for any account. Older sign-ins stop working straight away. Plain **Sign out** ends that one sign-in on the server too, at once, not only in the browser; other devices stay signed in (owner, 19 Dec 2026). When the server no longer accepts a sign-in, the sign-in page replaces whatever was on screen.
- **P18 Who may open documents.** An Administrator chooses which staff roles may open uploaded documents. The starting value is every staff role, as before; the Mandal still has to decide the real rule (§7.1.1).
- **P19** The website sends a full Content-Security-Policy, listing only the outside services it uses (Google sign-in and Google Fonts).
- **P20** Backups and a restore test are set up on the hosting service (see `docs/PRODUCTION_ARCHITECTURE_AND_COSTS.md`); this is not done in code.

### 13.3 Audit log [PROPOSED]
**What it is:** an append-only record that nobody can edit or delete. It is kept behind the scenes and shown in several places, each showing only what that audience needs.

**What it records:** every status change, role change, amount change, payment, verification, household change, loan offer response, and every staff view of a sensitive document. Each entry shows who, when, what changed (before and after), and why.

**Where it appears**

| Where | Who sees it | What they see |
|---|---|---|
| **Application timeline** (on each application) | The applicant and family | Each status change with date, who (as allowed by R28), and the reason shared with them. No internal notes |
| **Application history** (staff view) | Staff with access to that application | The full timeline, including internal notes, amount changes and document checks, limited to the stages they can access |
| **"Recent changes"** (Family Hub) | Members of that household | Who added, edited or removed which member, and when (R16); for an edit, **what changed, from what to what** ("Marital status: Unmarried → Married") [owner, 25 Dec 2026]. A change to an accepted family shows **the moment it is sent** to the office, from what to what, then the office's answer: accepted, or sent back with the reason [owner, 26 Dec 2026]. The values are kept with the family (deleted with its data, and in its data download); the activity log keeps only which details changed. A save that changed nothing is not recorded |
| **History** (the Verifier's page for a family) | Verifier, Administrator | The same, with what each edit or correction changed, from what to what |
| **Activity log** (admin screen) | Administrator; trustee read-only is [UNDECIDED] (Q22) | Every event across the portal. Search by person, application, date or action, and export |
| **Document access log** | Administrator | Who opened which sensitive document, and when |
| **Payment ledger** | Trustee / Treasurer | Payment events only |

---

## 14. Dashboards and screens

### 14.1 Family member [PROPOSED; partly built]

| Screen | Content |
|---|---|
| Home | Greeting, latest application with progress, household summary, "Apply for support" |
| Family Hub | Household members, add/edit/remove, "Recent changes", apply for a student |
| Applications | All applications, newest first, with progress, amount, status and the reason when returned or rejected |
| Application detail | Full application, documents, timeline, who approved (R28), letters, **loan offer with Accept / Decline**, loan schedule |
| Apply | Guided form (§5.3) |
| Notifications | In-portal notices |
| Profile | Name, contact, notification preferences |

### 14.2 Staff [PROPOSED; not built]
- **Work queue** (§7.1).
- **Application review screen** (§7.2).
- **Household & membership checks.** This is the list of households waiting for the office to confirm two things:
  1. That they really are Mandal members, and since when (R15).
  2. That the household's details are genuine (§4.5).

  The Verifier opens a household, compares it with the Mandal's membership register or the membership certificate, and marks it **Verified** (with the membership start date) or **Not verified** (with a reason). The result is saved on the household and used by Rule 1 for every application, so no one re-checks each time. How long a verification stays valid is [UNDECIDED]; suggestion: renewed with the yearly check-up (R14).
- **Payments list** (treasurer).

### 14.3 Trustee and admin [PROPOSED]
- **Overview (built):** one page for the Trustee / Treasurer and the Administrator, with only totals:
  - **Households:** accepted, waiting, not accepted, and started but not yet sent.
  - **People:** counted from accepted households (all, adults, children, students), and separately those in households still waiting. This is a *minimum*: it is shown as "at least", never as the village's population.
  - **Applications** by status, and **money**: approved but not yet paid, and paid.
  - The Trustee / Treasurer also sees the list of payments made.
  - *Built 18 Dec 2026 (owner: the separate "All Entries" page was merged into the Overview):* the Overview has four views. **Summary**: the totals above, the money by kind (asked for, approved, paid, approved but not yet paid) and the last 12 months (applications sent, money paid out), drawn as simple charts in one colour, each with its numbers in words (bars for applications by status, meters for approved and paid, columns by month with a table view). **Applications**: every scholarship and loan application, a page at a time (10 or 25), searchable by student, application number or family reference, and narrowed by kind, status, level, payment and the days it was sent, with the totals of what matches; one opens on the review page, where opening it is recorded (P15). **Families**: each family's applications and money, most paid first, 10 a page; opening one shows its applications. **Payments**: the payments made, 10 a page. Both lists can be downloaded as a file Excel opens; each download is recorded, never the data. The list never shows a family's income, contact details, remarks or history. Same people as the Overview: the Trustee / Treasurer and the Administrator, not the Committee.

- Applications by stage, overdue count, average time to decision
- Money approved and paid this year by level and category; budget remaining
- Loans outstanding vs repaid
- Community figures: households, students by level, special-case households
- Admin: users and roles, policy settings, budget, approval threshold, activity log

---

## 15. UI and design rules

- **U1 [CONFIRMED]** Interface language is **English**, in plain everyday words. Gujarati is not the primary language. *(An optional Gujarati translation later: [UNDECIDED].)*
- **U2 [CONFIRMED]** Light and dark mode with a toggle. The choice is remembered on the device.
- **U3 [CONFIRMED]** All colours are defined **only** in `frontend/src/index.css` ("Sage" palette, owner, 24 Dec 2026: pale green menu, soft green key figure, near-white page; it replaces "Navy & Sky" and "Peacock & Saffron"). Changing a colour there must update the whole portal, including the browser theme colour and app manifest. No component may hard-code a colour.
- **U3a [CONFIRMED]** One design system for every page (owner, 24 Dec 2026), modelled on the calm, editorial AUREL dashboard. The rules are in `docs/DESIGN_SYSTEM.md`: serif headings and figures, plain sans for everything else; hairline borders instead of shadows; small corners; strong green only for the main button, soft green for the menu, the selected thing and one key figure on a page; colour otherwise only for status and data.
- **U4 [CONFIRMED]** Uncluttered layout. Show only what the user needs for their next action.
- **U5 [PROPOSED]** Works on phones first (from 360 px wide), with no horizontal scrolling.
- **U6 [PROPOSED]** Accessible: keyboard usable, visible focus, labelled fields, text contrast meeting WCAG AA, status never shown by colour alone.
- **U7 [PROPOSED]** Every error message says what went wrong and what to do next.
- **U8 [PROPOSED]** Amounts are shown in Indian format (₹1,25,000) and dates as "14 Aug 2024".
- **U9 [PROPOSED]** Rejections are labelled "Not approved" and always show the reason.

---

## 16. Integrations

| Integration | Purpose | Status |
|---|---|---|
| Google sign-in | Login | [CONFIRMED] built |
| Notification service | One place that sends messages on any channel | [CONFIRMED] first release |
| Email | A notification channel and letters | [PROPOSED] first release |
| File storage | Uploaded documents | [PROPOSED] first release (provider [UNDECIDED]) |
| DigiLocker | Share documents | [CONFIRMED] next phase |
| WhatsApp | Notification channel | [CONFIRMED] next phase |
| Mobile number + OTP | Sign-in | [CONFIRMED] next phase |
| Bank / payment gateway | Direct payment | [PROPOSED] later |

The portal must work fully without the next-phase and later integrations.

---

## 17. Current state of the project (as of 2026-10-28)

### 17.1 Technology in use
- **Frontend:** React 18, Vite 6, Tailwind CSS 3, hosted on Vercel.
- **Backend:** Node.js with Express, MongoDB (Mongoose), hosted on Render.
- **Sign-in:** Google OAuth with a JWT session.
- Legacy MS SQL scripts remain in `backend/` and are no longer used.

### 17.2 Built
- Google sign-in, remember me
- Household registry (add and remove members)
- Submitting an application and viewing its status
- Redesigned home, Family Hub and Applications pages; light and dark mode; single-file colour palette

### 17.3 Not built
- The whole staff side (§7), the guided application with eligibility (§5.3; the backend rulebook exists but is unused), document upload, the corrections loop, loan offers, notifications, letters, payments, loans, dashboards, audit log, household joining and verification, admin settings.

### 17.4 Critical problems to fix first (Phase 0)
These block any use with real families' data:
1. Most backend routes have **no sign-in check**. Anyone can read, add or delete any family's members or applications.
2. An open "purge" endpoint can wipe the database, protected only by a code written in the source.
3. Any user can make themselves an **Approver** through an open endpoint. Roles are derived from editable profile fields.
4. Member search is open, which allows harvesting community data.
5. The server trusts the member ID sent by the browser when creating applications.
6. The session secret falls back to a default value, and the Google audience check can be skipped.
7. CORS is open to every origin.

### 17.5 Existing code that must change to match this spec
- Roles: three roles today; this spec needs five staff and member roles (§2). The existing fields `BPMDept` and `BPMPosition` (office-bearer posts) are used to derive staff roles. They must not be: membership (R15) and staff roles are separate things.
- The "Self (Head of Family)" relation in the Add-member form conflicts with "head decided by age" (§4.4).
- Date of birth is required for everyone (§4.2, owner, 6 Dec 2026).
- Application statuses and step names (frontend and backend disagree) must match §6.
- Status list has no "Offer made", "Offer declined", "Returned for corrections" or "Withdrawn".
- Only the person who created the household can edit it today; R11 says any member can.

---

## 18. Quality and acceptance

### 18.1 Definition of done (every feature) [PROPOSED]
- It matches the rules in this document; any deviation is listed and approved.
- Permissions are enforced on the server and tested, including "another family cannot see or change this".
- It works in light and dark mode and at phone width.
- Every action is recorded in the audit log where §13.3 requires it.
- No new hard-coded colours, secrets or business values.

### 18.2 Key acceptance scenarios [PROPOSED]
1. **Happy path:** Riya (Class 11, 85%) is added by her father. He applies, the eligibility check shows the maximum and the document list, he uploads the documents and submits. The verifier passes it, the committee approves ₹25,000, the treasurer records the payment. The family sees each step, and the sanction letter and receipt are available.
2. **Corrections loop:** the verifier returns the application with the note "Marksheet unreadable". The applicant sees the note, can edit only now, replaces the file and resubmits. It returns to Document check, and both versions are kept.
3. **Locked after submit:** after submission, the edit controls are gone, and an edit request sent directly to the server is refused.
4. **Privacy:** a user from family A requests family B's members or an application by ID and is refused.
5. **Conflict of interest:** a committee member's own child's application does not appear in their queue and cannot be acted on.
6. **Not approved:** the committee rejects with a reason. The family sees "Not approved" with the reason, and a letter is generated.
7. **Above the threshold (§8):** an amount above the configured threshold goes to "Awaiting final approval" and cannot be paid until a trustee approves.
8. **Any time, no cap (R18):** a student files a second application in the same year. The portal shows a duplicate warning (R17) and accepts it. There is no "window closed" state.
9. **Loan offer:** a student requests ₹1,00,000 and the committee offers ₹60,000. The applicant sees both amounts, the reason and the repayment terms. If they accept, it moves to Approved. If they decline, it ends as Offer declined. In neither case is anything paid before acceptance.
10. **Anyone in the household can edit (R11):** a mother adds a new member. The change shows under "Recent changes" with her name. A person from another household cannot see or change it.
11. **Who is notified (R29):** an adult son applies. The notification goes to him, not to the family head.
12. **Family head by age (H1):** the oldest adult is labelled head. When a member older than the current head is added, the label moves automatically.

---

## 19. Open questions for the Mandal

| # | Question | Section | Status |
|---|---|---|---|
| Q1 | Who has the final say on amounts (Option A / B / C), and what is the limit? | §8 | Open, to discuss later |
| Q2 | How do people get access to a household? | §4.1 | **Resolved** (10 Dec 2026): the family adds them and verifies their email with a one-time code; they sign in with it and join |
| Q3 | Can an adult member apply for themselves, or only the family head? | R3 | **Resolved**: anyone |
| Q4 | Who will hold each staff role? | §2 | Open |
| Q5 | What deadline should each stage have? | R30 | Open |
| Q6 | When does the application window open and close? | R31 | **Resolved**: no window (R18) |
| Q7 | What is this year's budget for scholarships and loans? | R32 | Open |
| Q8 | Is Policy 2023-24 still current? Are there any changed values? | §9 | Open |
| Q9 | Is ATKT an automatic rejection or a committee decision? | §9.4 | Open |
| Q10 | Are loans interest-free? | §9.5 | Open |
| Q11 | Who is paid: the student, the parent, or the institution? | R51 | Open |
| Q12 | Which notification channels are switched on first? | §12.1 | Partly resolved: service now, WhatsApp next phase, recipient is the applicant |
| Q13 | How long are records kept? | P6 | Open |
| Q14 | Are medical and welfare support in scope, and when? | §5.2 | Open |
| Q15 | Does a resubmitted application restart at Document check or return to the stage that sent it back? | R23 | **Resolved** [owner, 19 Dec 2026]: back to the stage that sent it back when the family only explained or answered; from Document check when a document was added or an answer changed |
| Q16 | Is sign-in by mobile number needed? | A6 | **Resolved**: next phase |
| Q17 | Are Trustee and Treasurer separate people? | §2.2 | **Resolved**: same person, one role |
| Q18 | Whose Mandal membership counts for Rule 1: the head, either parent, or any member? | R15 | Rule 1 enforced from the application's parent membership years answer [owner, 17 Dec 2026]; where two parents differ, the office checks the certificate |
| Q19 | How long does a loan offer stay open? Does a reduced scholarship also need acceptance? | R26 | Open |
| Q20 | What does the approver's profile show? When several people acted, show each or only the final approver? | §7.4 | **Resolved**: name, role, designation and what they decided for the family; every person who acted is shown (see R28) |
| Q21 | What does each staff role see in the queue? | §7.1.1 | Open (starting suggestion given) |
| Q22 | Who besides the Administrator can see the activity log? | §13.3 | Open |
| Q23 | Should other household members get a copy of notifications? | R29 | Open (default: no) |
| Q24 | How are relations recorded when the family head can change? | §4.2 | **Resolved** (changed 8 Dec 2026): recorded once, relative to the person who added them (Self unless another member with their own account added them), and never recomputed. The head label is shown separately |
| Q25 | What are the details of the remaining stages (§6.3)? | §6.3 | To confirm later |
| Q26 | Is the household verification approach (§4.5) acceptable to the office? | §4.5 | Open |
| Q27 | How many quiet days before a held application goes back to the shared list? | R72 | Open (setting, starts at 3) |
| Q28 | How many applications may one person hold at once? | R72 | Open (setting, starts at 5) |
| Q29 | Does the Committee decide as one member, or must more than one agree? | §7.1.2 | Open (one member decides for now) |
| Q30 | How do adults get into a family with less effort? Today every adult's email needs a code before sending. Options: keep it; a **reverse code** (only people who sign in: their screen shows a code they give to the family, who types it in; recommended); or a WhatsApp invite link (not recommended: a wrong or forwarded link shows the family's data at once) | §4.1 | Open (parked by the owner, 17 Dec 2026; codes for every adult stay meanwhile) |

---

## 20. Glossary

| Term | Meaning |
|---|---|
| Mandal | Shree Bharapar Pragati Mandal, the trust running the portal |
| Household / family | A family registered under one family ID. **[CONFIRMED]** On screen it is always called "family", never "household". |
| Family head | The oldest member of the household (a label, not a role; §4.4) |
| Student | A household member currently at school or college (R10) |
| Applicant | The signed-in person who submits an application |
| Application | A request for a scholarship or loan for one student |
| Offer | For loans: the amount and terms the Mandal proposes, which the applicant accepts or declines (R26) |
| Academic year (AY) | e.g. 2026-27; the policy and budget belong to one AY |
| Special case | Low-income household without property (Rule 14) |
| ATKT | "Allowed To Keep Terms": promoted with pending subjects |
| Sanction letter | Official letter confirming the approved amount |
| Threshold | The amount above which trustee approval is required (§8) |
| Verified | Checked by the office against records or documents |
| Audit log | The permanent record of who did what and when (§13.3) |

---

## 21. Change log

**2026-12-26:**
- Owner decided: email verification codes are ON HOLD (§0.1). No code emails; every family can be sent with emails not verified; the code box is hidden. `EMAIL_CODES=on` turns it back on.
- Owner decided (launch on 27 Dec, all families entered by Registration helpers, families not signing in yet): a helper can send a family without the email codes; the emails stay "not verified". Families sending themselves still need every code. Confirming those emails at Google sign-in is to be built before families sign in (§4.7).
- Owner decided: an Administrator can do the Verifier's family work too: accept or send back a family, accept or send back its changes, decide moves, correct details and clear same-person checks. Never for their own family (R25). Checking documents on applications stays with the Verifier.
- Owner asked: the number of people in the family is corrected in a small box on the Family Hub, which also opens by itself when sending fails because the number and the people listed differ (R55a). Message wording fixed ("said 1 is").
- Owner decided: an Administrator can give the Administrator role to someone whose family is not accepted yet (or who has no family). Every other role still needs an accepted family (§2.3).
- Merged from Jiya: "Other university" asks for the university's name and "Other" nature of business asks for it typed, both checked on the server. Her city dropdown became a typing box with suggestions (Indian cities plus Kutch villages and towns and Mumbai-area towns): a fixed list blocked families in Bharapar itself and other places no list holds (owner, 26 Dec 2026).
- Owner asked: helper-entered families nobody has signed in to after 14 days are marked to phone, in the helper's list and the Administrator's download (§4.7).
- Owner decided: backups are downloaded by the Administrator from Admin → Downloads → Full backup, locked with a password typed each time and never kept (P7). Not on GitHub. `backend/scripts/restore.js` opens and restores one; a full restore was tested: every record identical (`docs/BACKUPS.md`).
- Owner decided: the Administrator can download the families Registration helpers entered, one row per family, for Excel (§4.7). Not the helpers themselves.
- Owner decided: the office names every family after its head, the person marked Self ("Ravi Mange's family"), on the Families list, the family's page and the Changes list, whoever sent it. "Registered by" still shows who sent it.
- Fixed, found in testing (two people of one family at once): (1) a family keeps only one half-filled form, the latest; starting another removes the older one [owner]. A half-filled "add a person" form opens only for whoever typed it, and a half-filled change to someone already listed says who started it; (2) an edit made on a form opened before someone else changed that person is refused ("Someone changed … after you opened this form. Nothing was saved"), so a change is never silently undone; (3) a change from a tab still showing a family the person has since joined or left is refused for everyone, not only Registration helpers; (4) the person who joins a family is no longer sent the notice that they joined.
- Fixed, owner reported: a family sent by a Registration helper was listed to the office as the helper's family ("Sunita Shah's family"). It is now named after its own head; the helper stays recorded as who entered it (§4.7).
- Fixed, found in testing: a Registration helper's save from an out-of-date screen (two tabs, or a family that had just been accepted or taken over) went into the family open on the server, or her own. Each change from a helper's screen now says which family it shows, and any other is refused (§4.7). Admin page: an old success message no longer stays beside a new action.
- Owner asked: a change waiting for the office shows in the family's Recent changes as soon as it is sent, from what to what, followed by the office's answer (accepted, or sent back with the reason) (§13.3).

**2026-12-25:**
- Fixed, found in testing before launch: (1) arriving on the last step of the member form showed its errors before anything was filled (the Next button turned into the send button during the click); (2) the gender choices and "Back to Family Hub" were not shown in Gujarati; (3) sending a family while a person's move from another family waits now says so instead of "verify the email"; (4) loan transfer receipts: each look by the office is recorded (P15) and the file is sent with the no-guessing header.
- Owner decided: Recent changes and the Verifier's history show what each edit changed from and to ("Marital status: Unmarried → Married"), not only which details; the values are kept with the family and deleted with its data (§13.3).
- Owner decided: a mobile number another sent family has is saved and nothing is said, like emails (§4.1). It is checked when the family is sent, and moves with the person when the office accepts a move (§4.8). The daily limit on refused contact details is retired. Found by testing the move in the browser: a person could not be added with their own number.
- Owner decided: loan bank details are stored without a separate key (`BANK_DETAILS_KEY` is no longer used), for simplicity; masking, access rules and the record of every look at a full number stay (P2).
- Fixed, owner asked: the Account Trustee could see, verify and record money for a loan from their own household. Those loans are now left off their list and refused, like every other staff action (R25).
- Owner decided: the Committee no longer sees the Overview (its totals, applications, families and payments lists and their downloads), as §14.3 already said: only the Trustee / Treasurer and the Administrator. Committee members keep their work queue.
- Owner decided: the history says **which details** an edit changed (for example "Changed: Date of birth, Mobile number"), by name only, never the values, for the family's Recent changes and the Verifier's history of a family. A save that changed nothing is not recorded (§13.3).
- Owner decided: an email already verified in another family is saved like any other and nothing is said, replacing "verify it first" (§4.1). Its owner's code asks the office to **move** the person; a Verifier accepts or declines; a family left empty is closed and kept for its records; the family left is told only that the person moved, never where (§4.8). Emails no longer count towards the daily limit.
- Owner decided: a new **Registration helper** role, granted by an Administrator, to enter families who cannot register themselves (§2.1, §4.7, §13.1). The helper may send the family to the Verifier with the family's recorded consent; every adult still needs a verified email; the family takes over with "Join my family". Not a staff role and no Administrator access.

**2026-12-24:**
- Owner asked: a child with no Aadhaar card yet can be added (tick box, under 18 only), and the middle name as on Aadhaar is optional. The family's own name boxes are unchanged.
- Owner asked: the ration card colour is no longer asked, shown or correctable; an older value is cleared when the home address is next saved. "Checked on the ration card" stays as one way the Verifier says a detail was checked.
- Owner asked: the family form no longer asks anyone's yearly income; older values are not shown and are cleared on the next save. The application's own income questions stay, as eligibility needs them.
- Owner asked: for insurance the form asks only whether the person has medical insurance, Yes or No. The type, company or scheme, amount covered, "Same policy as" and the life insurance amount are removed; older answers are not shown and are cleared on the next save.
- Owner asked: once a person adds themselves as Self, their account shows that name in place of the Google name (A1).
- Owner asked: marital status is no longer filled in as "Unmarried". Adults choose it, and it is required; a spouse starts as Married and can be changed. Members already saved keep what was recorded.

**2026-12-23:**
- Owner decided: scholarship and loan applications are closed until an Administrator opens them (R18a). The launch on 27 December is for family registration.
- Fixed, owner asked: loans never came off the loan budget (R33). A loan now counts from final approval, moves to paid as transfers are recorded, warns before going over budget like a scholarship (R34), and is included in the Overview, the applications list and totals, the family's report and "already given this year" (R75). Money paid back does not return to the budget, as repayments are not recorded yet.
- Owner asked: the Account Trustee can no longer **reject** a loan's bank details, only verify them or **return** them for correction with a reason, so the family can always send new ones. Any loan already rejected is returned when the server starts. Returned bank details are listed under "Needs attention", not "Approved". Rejecting an application itself is unchanged.
- Fixed, owner asked: "today" for a typed date (fees paid, scholarship payment, loan transfer, first repayment) is now the date in India. Between midnight and 5:30 am it was taken as the day before. The family's Excel report shows Indian dates too.
- Fixed, owner asked: when test sign-in (`DEV_LOGIN`) is off, test accounts no longer work at all, including anyone already signed in to one. Before, that sign-in could be renewed indefinitely.
- Fixed, owner asked: on the five-step path, "Send back to the Committee" now goes to the Education Committee Member (it went to nobody), and the note stays inside the office as decided on 19 Dec 2026 (§21). Applications already lost this way are put back when the server starts.
- Fixed, owner asked: nobody could see a loan's full account number, so money could not be sent from the portal's records, and changing the sign-in key would have made saved bank details unreadable (P2).
- Fixed, owner asked: a family with an approved or sanctioned loan could still be deleted, and the student removed, as the new loan steps were not counted as an application still going (P12, R12). Open: what closes a loan whose bank details were not accepted, or one fully repaid; until decided, those records are kept.

**2026-12-21:**
- Owner asked: the family form offers **Cousin brother** and **Cousin sister** (besides Cousin), and asks for a proper answer: a relation that says the gender must agree with the gender chosen, checked in the form and on the server (§4.2).
- Owner asked for four more staff roles: **Education Committee Member**, **Education Trustee**, **Account Committee Member** and **Account Trustee** (§2.1). Each is its own stored role, assignable by an Administrator in Admin → People and Admin → Users, with exactly the same permissions as its base role: the two Committee roles as **Committee member**, and the two Trustee roles as **Trustee / Treasurer**. Existing people's roles are unchanged.

**2026-12-20:**
- Owner decided: staff can set themselves **Busy** (hours, or the rest of today) or **Away** (days, up to a month); it ends on its own, shows in the Team list, the pass-to-a-colleague list and mention hints, and changes no rule (R74). Only the person sets it; no free-text note.
- Owner asked: show Busy or Away like a chat app (Teams-style presence): a badge with a shape on each staff picture (green tick available, red minus busy, amber clock away, grey not online), and a menu on your own picture in the top bar to change it. The Team list's own-row control is replaced by that menu (R74).
- Owner asked: the status is set only from the menu on your picture (including "until a date", now a list of days in the menu); Settings → Profile no longer shows or sets it (R74).
- Owner asked: the Families list's **Not accepted** tab shows, under each family, **why it was not accepted** (the reason the family was given), so the Verifier and the Administrator need not open each one.
- Owner decided: after accepting a family or sending it back, the Verifier **goes back to the Families list** with a short message, and opens the next family themselves. The next family no longer opens on its own (R56), as it could leave the Verifier unsure which family was on screen. A family already decided (by a colleague, or a slow click saved anyway) also goes back to the list, saying so.

**2026-12-19:**
- Fixed, after a second security check: the answer to a staff decision or a payment now holds only what that role sees (§7.1.1), never the family's income or, for the Verifier, the later stages' notes; and a failed Google sign-in no longer logs the person's email or name.
- Owner asked, after a security check: plain **Sign out** ends that sign-in on the server too (P17), and a sign-in the server has ended takes the person to the sign-in page at once. The family's own pages no longer carry the office's same-person checks (whom a person was compared with, the decision, the Verifier's name), as §4.1 says the family is told nothing; "registered in another family" still shows. The server refuses to start with the example sign-in key from `.env.example`.
- Owner decided: the **Verifier does not see the Committee's or the Trustee's own notes** (made when approving, or when the Trustee hands an application back to the Committee), neither on the application nor in its history. The Verifier still sees every reason the family was given (sent back, not approved), as the history row of §15 says: limited to the stages they can access. The rest of §7.1.1 is still a starting suggestion.
- Fixed (owner decided): Rule 4's 15 days after paying the fees count to the day the application was first sent, not to today. Before, a family that applied in time could not save corrections once the office's review had taken them past 15 days (§9.2).
- Owner decided: a person's yearly income in the family registration is **optional** (§4.2). It is still asked only of someone who earns; left blank, it is saved as 0 and not shown.
- Owner decided, on the review actions added on 18 Dec: sending back is **one "Send back" choice with a reason**: add missing documents (ticked from the list; at Document check and Committee review), fix a problem with a document (at the same stages), explain something (at Committee review and Financial approval), or fix something else (any stage). The family sees which it is, the documents asked for, and the note.
- Owner decided: before a sent-back application can be sent in again, the family must do what was asked, counted from when it was sent back (checked on the server): each asked-for document uploaded again; for a problem with a document, a corrected document or a short explanation; for a question, an answer. The family's page shows what is still needed.
- Owner decided: the Trustee can **send an application back to the Committee** without involving the family; the note stays inside the office, and only the Committee member who approved it is told (everyone in the Committee if that person no longer has the role). It waits on the shared list.
- Owner decided: the Trustee proposing a different amount for the family to **accept or decline is switched off** until loan offers are decided (R26, Q19 stay on hold). The Trustee approves less, with a reason the family reads, as before.
- Owner decided: the Committee's and Trustee's notes are shown to the family **only once the application is decided** (approved, paid or not approved), never while it moves between stages or is sent back, as a note can name an amount the Trustee has not decided.
- Owner decided (Q15): an application sent in again goes straight back to the stage that sent it back only when nothing the office relies on changed (the family only explained or answered). A new document, or a changed answer, starts it again at Document check, so the Verifier checks the documents and the Committee looks at the figures again. The family's page says so before they send it.
- Still open: loans at school levels under Rule 15.

**2026-12-18:**
- Owner decided: the "All Entries" page is merged into the Overview, with page-by-page lists (§14.3). Only the Trustee / Treasurer and the Administrator see it, as for the Overview; the list leaves out contact details, income, remarks and history.

**2026-12-17:**
- Owner decided: the Loan choice is shown only when a loan is allowed by the policy: for post-graduation or professional courses (Rule 7C) or when family income is above ₹20 lakh a year and yearly costs are up to ₹5 lakh (Rule 15, at any study level). School, diploma and graduation applications normally show Scholarship only, and the server refuses any other loan application.
- Owner decided: Rule 1 (a parent must have been a member of Bharapar Pragati Mandal for at least 2 years) is enforced. The application's parent membership years answer is required and must be at least 2; the form and server refuse missing or less than 2 years. The office still checks the membership certificate; the full membership verification register (R15 "Verified" / "member since") remains on hold. Parent membership years added to the privacy notice's list of what is collected when applying.
- Owner decided: staff deciding the amount see what the same student was already given this academic year and what is left under the policy (R75).
- Policy document alignment (`Scholarship Bharapar JUNE 2024.docx`, "Bharapar Education Scholarship New Policy 2023-24") applied as the primary source: strict "below" income boundaries for Rule 14 (below ₹75,000 metro / ₹50,000 other), strict "above 80%" result thresholds (Rules 7A(iv), 7B(iii), 7D), Std 10–12 only for the enhanced school grant, three years' results required for enhanced grants, parent contribution 25% of total educational expenses (rounded up), Rule 14 split into three OR conditions with missing-answer refusal, hostel allowance min(₹1,500, actual monthly cost) and its receipt, school countable expenses (`eligibleExpenses`) with private tuition only in Std 9–12 and its receipt, Rules 4/5 (15-day fee deadline, current/coming term), Rule 15, Rule 16 wording, and the mandatory policy cap on approvals. Open items flagged in §9: waiver in any city (docx) vs rulebook's non-metro limit; approval exception path under §8 remains on hold; R41 "guidance" is now limited by the mandatory cap; policy/process texts (refund, order of processing, direct payment, repayment allocation) are documented but not built as workflows.

**2026-12-16:**
- Owner decided: the Team list shows whether each staff member is online now or when they were last active, in days, never the exact time; staff only (R74).
- Owner decided: no AI help to word messages to families; nothing is sent to an outside AI service.
- Owner decided: while a family waits, the Verifier may correct a person's details on the call: spelling, gender and blood group freely; date of birth, relation and mobile number with a reason; never email. The same checks as the family form, the family told with old and new values, and earlier "same person" decisions cleared (§4.5).
- Owner decided: the Verifier may also correct the household's details the same way: the address's house, street, area and landmark freely; city, state, PIN code, business, ration card and the number of people with a reason (§4.5).

**2026-12-15:**
- Owner decided: an adult whose name and date of birth match someone in another family is saved and the family is told nothing, as for a child; the Verifier sees the note (§4.1, R17). Only another family's mobile number is still refused.
- Owner decided: the limit of 5 a day counts different numbers; the Verifier no longer sees refused numbers, which are kept a day only to count them (§4.1).
- Owner decided: one family per email. An email belongs to the family it is verified in; unverified copies block nobody; a code never verifies an email another family has (§4.1).
- Owner decided: an adult's number belongs to a family only once it is sent to the office; checked again when sent and when a change is accepted; given up when not accepted (§4.1).
- Owner decided: the daily limit covers numbers and emails together, 5 different ones a day by account or family, from midnight in India, with a message that only says the limit is reached (§4.1).
- Owner decided: the same person in two families counts only families sent to the office (§4.1, R17).
- Fix: when a code is given, everything is checked before the owner's own family is closed (§4.1).
- Fix: sign-in finds the account by Google's own ID; an email linked to a different Google account is refused (A1).
- Owner decided: the same person in two families is also looked for with names spelled a little differently and dates of birth mixed up; the Verifier sees why, and the same hold applies (§4.1, R17).
- Owner decided: a "Same person" choice for the Verifier, who picks the family the person belongs to; the other entry is held for good and that family is told to call the office (§4.1).
- Owner decided: at most 20 different numbers or emails refused a day from one internet connection; Administrators are told when one reaches it (§4.1).
- Owner decided: the Verifier compares the two entries side by side, is told what each choice does, sees what was already decided, and can undo it (§4.1).

**2026-12-10:**
- Owner decided: no WhatsApp check of mobile numbers for now (§4.1).
- Owner decided: every email entered must be verified with a one-time code sent by email and typed in by the family; a family cannot be sent to the office before that. Joining needs a verified email and one tap, "Join my family"; the typed-number check is withdrawn (§4.1).
- Fixes: only a person signed in with an email can change it; Self is linked to the account only when the emails match (§4.1).
- Gmail addresses with or without dots (or a "+" part) count as the same email (§4.1).
- Owner decided: a child who may be in another family is saved without telling the family; the Verifier sees a note on both families and clears it; nothing for that person is approved or paid until then, and the family may still apply (§4.1, R17).
- Development setups only (test sign-in on, never production): the email code is also shown on screen for testing (§4.1).
- Development setups only: Create test accounts on the sign-in page (only while there are none), and Rebuild or Remove on the Admin page (§4.1).
- Owner decided: nobody gets a staff role until a Verifier has accepted their family; the first Administrator and Verifier are set up from the server (§2.3).
- Fix: the person marked Self cannot be changed to another relation once anyone else's relation is recorded from them (§4.2).
- Owner decided: verifying a person's email closes, without asking, a family they started themselves that was never sent to the office and has no applications (§4.1).

**2026-12-08:**
- Owner decided: joining a family needs the Google email and the person's own mobile number to match the family's entry; 3 wrong numbers lock that account out of the entry until the family saves it again. Joining by email alone is withdrawn (§4.1, A3, R19).
- Owner decided: removing a person, or another member changing their email, takes their account out of the family at once; the person who starts a family is linked to their own Self entry (§4.1).
- Owner decided: an adult's own mobile number belongs to one family only; refusals are shown to the Verifier and deleted on acceptance; 5 refusals a day at most (§4.1).

**2026-11-29:**
- Owner decided: accepting families moves out of Review to its own Families page; the Verifier sees each family in full, including income and health details; accepted families stay viewable; each decision is kept in the family's history (§4.5).

**2026-11-24:**
- Security check: a family can have at most 5 data requests waiting at once (more are refused with a plain message until the office answers), so one account cannot flood the Administrators' inbox and bells. Answered requests do not count; the one-deletion-request-at-a-time rule stays (P11).
- Admin → Users: a separate page listing every account (name, email, role and title, family ID and its status, people and applications in the family, date joined), searched, filtered by role and family status, sorted by date joined or applications, 10 or 25 a page. No income, phone, address or documents. Opening a person shows their own page (owner: kept separate from Admin → People): role and title changed there, sign out everywhere, the family and its status, the people in it (relation, age, occupation, studies), its applications and data requests, and their latest 10 actions. No income, phone, address, date of birth or documents; each opening is recorded in the activity log. No "last signed in" (owner's decision: not recorded).
- Admin → Downloads: applications (by year and kind) and families (by status) for Excel, and the activity log with its own filters. They hold what a report needs only: no incomes, phone numbers, addresses, answers or documents. Each download is recorded in the activity log, without the data. Admin → Privacy laid out as settings cards.
- Owner decided: the bell for everyone (also families not yet accepted), with a short message when something new arrives; families are told about their registration and data requests, Verifiers about new applications and families, Administrators about new data requests (§12.1).
- Owner decided: no "Take the next one". Staff choose an application from the list and take it themselves (R68).
- Admin → Payments: every payment made, with totals by kind, filters (dates, scholarship or loan, bank transfer or cheque), 10 or 25 a page, and a download for Excel (CSV) of everything that matches. Each download is recorded in the activity log, without the data itself.
- Families' data requests are handled as an inbox (a list, and the open request with its decision); deleting asks for the family's ID to be typed (P11, P12).
- The activity log moved to its own page, laid out like a production log viewer, with pages, person and date filters and a live view (P16).
- Owner decided: the staff discussion on each application is removed (§7.2.1, R57–R61 withdrawn). Staff use the Team chat with `#APP-…` links instead.

**v0.4.1** (2026-11-15):
- Owner decided: no private one-to-one messages in the Team chat for now (R65).
- Owner decided: one person holds each application at a time; no staff takeovers (§7.1.2, R68–R72). §2.2 updated to match. Open questions Q27–Q29 added.

**v0.4** (2026-10-30):
- Added the staff Team chat with mentions, a team list and case links (§7.2.2, R62–R65).
- Team chat: reporting and hiding a message, an email when mentioned, and loading earlier messages (R66, R67).
- Added the staff discussion on each application (§7.2.1, R57–R61). The Verifier now reads the whole thread, so "committee discussion" was removed from the list of what the Verifier does not see.

**v0.3** (2026-10-28):
- Trustee and Treasurer merged into one role (§2.2).
- Household access changed to invite-by-email (§4.1, R19).
- R14 and R15 rewritten in plain words; membership is clearly separated from staff roles.
- Loan offer expiry and reduced-scholarship suggestions added (R26).
- Family head confirmed as a label only (H4).

**v0.2** (2026-10-28), after the owner's clarifications:
- DigiLocker, WhatsApp and mobile OTP set as next-phase; the notification service is built now.
- Family head decided by age (§4.4). The head is a label, not a role.
- Anyone in the household can add, edit and remove members (R11).
- Any member can apply; no cap; apply at any time (R3, R18). The application window was retired (R2, R4, R31).
- Added loan offer acceptance, with the "Offer made" and "Offer declined" statuses (R26).
- Stage layout confirmed (§6.3). Queue layout confirmed, role visibility still open (§7.1.1).
- Applicants can see the approver's profile; the content is open (§7.4).
- Notifications go to the applicant, not the family head (R29).
- Added the family verification approach (§4.5), the yearly check-up and membership explanations (R14, R15), where the audit log shows (§13.3), and the household and membership checks screen (§14.2).
- Added the Trustee vs Treasurer note (§2.2) and open questions Q17–Q26.

**v0.1** (2026-10-28): first draft.
