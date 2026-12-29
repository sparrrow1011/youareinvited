import Link from 'next/link';
import Wordmark from '@/components/bidden/Wordmark';

type WorkspaceNavLink = {
  icon: string;
  label: string;
  href: string;
  active?: boolean;
};

type WorkspaceSecondaryAction = {
  icon: string;
  label: string;
  href?: string;
  onClick?: () => void;
};

type OrganizerWorkspaceSidebarProps = {
  identityName: string;
  identityMeta: string;
  avatarInitial: string;
  brandLogoUrl?: string;
  navLinks: readonly WorkspaceNavLink[];
  primaryAction?: React.ReactNode;
  secondaryActions?: readonly WorkspaceSecondaryAction[];
};

export default function OrganizerWorkspaceSidebar({
  identityName,
  identityMeta,
  avatarInitial,
  brandLogoUrl = '',
  navLinks,
  primaryAction,
  secondaryActions = [],
}: OrganizerWorkspaceSidebarProps) {
  return (
    <aside className="ba-side">
      <Link href="/" aria-label="bidden home" className="ba-side-logo">
        <Wordmark clipId="wm-sidebar" />
      </Link>

      <div className="ba-side-id">
        {brandLogoUrl ? (
          <img src={brandLogoUrl} alt={`${identityName} logo`} className="ba-avatar-img" />
        ) : (
          <span className="ba-avatar" aria-hidden="true">{avatarInitial}</span>
        )}
        <div className="min-w-0">
          <p className="ba-side-name">{identityName}</p>
          <p className="ba-side-meta">{identityMeta}</p>
        </div>
      </div>

      <nav className="ba-side-nav" aria-label="Workspace">
        {navLinks.map(({ icon, label, href, active }) => (
          <Link key={label} href={href} className="ba-side-link" aria-current={active ? 'page' : undefined}>
            <span className="material-symbols-outlined" aria-hidden="true">{icon}</span>
            <span>{label}</span>
          </Link>
        ))}
      </nav>

      {primaryAction && <div className="ba-side-cta">{primaryAction}</div>}

      {secondaryActions.length > 0 && (
        <div className="ba-side-foot">
          {secondaryActions.map(({ icon, label, href, onClick }) => (
            href ? (
              <Link key={label} href={href} className="ba-side-link">
                <span className="material-symbols-outlined" aria-hidden="true">{icon}</span>
                <span>{label}</span>
              </Link>
            ) : (
              <button key={label} type="button" onClick={onClick} className="ba-side-link">
                <span className="material-symbols-outlined" aria-hidden="true">{icon}</span>
                <span>{label}</span>
              </button>
            )
          ))}
        </div>
      )}
    </aside>
  );
}
