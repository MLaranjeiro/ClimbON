import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type CSSProperties } from 'react';
import {
  ChevronDown,
  Flame,
  MapPin,
  Mountain,
  Play,
  Plus,
  Sparkles,
  Target,
  Trash2,
  Trophy,
  Video,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Avatar } from '../components/Avatar';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ErrorAlert } from '../components/ErrorAlert';
import { useAuth } from '../context/auth';
import { BETA_VIDEO_BUCKET, betaVideoPathFromUrl } from '../lib/betaVideos';
import { computeWeeklyStreak, countClimbsPerGrade, getDistinctSends, getWeekStart, parseLocalDate } from '../lib/climbStats';
import { GRADE_SWATCH_BORDER, getGradeBadgeClasses, getGradeColorHex, getHighestGrade } from '../lib/grades';
import { getErrorMessage, logError } from '../lib/errors';
import { supabase } from '../lib/supabase';
import type { RouteGrade, SendType } from '../types';

interface SendRow {
  id: number;
  date_completed: string;
  send_type: SendType;
  attempts: number;
  route: {
    id: number;
    route_name: string;
    grade: RouteGrade;
    styles: string[];
    gym: { gym_name: string; slug: string } | null;
  } | null;
}

const SEND_TYPE_LABELS: Record<SendType, string> = {
  flash: 'Flash',
  send: 'Send',
  repeat: 'Repeat',
  attempt: 'Attempt',
};

interface BetaRow {
  id: number;
  description_text: string | null;
  video_url: string | null;
  created_at: string;
  route: { id: number; route_name: string } | null;
}

function isThisMonth(dateStr: string) {
  const date = parseLocalDate(dateStr);
  const now = new Date();
  return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth();
}

function isWithinLastMonths(dateStr: string, months: number) {
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - months);
  return parseLocalDate(dateStr) >= cutoff;
}

type GradePeriod = 'week' | 'month' | '3months' | 'all';

const GRADE_PERIOD_OPTIONS: { value: GradePeriod; label: string }[] = [
  { value: 'week', label: 'This Week' },
  { value: 'month', label: 'This Month' },
  { value: '3months', label: 'Last 3 Months' },
  { value: 'all', label: 'All Time' },
];

function isThisWeek(dateStr: string) {
  return getWeekStart(parseLocalDate(dateStr)) === getWeekStart(new Date());
}

