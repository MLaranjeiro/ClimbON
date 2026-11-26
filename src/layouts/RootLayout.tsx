import { Building2, ShieldCog, User } from 'lucide-react';
import { type ComponentType } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import icon from '../assets/climbon-icon.png';
import { AppUserMenu } from '../components/AppUserMenu';
import { HomeGymNav } from '../components/HomeGymNav';
import { useAuth } from '../context/auth';
import { hasAnyGymRole } from '../lib/permissions';

interface NavItem {
  to: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  end?: boolean;
}

export function RootLayout() {
  const { profile, gymMemberships } = useAuth();

  const trailingItems: NavItem[] = [];
  if (hasAnyGymRole(gymMemberships)) {
    trailingItems.push({ to: '/admin', label: 'Admin', icon: ShieldCog });
  }
  if (profile?.is_platform_admin) {
    trailingItems.push({ to: '/platform/gyms', label: 'Manage Gyms', icon: Building2 });
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <header className="sticky top-0 z-10 bg-surface-900 border-b border-surface-700">
        <div className="flex items-center gap-2 sm:gap-6 max-w-[1400px] mx-auto px-3 sm:px-4 h-16">
          <Link to="/" className="flex items-center gap-2 shrink-0">
            <img src={icon} alt="" className="h-9 w-auto" />
            <span className="hidden sm:inline text-lg font-semibold text-white">ClimbON</span>
          </Link>

          <nav className="flex min-w-0 items-center gap-1 overflow-x-auto" aria-label="Main">
            <NavLink
              to="/"
              end
              className={({ isActive }) =>
                `flex items-center gap-2 rounded-md px-2.5 sm:px-3 py-2 text-sm font-medium transition-colors ${
                  isActive ? 'bg-white/10 text-white' : 'text-gray-300 hover:bg-white/10 hover:text-white'
                }`
              }
            >
              <User className="w-4 h-4 shrink-0" />
              <span className="sr-only md:not-sr-only">Dashboard</span>
            </NavLink>

            <HomeGymNav />

            {trailingItems.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  `flex items-center gap-2 rounded-md px-2.5 sm:px-3 py-2 text-sm font-medium transition-colors ${
                    isActive ? 'bg-white/10 text-white' : 'text-gray-300 hover:bg-white/10 hover:text-white'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="sr-only md:not-sr-only">{label}</span>
              </NavLink>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-1 ml-auto">
            <AppUserMenu />
          </div>
        </div>
      </header>
      <main className="flex-1 overflow-y-auto bg-slate-50 px-4 sm:px-6 py-6 sm:py-8">
        <Outlet />
      </main>
    </div>
  );
}
