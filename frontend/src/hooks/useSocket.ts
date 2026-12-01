import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSocketStore } from '@/stores/socketStore';
import { useQueueStore } from '@/stores/queueStore';
import type { ProcessingEvent } from '@/types';

/**
 * Subscribes to Socket.IO events and invalidates React Query caches accordingly.
 * Mount once at app root level.
 */
export function useSocket() {
  const { socket, connected, setProgress, clearProgress } = useSocketStore();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!socket) return;

    // Song processing updates
    const onProcessing = (event: ProcessingEvent) => {
      setProgress(event.songId, { progress: event.progress, message: event.message });
      queryClient.setQueryData(['song', event.songId], (old: unknown) => {
        if (!old || typeof old !== 'object') return old;
        return { ...(old as object), status: event.status, processing_error: event.message };
      });
    };

    const onSongReady = ({ songId }: { songId: string }) => {
      clearProgress(songId);
      queryClient.invalidateQueries({ queryKey: ['song', songId] });
      queryClient.invalidateQueries({ queryKey: ['songs'] });
      queryClient.invalidateQueries({ queryKey: ['library-stats'] });
    };

    const onSongError = ({ songId }: { songId: string }) => {
      clearProgress(songId);
      queryClient.invalidateQueries({ queryKey: ['song', songId] });
      queryClient.invalidateQueries({ queryKey: ['songs'] });
    };

    // songs added from a phone have to show up on the Queue page too
    const onQueueUpdated = () => {
      queryClient.invalidateQueries({ queryKey: ['queue'] });
      useQueueStore.getState().fetch();
    };

    socket.on('song:processing', onProcessing);
    socket.on('song:ready', onSongReady);
    socket.on('song:error', onSongError);
    socket.on('queue:updated', onQueueUpdated);

    return () => {
      socket.off('song:processing', onProcessing);
      socket.off('song:ready', onSongReady);
      socket.off('song:error', onSongError);
      socket.off('queue:updated', onQueueUpdated);
    };
  }, [socket, queryClient, setProgress, clearProgress]);

  return { connected };
}
