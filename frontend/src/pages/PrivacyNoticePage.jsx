// src/pages/PrivacyNoticePage.jsx — The privacy notice (spec P22; DPDP Act s.5, Rule 3)
//
// Open to everyone, signed in or not, so a family can read it before giving any details.
// When the wording changes, change NOTICE_VERSION here and in backend/models/index.js together:
// the version is recorded with each family's and each application's consent.

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { fetchPrivacyRequests } from '../services/familyService';
import { formatDate } from '../utils/applications';
import { PageHeader } from '../components/layout/PageHeader';

export const NOTICE_VERSION = '2026-12-17';
export const NOTICE_PATH = '/privacy/notice';

function Part({ title, children }) {
  return (
    <section className="border-t border-slate-800 pt-6">
      <h3 className="text-lg font-medium text-white">{title}</h3>
      <div className="mt-3 flex flex-col gap-3 text-sm leading-relaxed text-slate-300">{children}</div>
    </section>
  );
}

function List({ items }) {
  return (
    <ul className="flex flex-col gap-2 pl-5 list-disc marker:text-slate-500">
      {items.map((item, i) => <li key={i}>{item}</li>)}
    </ul>
  );
}

const WHO_SEES = [
  ['Your own family', 'Everything about your family, on the Family Hub and in Settings, under Privacy.'],
  ['Verifier (office volunteer)', 'The people in your family, their contact details and your documents, to check that your family and documents are real. They may phone you.'],
  ['Education Committee', 'Your applications and their documents, when an application reaches them, to decide it.'],
  ['Trustee / Treasurer', 'Applications that are approved, the amounts and the bank details, to make the payment.'],
  ['Administrator', 'Runs the portal, answers your requests about your data, and reads the record of who opened what.'],
];

