import Link from 'next/link';

type WorkspaceNavLink = {
  icon: string;
  label: string;
  href: string;
  active?: boolean;
};

type OrganizerWorkspaceHeaderProps = {
  children: React.ReactNode;
  navLinks?: readonly WorkspaceNavLink[];
};

export default function OrganizerWorkspaceHeader({
  children,
  navLinks = [],
}: OrganizerWorkspaceHeaderProps) {
  return (
    <header className="ba-head">
      {children}

      {navLinks.length > 0 && (
        <div className="lg:hidden px-4 sm:px-6 pb-4 overflow-x-auto">
          <div className="ba-chips">
            {navLinks.map(({ icon, label, href, active }) => (
              <Link key={label} href={href} className="ba-chip" aria-current={active ? 'page' : undefined}>
                <span className="material-symbols-outlined" aria-hidden="true">{icon}</span>
                <span>{label}</span>
              </Link>
            ))}
          </div>
        </div>
      )}
    </header>
  );
}