function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function formatRelativeDate(dateStr: string): string {
  const date = parseLocalDate(dateStr);
  const diffDays = Math.round((startOfDay(new Date()) - startOfDay(date)) / (24 * 60 * 60 * 1000));
  if (diffDays <= 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays} days ago`;
  if (diffDays < 35) {
    const weeks = Math.round(diffDays / 7);
    return `${weeks} week${weeks > 1 ? 's' : ''} ago`;
  }
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function getStatValueClass(value: string | number, muted?: boolean): string {
  if (muted) return 'text-sm font-semibold text-gray-700 truncate';
  const length = String(value).length;
  if (length > 14) return 'text-lg font-extrabold tracking-tight text-gray-900 truncate';
  if (length > 10) return 'text-2xl font-extrabold tracking-tight text-gray-900 truncate';
  return 'text-3xl font-extrabold tracking-tight text-gray-900 truncate';
}

// Uses the tinted grade badge colours rather than white text on the solid tape colour,
// which falls below WCAG contrast for most grades (e.g. 3.3:1 on V3 green).
function getGradeSolidBadgeProps(grade: RouteGrade): { className: string; style?: CSSProperties } {
  return { className: getGradeBadgeClasses(grade) };
}

export function Dashboard() {
  const { user, profile, gymMemberships, homeGym } = useAuth();
  const [gradePeriod, setGradePeriod] = useState<GradePeriod>('all');
  const [gradePeriodMenuOpen, setGradePeriodMenuOpen] = useState(false);
  const [deletingBetaId, setDeletingBetaId] = useState<number | null>(null);
  const [deleteBetaError, setDeleteBetaError] = useState<string | null>(null);
  const [betaToDelete, setBetaToDelete] = useState<BetaRow | null>(null);
  const queryClient = useQueryClient();

  const { data: sends, isLoading: sendsLoading } = useQuery({
    queryKey: ['sends', user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('sends')
        .select(
          'id, date_completed, send_type, attempts, route:routes(id, route_name, grade, styles, gym:gyms(gym_name, slug))',
        )
        .eq('user_id', user!.id)
        .order('date_completed', { ascending: false });
      if (error) throw error;
      return data as unknown as SendRow[];
    },
  });

  const { data: betas, isLoading: betasLoading } = useQuery({
    queryKey: ['beta', user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('beta')
        .select('id, description_text, video_url, created_at, route:routes(id, route_name)')
        .eq('user_id', user!.id)
        // The dashboard lists the climber's beta videos; text-only beta stays on the route pages
        .not('video_url', 'is', null)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data as unknown as BetaRow[];
    },
  });

  // Runs once the climber confirms in the ConfirmDialog
  async function deleteBeta(beta: BetaRow) {
    setDeletingBetaId(beta.id);
    setDeleteBetaError(null);

    // Remove the row first: if the file delete then fails, the worst case is an
    // unreferenced file in storage rather than a beta post with a dead video link.
    const { error } = await supabase.from('beta').delete().eq('id', beta.id);
    if (error) {
      setDeletingBetaId(null);
      setBetaToDelete(null);
      setDeleteBetaError(getErrorMessage(error, 'Couldn’t delete that beta. Please try again.'));
      logError('dashboard.beta-delete', error, { betaId: beta.id });
      return;
    }

    const videoPath = betaVideoPathFromUrl(beta.video_url);
    if (videoPath) {
      const { error: storageError } = await supabase.storage.from(BETA_VIDEO_BUCKET).remove([videoPath]);
      if (storageError) logError('dashboard.beta-video-delete', storageError, { betaId: beta.id, videoPath });
    }

    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['beta', user?.id] }),
      beta.route ? queryClient.invalidateQueries({ queryKey: ['route-beta', beta.route.id] }) : null,
    ]);
    setDeletingBetaId(null);
    setBetaToDelete(null);
  }

  // Attempts are logged for session history (Recent activity) but shouldn't inflate
  // completion stats or grade milestones — those only count actual sends.
  const completedSends = (sends ?? []).filter((s) => s.send_type !== 'attempt');

  // A route sent multiple times only counts once toward totals and the grade
  // distribution. Streak stays on the raw list below since re-sending something still
  // counts as climbing that day.
  const distinctSends = getDistinctSends(completedSends);

  const totalClimbs = distinctSends.length;
  const grades = distinctSends.map((s) => s.route?.grade).filter((g): g is RouteGrade => !!g);
  const highestGrade = getHighestGrade(grades);
  const climbsThisWeek = distinctSends.filter((s) => isThisWeek(s.date_completed)).length;
  const gradesThisWeek = distinctSends
    .filter((s) => isThisWeek(s.date_completed))
    .map((s) => s.route?.grade)
    .filter((g): g is RouteGrade => !!g);
  const highestGradeThisWeek = getHighestGrade(gradesThisWeek);
  const climbsThisMonth = distinctSends.filter((s) => isThisMonth(s.date_completed)).length;
  const gradesThisMonth = distinctSends
    .filter((s) => isThisMonth(s.date_completed))
    .map((s) => s.route?.grade)
    .filter((g): g is RouteGrade => !!g);
  const highestGradeThisMonth = getHighestGrade(gradesThisMonth);
  const weeklyStreak = computeWeeklyStreak(completedSends.map((s) => s.date_completed));

  const gymSendCounts = new Map<string, number>();
  for (const s of distinctSends) {
    const name = s.route?.gym?.gym_name;
    if (name) gymSendCounts.set(name, (gymSendCounts.get(name) ?? 0) + 1);
  }
  let mostFrequentGym: string | null = null;
  let mostFrequentGymCount = 0;
  for (const [name, count] of gymSendCounts) {
    if (count > mostFrequentGymCount) {
      mostFrequentGym = name;
      mostFrequentGymCount = count;
    }
  }
  const activeGym = homeGym?.gym_name ?? mostFrequentGym;

  const periodSends = distinctSends.filter((s) => {
    if (gradePeriod === 'week') return isThisWeek(s.date_completed);
    if (gradePeriod === 'month') return isThisMonth(s.date_completed);
    if (gradePeriod === '3months') return isWithinLastMonths(s.date_completed, 3);
    return true;
  });
  const chartGrades = periodSends.map((s) => s.route?.grade).filter((g): g is RouteGrade => !!g);
  const climbsPerGrade = countClimbsPerGrade(chartGrades);

  const memberSince = profile?.created_at
    ? new Date(profile.created_at).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })
    : null;
  const roleLabel = profile?.is_platform_admin
    ? 'Platform admin'
    : gymMemberships.length > 0
      ? `${gymMemberships.length} gym${gymMemberships.length > 1 ? 's' : ''} managed`
      : 'Climber';

  const statTiles: {
    label: string;
    value: string | number;
    caption?: string;
    icon: typeof Trophy;
    tint: string;
    iconTint: string;
    chipBg: string;
    muted?: boolean;
  }[] = [
    {
      label: 'Hardest Climb',
      value: highestGrade ?? '—',
      icon: Trophy,
      tint: 'bg-amber-50 border-amber-100',
      iconTint: 'text-amber-900',
      chipBg: 'bg-amber-500/15',
    },
    {
      label: 'Total Sends',
      value: totalClimbs,
      icon: Mountain,
      tint: 'bg-blue-50 border-blue-100',
      iconTint: 'text-blue-900',
      chipBg: 'bg-blue-500/15',
    },
    {
      label: 'Weekly Streak',
      value: weeklyStreak,
      caption: weeklyStreak === 0 ? 'Start your streak today' : undefined,
      icon: Flame,
      tint: 'bg-orange-50 border-orange-100',
      iconTint: 'text-orange-900',
      chipBg: 'bg-orange-500/15',
      muted: weeklyStreak === 0,
    },
    {
      label: 'Home Gym',
      value: activeGym ?? '—',
      icon: MapPin,
      tint: 'bg-teal-50 border-teal-100',
      iconTint: 'text-teal-900',
      chipBg: 'bg-teal-500/15',
    },
  ];

  return (
    <div className="max-w-[1400px] mx-auto space-y-6">
      <section className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="relative bg-surface-900 px-6 sm:px-8 py-4 sm:py-5 overflow-hidden">
          <div className="absolute -top-16 -left-10 w-48 h-48 bg-brand-500/25 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute -top-16 right-0 w-56 h-56 bg-brand-600/20 rounded-full blur-3xl pointer-events-none" />
          <div
            className="absolute inset-0 pointer-events-none text-white/[0.05]"
            style={{ backgroundImage: 'radial-gradient(currentColor 1px, transparent 1px)', backgroundSize: '16px 16px' }}
          />

          <div className="relative flex items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <Avatar
                src={profile?.avatar_url}
                name={profile?.username}
                size={48}
                className="shrink-0 ring-2 ring-brand-500 ring-offset-2 ring-offset-surface-900"
              />
              <div className="min-w-0">
                <h1 className="text-lg font-bold text-white truncate">{profile?.username}</h1>
                <p className="text-sm text-slate-300 truncate">
                  {roleLabel}
                  {memberSince && <> · Member since {memberSince}</>}
                </p>
              </div>
            </div>

            <Link
              to={homeGym ? `/gyms/${homeGym.slug}` : '/gyms'}
              className="inline-flex items-center justify-center gap-2 rounded-full shrink-0 bg-brand-600 text-white font-bold py-2.5 px-5 shadow-sm shadow-brand-900/30 hover:bg-brand-700 transition-colors duration-200"
            >
              <Plus className="w-4 h-4" />
              <span className="hidden sm:inline">Log a Send</span>
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 sm:p-5">
          {statTiles.map(({ label, value, caption, icon: Icon, tint, iconTint, chipBg, muted }) => (
            <div key={label} className={`flex flex-col justify-between rounded-xl border p-4 ${tint}`}>
              <div className="flex items-center gap-2 mb-2">
                <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${chipBg}`}>
                  <Icon className={`w-4 h-4 ${iconTint}`} />
                </div>
                <span className="text-xs font-medium text-gray-700">{label}</span>
              </div>
              <div
                className={getStatValueClass(value, muted)}
                title={typeof value === 'string' ? value : undefined}
              >
                {value}
              </div>
              {caption && <p className="text-xs text-gray-700 mt-0.5 truncate">{caption}</p>}
            </div>
          ))}
        </div>
      </section>

      <div className="grid lg:grid-cols-[minmax(0,1fr)_340px] gap-6 items-stretch">
        <div className="space-y-6">
          <section className="card-light">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-lg font-bold text-gray-900">Grade Distribution</h2>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setGradePeriodMenuOpen((open) => !open)}
                  className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-200 transition-colors"
                >
                  {GRADE_PERIOD_OPTIONS.find((o) => o.value === gradePeriod)?.label}
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
                {gradePeriodMenuOpen && (
                  <>
                    <div className="fixed inset-0 z-40" onClick={() => setGradePeriodMenuOpen(false)} />
                    <div className="absolute right-0 top-full mt-1 w-40 rounded-lg border border-slate-200 bg-white shadow-lg py-1 z-50">
                      {GRADE_PERIOD_OPTIONS.map((option) => (
                        <button
                          key={option.value}
                          type="button"
                          onClick={() => {
                            setGradePeriod(option.value);
                            setGradePeriodMenuOpen(false);
                          }}
                          className={`w-full text-left px-3 py-1.5 text-sm hover:bg-gray-50 ${
                            option.value === gradePeriod ? 'text-brand-600 font-semibold' : 'text-gray-700'
                          }`}
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
            {chartGrades.length === 0 ? (
              <p className="text-gray-600 text-sm">No sends logged yet.</p>
            ) : (
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={climbsPerGrade} margin={{ top: 8, right: 28, left: 0, bottom: 0 }} barSize={36}>
                  <defs>
                    {climbsPerGrade.map((row) => {
                      const hex = getGradeColorHex(row.grade);
                      return (
                        <linearGradient key={row.grade} id={`gradeGrad-${row.grade}`} x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={hex} stopOpacity={1} />
                          <stop offset="100%" stopColor={hex} stopOpacity={0.55} />
                        </linearGradient>
                      );
                    })}
                  </defs>
                  <CartesianGrid vertical={false} stroke="#e2e8f0" strokeDasharray="3 3" />
                  <XAxis dataKey="grade" stroke="#334155" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis allowDecimals={false} stroke="#64748b" fontSize={11} tickLine={false} axisLine={false} width={20} />
                  <Tooltip
                    contentStyle={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 8 }}
                    labelStyle={{ color: '#111827' }}
                    cursor={{ fill: '#f8fafc' }}
                  />
                  <Bar dataKey="count" radius={[8, 8, 0, 0]}>
                    {climbsPerGrade.map((row) => (
                      <Cell
                        key={row.grade}
                        fill={`url(#gradeGrad-${row.grade})`}
                        stroke={row.count > 0 ? GRADE_SWATCH_BORDER : 'none'}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </section>

          <section className="card-light">
            <h2 className="text-lg font-bold text-gray-900 mb-3">Uploaded beta</h2>
            {deleteBetaError && (
              <div className="mb-3">
                <ErrorAlert message={deleteBetaError} light />
              </div>
            )}
            {betasLoading ? (
              <p className="text-gray-600 text-sm">Loading…</p>
            ) : !betas || betas.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-gray-200 py-10 text-center">
                <div className="w-11 h-11 rounded-full bg-gray-100 flex items-center justify-center">
                  <Video className="w-5 h-5 text-gray-400" />
                </div>
                <p className="text-sm font-medium text-gray-700">No beta videos uploaded yet</p>
                <p className="text-xs text-gray-600 max-w-xs">
                  Add a video when you log a climb to show other climbers how you sent it.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-gray-200" aria-label="Uploaded beta videos">
                {betas.map((beta) => {
                  const routeName = beta.route?.route_name ?? 'Unknown route';
                  return (
                    <li key={beta.id} className="flex items-center gap-2 py-2 text-sm">
                      <Video className="w-4 h-4 shrink-0 text-gray-600" aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate font-medium text-gray-900">{routeName}</span>
                      <a
                        href={beta.video_url ?? undefined}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`Show video for ${routeName}`}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-brand-600 hover:bg-brand-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                      >
                        <Play className="w-3.5 h-3.5" aria-hidden="true" />
                        Show video
                      </a>
                      <button
                        type="button"
                        onClick={() => setBetaToDelete(beta)}
                        disabled={deletingBetaId === beta.id}
                        aria-label={`Delete beta video for ${routeName}`}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-red-900 hover:bg-red-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500 disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        {deletingBetaId === beta.id ? 'Deleting…' : 'Delete'}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {betaToDelete && (
              <ConfirmDialog
                title="Delete beta video?"
                confirmLabel="Delete video"
                busy={deletingBetaId === betaToDelete.id}
                onConfirm={() => deleteBeta(betaToDelete)}
                onCancel={() => setBetaToDelete(null)}
              >
                Your beta video for <strong>{betaToDelete.route?.route_name ?? 'this route'}</strong> will be removed
                from the route page and deleted from storage. This can&apos;t be undone.
              </ConfirmDialog>
            )}
          </section>

          <section className="card-light">
            <h2 className="text-lg font-bold text-gray-900 mb-3 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-brand-600" />
              Recommended routes
            </h2>
            <div className="flex items-center gap-3 rounded-xl border-2 border-dashed border-gray-200 py-6 px-4">
              <div className="w-11 h-11 rounded-full bg-brand-50 flex items-center justify-center shrink-0">
                <Sparkles className="w-5 h-5 text-brand-600" />
              </div>
              <div>
                <p className="text-sm font-medium text-gray-700">Planned for post-capstone development</p>
                <p className="text-xs text-gray-600 mt-1">
                  ClimbON will continue as a personal project. Recommendations will suggest routes near your
                  current grade that you haven't climbed yet.
                </p>
              </div>
            </div>
          </section>
        </div>

        <section className="card-light flex flex-col lg:sticky lg:top-6">
          <div>
            <h3 className="text-xs font-semibold text-gray-600 uppercase tracking-wide mb-2">This Week</h3>
            <dl className="space-y-2 mb-4">
              <div className="flex items-center justify-between text-sm">
                <dt className="text-gray-600">Climbs</dt>
                <dd className="font-semibold text-gray-900">{climbsThisWeek}</dd>
              </div>
              <div className="flex items-center justify-between text-sm">
                <dt className="text-gray-600">Highest grade</dt>
                <dd className="font-semibold text-gray-900">{highestGradeThisWeek ?? '—'}</dd>
              </div>
            </dl>

            <h3 className="text-xs font-semibold text-gray-600 uppercase tracking-wide mb-2 pt-3 border-t border-gray-200">
              This Month
            </h3>
            <dl className="space-y-2">
              <div className="flex items-center justify-between text-sm">
                <dt className="text-gray-600">Climbs</dt>
                <dd className="font-semibold text-gray-900">{climbsThisMonth}</dd>
              </div>
              <div className="flex items-center justify-between text-sm">
                <dt className="text-gray-600">Highest grade</dt>
                <dd className="font-semibold text-gray-900">{highestGradeThisMonth ?? '—'}</dd>
              </div>
            </dl>
          </div>

          <div className="pt-6 mt-6 border-t border-gray-200">
            <h2 className="text-lg font-bold text-gray-900 mb-3">Recent activity</h2>
            {sendsLoading ? (
              <p className="text-gray-600 text-sm">Loading…</p>
            ) : !sends || sends.length === 0 ? (
              <p className="text-gray-600 text-sm">No climbs logged yet.</p>
            ) : (
              <div className="space-y-2">
                {sends.slice(0, 5).map((send) => {
                  const isAttempt = send.send_type === 'attempt';
                  const rowContent = (
                    <>
                      {send.route?.grade ? (
                        <span
                          className={
                            isAttempt
                              ? 'w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold shrink-0 bg-white text-gray-600 border-2 border-dashed border-gray-300'
                              : `w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${getGradeSolidBadgeProps(send.route.grade).className}`
                          }
                          style={isAttempt ? undefined : getGradeSolidBadgeProps(send.route.grade).style}
                        >
                          {send.route.grade}
                        </span>
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-gray-100 flex items-center justify-center shrink-0 text-xs text-gray-700">
                          —
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-gray-900 truncate">
                          {send.route?.route_name ?? 'Unknown route'}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                          <span
                            className={`badge shrink-0 ${isAttempt ? 'bg-gray-100 text-gray-700' : 'bg-emerald-50 text-emerald-900'}`}
                          >
                            {SEND_TYPE_LABELS[send.send_type]}
                            {send.attempts > 1 ? ` · ${send.attempts}${send.attempts >= 4 ? '+' : ''}x` : ''}
                          </span>
                          {send.route?.styles?.slice(0, 2).map((style) => (
                            <span key={style} className="badge bg-gray-100 text-gray-700 shrink-0">
                              {style}
                            </span>
                          ))}
                        </div>
                      </div>
                      <div className="ml-auto flex flex-col items-end gap-1 shrink-0 text-right">
                        <span className="text-xs text-gray-600">{formatRelativeDate(send.date_completed)}</span>
                        {send.route?.gym?.gym_name && (
                          <span className="flex items-center gap-1 text-xs text-gray-600">
                            <MapPin className="w-3 h-3 shrink-0" />
                            {send.route.gym.gym_name}
                          </span>
                        )}
                      </div>
                    </>
                  );
                  const rowClasses =
                    'flex items-center gap-3 rounded-lg border border-gray-200 px-3 py-2.5 hover:border-slate-300 hover:bg-slate-50/50 transition-all';
                  const gymSlug = send.route?.gym?.slug;
                  const routeId = send.route?.id;

                  if (gymSlug && routeId) {
                    return (
                      <Link
                        key={send.id}
                        to={`/gyms/${gymSlug}/climbs/${routeId}`}
                        className={`${rowClasses} cursor-pointer`}
                      >
                        {rowContent}
                      </Link>
                    );
                  }
                  return (
                    <div key={send.id} className={rowClasses}>
                      {rowContent}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="pt-6 mt-6 border-t border-gray-200 flex-1 flex flex-col">
            <h2 className="text-lg font-bold text-gray-900 mb-3 flex items-center gap-2">
              <Target className="w-4 h-4 text-brand-600" />
              Current goals
            </h2>
            <div className="flex-1 flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-gray-200 p-5 text-center">
              <div className="w-10 h-10 mx-auto rounded-full bg-brand-50 flex items-center justify-center mb-2">
                <Target className="w-5 h-5 text-brand-600" />
              </div>
              <p className="text-sm font-medium text-gray-700">Goal tracking is coming soon</p>
              <p className="text-xs text-gray-600 mt-1">
                Set monthly grade targets and watch your progress bar fill in as you send.
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