export function PrivacyNoticePage() {
  const { user } = useAuth();
  const [contact, setContact] = useState(null);

  // The privacy contact the Administrator has set; it can only be read once signed in
  useEffect(() => {
    if (!user?.FamilyID) return;
    fetchPrivacyRequests().then((r) => setContact(r.privacyContact)).catch(() => {});
  }, [user?.FamilyID]);

  return (
    <div className="w-full animate-fade-in">
      <PageHeader
        context="Shree Bharapar Pragati Mandal"
        title="Privacy notice"
        description={`How we use your family’s information on Bharapar SETU. Version of ${formatDate(NOTICE_VERSION)}.`}
      />

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 flex flex-col gap-6 [&>*]:max-w-3xl">
        <p className="text-base leading-relaxed text-slate-200">
          Shree Bharapar Pragati Mandal is a trust. It runs this portal so that families can register and apply for education scholarships and loans.
          The Mandal decides how your information is used, and is responsible for it.
        </p>

        <Part title="What we collect">
          <List items={[
            <><span className="text-slate-100">When you sign in:</span> your name, email address and picture from your Google account.</>,
            <><span className="text-slate-100">About each person in your family:</span> name, relation, gender, date of birth, mobile number and email (for adults), level of education and faculty, occupation, marital status and insurance details. For adults: whether they are a member of Bharapar Pragati Mandal (and if so the department, and any committee position and term), and whether they have a BPM Lifetime membership. Blood group only if you choose to give it. For students: school or college and results.</>,
            <><span className="text-slate-100">About your family:</span> your home address, how many people are in the family, the nature of business and the colour of your ration card.</>,
            <><span className="text-slate-100">When you apply:</span> the course and its costs (including the school fees, bus, uniform and tuition that count, and the family’s own contribution), other scholarships, hostel or accommodation costs, whether the fees are already paid and when, how many years the parent has been a member of Bharapar Pragati Mandal, the results of the last three years, whether the family lives in a big city, owns a four-wheeler, owns a house or immovable property in the city, or carries on large-scale farming, the family’s income, the parents’ occupations, the bank account for the payment, and the documents you upload, such as marksheets, fee receipts, hostel or accommodation receipts and the Aadhaar card.</>,
            <><span className="text-slate-100">What staff do:</span> who opened which application or document, and when.</>,
            <><span className="text-slate-100">If you are on the Mandal’s staff:</span> the last time you used the portal, so the team list can show who is online now or was active today. Other staff see only those words, never the time. If you set yourself Busy or Away, other staff see that and when it ends; it is removed once it ends.</>,
            <><span className="text-slate-100">Numbers already registered:</span> if a mobile number or email you type is already registered in another family, we keep it, with your internet address in a scrambled form, for one day, only to limit how many can be tried.</>,
          ]} />
          <p>We never ask for your Aadhaar number, and we do not store it. You may upload a masked Aadhaar card, which hides most of the number.</p>
        </Part>

        <Part title="Why we use it">
          <List items={[
            'To register your family, and check that everyone in it is listed.',
            'To check each adult’s email: we email it a one-time code, which the person reads to the family member adding them. Then they can sign in with that email and join the family.',
            'To decide your scholarship and loan applications.',
            'To pay the amounts that are approved.',
            'To contact you about your family or an application.',
            'To keep the trust’s accounts, as the law requires.',
            'To keep the portal safe and to find out if something goes wrong.',
          ]} />
          <p>We do not sell your information, we do not use it for advertising, and we do not use it for anything else without asking you first.</p>
        </Part>

        <Part title="Who sees it">
          <p>Each person at the Mandal sees only what their step needs. Staff never handle an application from their own family.</p>
          <dl className="rounded-xl glass-panel divide-y divide-slate-800">
            {WHO_SEES.map(([who, what]) => (
              <div key={who} className="px-4 py-3 sm:grid sm:grid-cols-[12rem_1fr] sm:gap-4">
                <dt className="font-medium text-slate-100">{who}</dt>
                <dd className="mt-1 sm:mt-0">{what}</dd>
              </div>
            ))}
          </dl>
          <p>
            The portal runs on these services, which store or carry the information for the Mandal and may not use it for anything else:
            MongoDB Atlas (the database), Render (the server), Vercel (the website), Google (sign-in) and the email service.
          </p>
        </Part>

        <Part title="How long we keep it">
          <p>The Mandal has not yet fixed how long it keeps each kind of record. Until it does:</p>
          <List items={[
            'We keep your family’s details while your family is registered on the portal.',
            'You can ask us to delete them at any time (see “Your rights” below).',
            'If you give your email code to a family member who is adding you, a family you started yourself on the portal and never sent to the Mandal is deleted.',
            'Records of money the trust has paid out are kept as part of the trust’s accounts, which tax and trust law require.',
            'The record of who opened what is kept for at least one year.',
            'An application you started but did not send is deleted 6 months after it was last changed.',
          ]} />
          <p>When the periods are fixed, we will update this notice.</p>
        </Part>

        <Part title="Children">
          <p>
            For each child under 18, the adult adding them confirms they are the child’s parent or guardian and agrees to the Mandal using the child’s details.
            We record who agreed and when.
          </p>
        </Part>

        <Part title="Your rights">
          <List items={[
            'See and download everything the portal holds about your family.',
            'Ask us to correct something that is wrong or missing.',
            'Ask us to delete your family’s details. This also withdraws your agreement. It cannot be done while an application is still going, or after a loan has been paid out, and records of money paid are kept as above.',
            'Make a complaint about how your information is used.',
            'Sign out on every device, for example after using a shared or lost phone.',
          ]} />
          <p>
            You can do all of this in{' '}
            {user ? <Link to="/account/privacy" className="font-medium text-brand-300 hover:underline underline-offset-2">Settings, under Privacy</Link> : 'Settings, under Privacy'},
            which you open from your picture at the top of every screen once signed in. The office replies there.
          </p>
        </Part>

        <Part title="How we keep it safe">
          <p>
            Everyone must sign in. Each person sees only their own family, and staff only what their step needs. You are signed out after 30 minutes without use.
            We record when staff open an application or a document. Information travels over a secure connection and the database is encrypted.
          </p>
        </Part>

        <Part title="Questions and complaints">
          <p>
            Ask us first:{' '}
            {contact ? <span className="text-slate-100">{contact.name}, {contact.contact}</span> : <span className="text-slate-100">the Mandal office</span>}.
            You can also send a complaint from Settings, under Privacy.
          </p>
          <p>
            If you are not happy with our answer, you can complain to the <span className="text-slate-100">Data Protection Board of India</span>,
            set up by the Government of India under the Digital Personal Data Protection Act, 2023.
          </p>
        </Part>

        <Part title="Changes to this notice">
          <p>
            If we change this notice, the new version is shown here with its date. When you register your family, and each time you apply, you agree to the version shown at that time, and we record which one.
          </p>
        </Part>

        {!user && (
          <p className="border-t border-slate-800 pt-6 text-sm">
            <Link to="/" className="font-medium text-brand-300 hover:underline underline-offset-2">Back to sign in</Link>
          </p>
        )}
      </div>
    </div>
  );
}
