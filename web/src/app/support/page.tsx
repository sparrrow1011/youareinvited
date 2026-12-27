'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useState } from 'react';
import { Arrow, Lines, PageHead, PageShell, SectionHead } from '@/components/bidden/Editorial';
import { FAQ_ITEMS, GUIDE_CARDS } from '@/app/support/content';

const SUPPORT_EMAIL = process.env.NEXT_PUBLIC_SUPPORT_EMAIL || 'support@youare-invited.com';
const SUPPORT_WHATSAPP_URL = process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP_URL || '';
const CHECKLIST_STORAGE_KEY = 'yai_support_checklist_v1';

const CHECKLIST_ITEMS = [
  { id: 'event', label: 'Create your first event' },
  { id: 'template', label: 'Upload and map an invitation template' },
  { id: 'guests', label: 'Import or add guests manually' },
  { id: 'security', label: 'Set the security PIN and test staff access' },
  { id: 'share', label: 'Open one invite and test the guest experience' },
];

const GUIDE_LINKS: Record<string, string> = {
  'csv-guide': '/csv-import-guide',
  'template-guide': '/template-design-guide',
};

const buildMailtoUrl = (subject: string, body: string) =>
  `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

const buildWhatsAppUrl = (message: string) => {
  if (!SUPPORT_WHATSAPP_URL) return '';
  const separator = SUPPORT_WHATSAPP_URL.includes('?') ? '&' : '?';
  return `${SUPPORT_WHATSAPP_URL}${separator}text=${encodeURIComponent(message)}`;
};

export default function SupportPage() {
  const [checklist, setChecklist] = useState<Record<string, boolean>>({});
  const [contactForm, setContactForm] = useState({
    subject: '',
    eventName: '',
    message: '',
  });
  const [bugForm, setBugForm] = useState({
    title: '',
    severity: 'medium',
    steps: '',
    expected: '',
    actual: '',
  });

  useEffect(() => {
    const raw = window.localStorage.getItem(CHECKLIST_STORAGE_KEY);
    if (!raw) return;

    try {
      setChecklist(JSON.parse(raw));
    } catch {
      window.localStorage.removeItem(CHECKLIST_STORAGE_KEY);
    }
  }, []);

  useEffect(() => {
    if (Object.keys(checklist).length === 0) return;
    window.localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(checklist));
  }, [checklist]);

  const completedChecklistCount = CHECKLIST_ITEMS.filter((item) => checklist[item.id]).length;

  const toggleChecklist = (id: string) => {
    setChecklist((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleContactSubmit = (event: FormEvent) => {
    event.preventDefault();
    const subject = `[Support] ${contactForm.subject || 'Organizer help request'}`;
    const body = [
      'Support request',
      '',
      `Event name: ${contactForm.eventName || 'Not provided'}`,
      '',
      contactForm.message || 'No message provided.',
    ].join('\n');

    window.location.href = buildMailtoUrl(subject, body);
  };

  const handleBugSubmit = (event: FormEvent) => {
    event.preventDefault();
    const subject = `[Bug Report] ${bugForm.title || 'Organizer issue report'}`;
    const body = [
      'Bug report',
      '',
      `Severity: ${bugForm.severity}`,
      '',
      'Steps to reproduce:',
      bugForm.steps || 'Not provided',
      '',
      'Expected result:',
      bugForm.expected || 'Not provided',
      '',
      'Actual result:',
      bugForm.actual || 'Not provided',
    ].join('\n');

    window.location.href = buildMailtoUrl(subject, body);
  };

  const openWhatsAppSupport = () => {
    const url = buildWhatsAppUrl('Hello support team, I need help with my event setup.');
    if (url) {
      window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }

    window.location.href = buildMailtoUrl(
      '[Support] WhatsApp support request',
      'Hello support team,\n\nI would like help with my event setup.'
    );
  };

  return (
    <PageShell>
      <PageHead
        ghost="Support"
        label="Support centre"
        title={
          <>
            Help for every step,
            <br />
            <em>right up to the door.</em>
          </>
        }
        lead="Guides for setting up, answers to common problems, and a direct line to us when you need one."
        small
      >
        <div className="fx-actions">
          <button type="button" onClick={openWhatsAppSupport} className="fx-pill" style={{ border: 0, cursor: 'pointer' }}>
            {SUPPORT_WHATSAPP_URL ? 'WhatsApp support' : 'Email support'}
            <Arrow />
          </button>
          <Link href="/support/status" className="fx-link">
            System status
            <Arrow />
          </Link>
        </div>
        <nav className="fx-jump" aria-label="On this page">
          <a href="#checklist">Checklist</a>
          <a href="#guides">Guides</a>
          <a href="#faq">FAQ</a>
          <a href="#contact">Contact</a>
          <a href="#bugs">Report a bug</a>
        </nav>
      </PageHead>

      <section id="checklist" className="fx-sec" aria-labelledby="sp-check">
        <div className="fx-grid2">
          <div>
            <p className="fx-lbl">Getting started</p>
            <h2 id="sp-check" className="fx-h2 fx-rv">
              <Lines>
                Before you
                <br />
                <em>go live.</em>
              </Lines>
            </h2>
            <p className="fx-body">Tick these off as you go. We keep your progress on this device.</p>
            <p className="fx-count" style={{ marginTop: '2rem' }}>
              {completedChecklistCount} <small>/ {CHECKLIST_ITEMS.length} done</small>
            </p>
          </div>
          <ul className="fx-check">
            {CHECKLIST_ITEMS.map((item) => (
              <li key={item.id}>
                <button type="button" aria-pressed={!!checklist[item.id]} onClick={() => toggleChecklist(item.id)}>
                  <span className="fx-check-box" aria-hidden="true">
                    <svg viewBox="0 0 12 12">
                      <path d="M2.5 6.2 5 8.6 9.6 3.4" />
                    </svg>
                  </span>
                  <span>{item.label}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section id="guides" className="fx-sec fx-sec-paper" aria-labelledby="sp-guides">
        <SectionHead
          id="sp-guides"
          label="Guides"
          title={
            <>
              Set-up,
              <br />
              <em>step by step.</em>
            </>
          }
        />
        <div className="fx-grid3 fx-sec-bd">
          {GUIDE_CARDS.map((guide) => (
            <article key={guide.id} className="fx-card">
              <h3>{guide.title}</h3>
              <ol className="fx-steps fx-steps-plain fx-steps-sm">
                {guide.steps.map((step) => (
                  <li key={step}>
                    <p>{step}</p>
                  </li>
                ))}
              </ol>
              {GUIDE_LINKS[guide.id] && (
                <div className="fx-actions" style={{ marginTop: '1.4rem' }}>
                  <Link href={GUIDE_LINKS[guide.id]} className="fx-link">
                    Read the guide
                    <Arrow />
                  </Link>
                </div>
              )}
            </article>
          ))}
        </div>
      </section>

      <section id="faq" className="fx-sec" aria-labelledby="sp-faq">
        <SectionHead
          id="sp-faq"
          label="FAQ"
          title={
            <>
              Common
              <br />
              <em>questions.</em>
            </>
          }
          body="The problems hosts run into most, and how to fix them."
        />
        <div className="fx-faq fx-sec-bd">
          {FAQ_ITEMS.map((item, i) => (
            <details key={item.question} open={i === 0}>
              <summary>
                <i>{String(i + 1).padStart(2, '0')}</i>
                <span>{item.question}</span>
              </summary>
              <p className="fx-faq-a">{item.answer}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="fx-sec fx-sec-paper" aria-label="Contact and bug reports">
        <div className="fx-grid2">
          <div id="contact" className="fx-card">
            <p className="fx-lbl">Contact</p>
            <h3>Ask us anything</h3>
            <form onSubmit={handleContactSubmit} className="fx-form">
              <div className="fx-field">
                <label htmlFor="support-subject">Subject</label>
                <input
                  id="support-subject"
                  name="subject"
                  type="text"
                  autoComplete="off"
                  value={contactForm.subject}
                  onChange={(event) => setContactForm((prev) => ({ ...prev, subject: event.target.value }))}
                  required
                  placeholder="Help setting up guest invites"
                  className="fx-input"
                />
              </div>
              <div className="fx-field">
                <label htmlFor="support-event-name">
                  Event name <small>(optional)</small>
                </label>
                <input
                  id="support-event-name"
                  name="event-name"
                  type="text"
                  autoComplete="off"
                  value={contactForm.eventName}
                  onChange={(event) => setContactForm((prev) => ({ ...prev, eventName: event.target.value }))}
                  placeholder="Amara & Daniel’s wedding"
                  className="fx-input"
                />
              </div>
              <div className="fx-field">
                <label htmlFor="support-message">Message</label>
                <textarea
                  id="support-message"
                  name="message"
                  autoComplete="off"
                  rows={6}
                  value={contactForm.message}
                  onChange={(event) => setContactForm((prev) => ({ ...prev, message: event.target.value }))}
                  required
                  placeholder="What is stuck, what you expected, and whether your event is soon."
                  className="fx-input"
                />
              </div>
              <div className="fx-actions" style={{ marginTop: '0.4rem' }}>
                <button type="submit" className="fx-btn fx-btn-solid">
                  Email support
                </button>
                <button type="button" onClick={openWhatsAppSupport} className="fx-btn">
                  {SUPPORT_WHATSAPP_URL ? 'Open WhatsApp' : 'Use email instead'}
                </button>
              </div>
            </form>
          </div>

          <div id="bugs" className="fx-card">
            <p className="fx-lbl">Bug report</p>
            <h3>Something not working?</h3>
            <form onSubmit={handleBugSubmit} className="fx-form">
              <div className="fx-field">
                <label htmlFor="bug-title">What went wrong</label>
                <input
                  id="bug-title"
                  name="issue-title"
                  type="text"
                  autoComplete="off"
                  value={bugForm.title}
                  onChange={(event) => setBugForm((prev) => ({ ...prev, title: event.target.value }))}
                  required
                  placeholder="CSV import fails with a valid file"
                  className="fx-input"
                />
              </div>
              <div className="fx-field">
                <label htmlFor="bug-severity">How serious</label>
                <select
                  id="bug-severity"
                  name="severity"
                  autoComplete="off"
                  value={bugForm.severity}
                  onChange={(event) => setBugForm((prev) => ({ ...prev, severity: event.target.value }))}
                  className="fx-input"
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </select>
              </div>
              <div className="fx-field">
                <label htmlFor="bug-steps">Steps to repeat it</label>
                <textarea
                  id="bug-steps"
                  name="steps-to-reproduce"
                  autoComplete="off"
                  rows={4}
                  value={bugForm.steps}
                  onChange={(event) => setBugForm((prev) => ({ ...prev, steps: event.target.value }))}
                  required
                  placeholder={'1. Open the event page\n2. Import the CSV\n3. Confirm the upload'}
                  className="fx-input"
                />
              </div>
              <div className="fx-grid2" style={{ gap: 18 }}>
                <div className="fx-field">
                  <label htmlFor="bug-expected">What you expected</label>
                  <textarea
                    id="bug-expected"
                    name="expected-result"
                    autoComplete="off"
                    rows={3}
                    value={bugForm.expected}
                    onChange={(event) => setBugForm((prev) => ({ ...prev, expected: event.target.value }))}
                    required
                    className="fx-input"
                  />
                </div>
                <div className="fx-field">
                  <label htmlFor="bug-actual">What happened</label>
                  <textarea
                    id="bug-actual"
                    name="actual-result"
                    autoComplete="off"
                    rows={3}
                    value={bugForm.actual}
                    onChange={(event) => setBugForm((prev) => ({ ...prev, actual: event.target.value }))}
                    required
                    className="fx-input"
                  />
                </div>
              </div>
              <div className="fx-actions" style={{ marginTop: '0.4rem' }}>
                <button type="submit" className="fx-btn fx-btn-solid">
                  Send bug report
                </button>
              </div>
            </form>
          </div>
        </div>
      </section>
    </PageShell>
  );
}
