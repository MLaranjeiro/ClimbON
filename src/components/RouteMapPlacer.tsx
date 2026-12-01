import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type MouseEvent } from 'react';
import { getErrorMessage, logError } from '../lib/errors';
import { GRADE_SWATCH_BORDER, getGradeColorHex, getGradePinBorderHex } from '../lib/grades';
import { supabase } from '../lib/supabase';
import type { RouteGrade } from '../types';
import { ErrorAlert } from './ErrorAlert';

interface MapRouteRow {
  id: number;
  route_name: string;
  grade: RouteGrade;
  section_id: number | null;
  map_x: number | null;
  map_y: number | null;
}

interface SectionRow {
  id: number;
  section_name: string;
  image_url: string | null;
}

// Lets a route setter, gym admin or platform admin pin each active route to a spot on
// the gym's map image (F3.3). Positions are stored as percentages of the image size so
// pins stay in place at any screen width. Shared by the admin dashboard's Map tab and
// the platform admin's gym editor; the query keys match the editor's so both views
// share one cache.
export function RouteMapPlacer({ gymId, mapImageUrl }: { gymId: number; mapImageUrl: string }) {
  const queryClient = useQueryClient();

  const { data: sections } = useQuery({
    queryKey: ['gym-sections-full', gymId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('sections')
        .select('id, section_name, image_url')
        .eq('gym_id', gymId)
        .order('section_name');
      if (error) throw error;
      return data as SectionRow[];
    },
  });

  const { data: mapRoutes, isLoading: mapRoutesLoading } = useQuery({
    queryKey: ['gym-routes-full', gymId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('routes')
        .select('id, route_name, grade, section_id, map_x, map_y')
        .eq('gym_id', gymId)
        .eq('status', 'active')
        .order('route_name');
      if (error) throw error;
      return data as MapRouteRow[];
    },
  });

  const [placingRouteId, setPlacingRouteId] = useState<number | null>(null);
  const [placeError, setPlaceError] = useState<string | null>(null);
  const [routeWallFilter, setRouteWallFilter] = useState<number | null>(null);
  const [routeSearch, setRouteSearch] = useState('');

  async function invalidate() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['gym-routes-full', gymId] }),
      // The climber-facing map and gym overview read their own queries; refresh them too.
      queryClient.invalidateQueries({ queryKey: ['gym-routes-map', gymId] }),
      queryClient.invalidateQueries({ queryKey: ['gym-routes-overview', gymId] }),
    ]);
  }

  async function placeOnMap(e: MouseEvent<HTMLImageElement>) {
    if (placingRouteId == null) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.min(100, Math.max(0, ((e.clientX - rect.left) / rect.width) * 100));
    const y = Math.min(100, Math.max(0, ((e.clientY - rect.top) / rect.height) * 100));

    setPlaceError(null);
    const { error } = await supabase.from('routes').update({ map_x: x, map_y: y }).eq('id', placingRouteId);
    setPlacingRouteId(null);

    if (error) {
      setPlaceError(getErrorMessage(error));
      logError('route-map-placer.place-route', error, { gymId, routeId: placingRouteId });
      return;
    }

    await invalidate();
  }

  async function clearPosition(id: number) {
    setPlaceError(null);
    const { error } = await supabase.from('routes').update({ map_x: null, map_y: null }).eq('id', id);
    if (error) {
      setPlaceError(getErrorMessage(error));
      logError('route-map-placer.clear-position', error, { gymId, routeId: id });
      return;
    }
    await invalidate();
  }

  const placingRoute = mapRoutes?.find((r) => r.id === placingRouteId);

  return (
    <section className="card-light">
      <h2 className="text-lg font-bold text-gray-900 mb-1">Place routes on the map</h2>
      <p className="text-sm text-gray-600 mb-4">
        Walls are already labeled in the map image itself — pick a wall, then click "Place on map" next to a route
        and click the map where it is.
      </p>
      {placeError && (
        <div className="mb-3">
          <ErrorAlert message={placeError} light />
        </div>
      )}
      <p className="sr-only" aria-live="polite">
        {placingRoute ? `Placing ${placingRoute.route_name}. Click the map where the route is.` : ''}
      </p>
      <div className="grid lg:grid-cols-[1fr_260px] gap-4">
        <div className="relative">
          <img
            src={mapImageUrl}
            alt="Gym map"
            data-testid="route-placement-map"
            onClick={placeOnMap}
            className={`w-full rounded-lg border border-gray-200 ${placingRouteId != null ? 'cursor-crosshair' : ''}`}
          />
          {(mapRoutes ?? [])
            .filter((r) => r.map_x != null && r.map_y != null)
            .map((r) => (
              <div
                key={r.id}
                data-testid="route-pin"
                className="absolute -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full border-2 shadow pointer-events-none"
                style={{
                  left: `${r.map_x}%`,
                  top: `${r.map_y}%`,
                  backgroundColor: getGradeColorHex(r.grade),
                  borderColor: getGradePinBorderHex(r.grade),
                }}
                title={`${r.route_name} (${r.grade})`}
              />
            ))}
        </div>
        <div className="space-y-2">
          <select
            className="input-field-light text-sm"
            aria-label="Filter routes by wall"
            value={routeWallFilter ?? ''}
            onChange={(e) => setRouteWallFilter(e.target.value ? Number(e.target.value) : null)}
          >
            <option value="">All walls</option>
            {(sections ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.section_name}
              </option>
            ))}
          </select>
          <input
            type="search"
            className="input-field-light text-sm"
            placeholder="Search routes…"
            aria-label="Search routes to place"
            value={routeSearch}
            onChange={(e) => setRouteSearch(e.target.value)}
          />
          <div className="space-y-2 max-h-96 overflow-y-auto">
            {mapRoutesLoading ? (
              <p className="text-sm text-gray-600">Loading…</p>
            ) : (
              (() => {
                const filtered = (mapRoutes ?? [])
                  .filter((r) => routeWallFilter == null || r.section_id === routeWallFilter)
                  .filter((r) => r.route_name.toLowerCase().includes(routeSearch.toLowerCase()));
                if (filtered.length === 0) {
                  return <p className="text-sm text-gray-600">No routes match.</p>;
                }
                const notPlaced = filtered.filter((r) => r.map_x == null);
                const placed = filtered.filter((r) => r.map_x != null);

                const renderRoute = (r: MapRouteRow) => (
                  <div
                    key={r.id}
                    data-testid="placement-route"
                    className="flex items-center justify-between gap-2 rounded-lg border border-gray-200 px-3 py-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0 border"
                        style={{ backgroundColor: getGradeColorHex(r.grade), borderColor: GRADE_SWATCH_BORDER }}
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-gray-900 truncate">{r.route_name}</p>
                        <p className="text-xs text-gray-600">
                          {r.grade} · {r.map_x != null ? 'Placed' : 'Not placed'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setPlacingRouteId(r.id)}
                        aria-pressed={placingRouteId === r.id}
                        className={`text-xs font-medium ${
                          placingRouteId === r.id ? 'text-brand-600' : 'text-gray-600 hover:text-brand-600'
                        }`}
                      >
                        {placingRouteId === r.id ? 'Click the map…' : 'Place on map'}
                        <span className="sr-only">: {r.route_name}</span>
                      </button>
                      {r.map_x != null && (
                        <button
                          type="button"
                          onClick={() => clearPosition(r.id)}
                          className="text-xs font-medium text-gray-600 hover:text-red-900"
                        >
                          Clear
                          <span className="sr-only"> map position: {r.route_name}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );

                return (
                  <>
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide text-gray-600 mb-1.5">
                        Not placed ({notPlaced.length})
                      </p>
                      {notPlaced.length === 0 ? (
                        <p className="text-sm text-gray-600 italic">All routes placed.</p>
                      ) : (
                        <div className="space-y-2">{notPlaced.map(renderRoute)}</div>
                      )}
                    </div>
                    <div className="mt-4">
                      <p className="text-xs font-semibold uppercase tracking-wide text-gray-600 mb-1.5">
                        Placed ({placed.length})
                      </p>
                      {placed.length === 0 ? (
                        <p className="text-sm text-gray-600 italic">No routes placed yet.</p>
                      ) : (
                        <div className="space-y-2">{placed.map(renderRoute)}</div>
                      )}
                    </div>
                  </>
                );
              })()
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
