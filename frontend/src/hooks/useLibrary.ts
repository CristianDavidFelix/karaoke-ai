import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/utils/api';
import type { Song, PaginatedSongs, LibraryStats } from '@/types';

export interface LibraryFilters {
  q?: string;
  genre?: string;
  artist?: string;
  favorite?: boolean;
  status?: string;
  sort?: string;
  order?: 'ASC' | 'DESC';
  limit?: number;
  offset?: number;
}

export function useLibrary(filters: LibraryFilters = {}) {
  const queryClient = useQueryClient();

  const queryKey = ['songs', filters];

  const { data, isLoading, error } = useQuery<PaginatedSongs>({
    queryKey,
    queryFn: async () => {
      const params = new URLSearchParams();
      if (filters.q) params.set('q', filters.q);
      if (filters.genre) params.set('genre', filters.genre);
      if (filters.artist) params.set('artist', filters.artist);
      if (filters.status) params.set('status', filters.status);
      if (filters.favorite) params.set('favorite', 'true');
      params.set('sort', filters.sort ?? 'created_at');
      params.set('order', filters.order ?? 'DESC');
      params.set('limit', String(filters.limit ?? 200));
      params.set('offset', String(filters.offset ?? 0));
      const r = await api.get(`/api/songs?${params}`);
      return r.data;
    },
    refetchInterval: 20_000,
  });

  const toggleFavorite = useMutation({
    mutationFn: ({ id, value }: { id: string; value: boolean }) =>
      api.patch(`/api/songs/${id}`, { is_favorite: value }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['songs'] });
      queryClient.invalidateQueries({ queryKey: ['library-stats'] });
    },
  });

  const deleteSong = useMutation({
    mutationFn: (id: string) => api.delete(`/api/songs/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['songs'] });
      queryClient.invalidateQueries({ queryKey: ['library-stats'] });
    },
  });

  const songs = data?.songs ?? [];
  const total = data?.total ?? 0;
  const ready = songs.filter((s) => s.status === 'ready');
  const pending = songs.filter((s) => ['pending', 'processing'].includes(s.status));
  // without this they are in `songs` and in no group, so the library never
  // shows them and the song looks like it was never added
  const failed = songs.filter((s) => s.status === 'error');

  return {
    songs,
    ready,
    pending,
    failed,
    total,
    isLoading,
    error,
    toggleFavorite: (id: string, value: boolean) => toggleFavorite.mutate({ id, value }),
    deleteSong: (id: string) => deleteSong.mutate(id),
  };
}

export function useLibraryStats() {
  return useQuery<LibraryStats>({
    queryKey: ['library-stats'],
    queryFn: () => api.get('/api/library/stats').then((r) => r.data),
    refetchInterval: 15_000,
  });
}

export function useSong(id: string | undefined) {
  return useQuery<Song>({
    queryKey: ['song', id],
    queryFn: () => api.get(`/api/songs/${id}`).then((r) => r.data),
    enabled: !!id,
    // v5 passes the Query object here, not the data — reading `data.status`
    // always gave undefined, so a processing song never refreshed itself.
    refetchInterval: (query) => {
      const s = query.state.data?.status;
      return s === 'processing' || s === 'pending' ? 3000 : false;
    },
  });
}
