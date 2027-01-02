import Link from 'next/link';
import { Children, Fragment, isValidElement, type CSSProperties, type ReactNode } from 'react';
import NavBar from '@/components/NavBar';
import PublicSiteFooter from '@/components/PublicSiteFooter';
import './editorial.css';

/** Shared building blocks for the public bidden pages. Styles live in ./editorial.css (scoped to .fx). */

export function Arrow() {
  return (
    <svg className="fx-arrow" viewBox="0 0 20 10" aria-hidden="true">
      <path d="M1 5h18M14.6 1.2 19 5l-4.4 3.8" />
    </svg>
  );
}

/**
 * Splits a headline at its <br /> tags into masked lines that slide up into view
 * (`.fx-ln` in editorial.css). Page titles play on load; headings marked `fx-rv`
 * play when scrolled into view (PageTransitions adds `is-in`).
 */
export function Lines({ children }: { children: ReactNode }) {
  let nodes = Children.toArray(children);
  const only = nodes[0];
  if (nodes.length === 1 && isValidElement<{ children?: ReactNode }>(only) && only.type === Fragment) {
    nodes = Children.toArray(only.props.children);
  }
  const lines: ReactNode[][] = [[]];
  nodes.forEach((n) => {
    if (isValidElement(n) && n.type === 'br') lines.push([]);
    else lines[lines.length - 1].push(n);
  });
  return (
    <>
      {lines.map((line, i) => (
        <span key={i} className="fx-ln" style={{ '--i': i } as CSSProperties}>
          <span>{line}</span>
        </span>
      ))}
    </>
  );
}

export function PageShell({ children }: { children: ReactNode }) {
  return (
    <div className="bidden fx">
      <NavBar />
      <main>{children}</main>
      <PublicSiteFooter />
    </div>
  );
}

type CtaLink = { href: string; label: string; external?: boolean; download?: boolean };

function Cta({ link, className }: { link: CtaLink; className: string }) {
  const inner = (
    <>
      {link.label}
      <Arrow />
    </>
  );
  // a file is not a page: a plain link, so Next doesn't try to prefetch it
  if (link.download) return <a href={link.href} download className={className}>{inner}</a>;
  return (
    <Link href={link.href} className={className} {...(link.external ? { target: '_blank', rel: 'noreferrer' } : {})}>
      {inner}
    </Link>
  );
}

function CtaRow({ primary, secondary }: { primary?: CtaLink; secondary?: CtaLink }) {
  if (!primary && !secondary) return null;
  return (
    <div className="fx-actions">
      {primary && (
        <Cta link={primary} className="fx-pill" />
      )}
      {secondary && (
        <Cta link={secondary} className="fx-link" />
      )}
    </div>
  );
}

type PageHeadProps = {
  id?: string;
  ghost: string;
  label: string;
  title: ReactNode;
  lead?: ReactNode;
  primary?: CtaLink;
  secondary?: CtaLink;
  /** Extra content under the lead (meta line, jump links, buttons). */
  children?: ReactNode;
  art?: ReactNode;
  small?: boolean;
};

export function PageHead({ id = 'fx-h1', ghost, label, title, lead, primary, secondary, children, art, small }: PageHeadProps) {
  return (
    <section className={`fx-head${art ? ' has-art' : ''}`} aria-labelledby={id}>
      <p className="fx-ghost" aria-hidden="true">
        {ghost}
      </p>
      <div className="fx-head-copy">
        <p className="fx-lbl">{label}</p>
        <h1 id={id} className={`fx-hl${small ? ' fx-hl-sm' : ''}`}>
          <Lines>{title}</Lines>
        </h1>
        {lead && <p className="fx-lead">{lead}</p>}
        <CtaRow primary={primary} secondary={secondary} />
        {children}
      </div>
      {art && <div className="fx-head-art">{art}</div>}
    </section>
  );
}

type SectionHeadProps = { id: string; label: string; title: ReactNode; body?: ReactNode };

export function SectionHead({ id, label, title, body }: SectionHeadProps) {
  return (
    <div className="fx-sec-hd">
      <div>
        <p className="fx-lbl">{label}</p>
        <h2 id={id} className="fx-h2 fx-rv">
          <Lines>{title}</Lines>
        </h2>
      </div>
      {body && <p className="fx-body">{body}</p>}
    </div>
  );
}
