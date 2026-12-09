import { useCallback, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { queueApi } from '@/shared/lib/api';
import type {
  ExecutorConfig,
  QueuedMessage,
  QueueStatus,
  SteerQueueResponse,
} from 'shared/types';

interface UseSessionQueueInteractionOptions {
  /** Session ID for queue operations */
  sessionId: string | undefined;
  /** Poll queue status while a run is active so server FIFO drains reflect promptly */
  isRunning?: boolean;
}

interface UseSessionQueueInteractionResult {
  /** Whether at least one message is currently queued */
  isQueued: boolean;
  /** FIFO ordered queued messages for this session */
  queuedMessages: QueuedMessage[];
  /** Whether a queue mutation is in progress */
  isQueueLoading: boolean;
  /** Item id currently being steered/promoted */
  steeringItemId: string | null;
  /** Enqueue a message at the back of the FIFO queue */
  queueMessage: (
    message: string,
    executorConfig: ExecutorConfig
  ) => Promise<void>;
  /** Remove a specific queued message by id */
  removeQueuedItem: (itemId: string) => Promise<void>;
  /** Promote a queued message into an immediate live steer (or run now if idle) */
  steerQueuedItem: (itemId: string) => Promise<SteerQueueResponse | undefined>;
  /** Clear all queued messages */
  cancelQueue: () => Promise<void>;
  /** Refresh queue status from server */
  refreshQueueStatus: () => Promise<void>;
}

const QUEUE_STATUS_KEY = 'queue-status';

/**
 * Hook to manage FIFO queue & click-to-steer interaction for session messages.
 * Uses TanStack Query for caching and mutation handling.
 */
export function useSessionQueueInteraction({
  sessionId,
  isRunning = false,
}: UseSessionQueueInteractionOptions): UseSessionQueueInteractionResult {
  const queryClient = useQueryClient();
  const [steeringItemId, setSteeringItemId] = useState<string | null>(null);

  const { data: queueStatus = { status: 'empty' as const }, refetch } =
    useQuery<QueueStatus>({
      queryKey: [QUEUE_STATUS_KEY, sessionId],
      queryFn: () => queueApi.getStatus(sessionId!),
      enabled: !!sessionId,
      refetchInterval: isRunning ? 3000 : false,
    });

  const queuedMessages: QueuedMessage[] =
    queueStatus.status === 'queued' ? queueStatus.messages : [];
  const isQueued = queuedMessages.length > 0;

  const queueMutation = useMutation({
    mutationFn: ({
      message,
      executorConfig,
    }: {
      message: string;
      executorConfig: ExecutorConfig;
    }) =>
      queueApi.queue(sessionId!, {
        message,
        executor_config: executorConfig,
      }),
    onSuccess: (status) => {
      queryClient.setQueryData([QUEUE_STATUS_KEY, sessionId], status);
    },
  });

  const removeItemMutation = useMutation({
    mutationFn: (itemId: string) => queueApi.removeItem(sessionId!, itemId),
    onSuccess: (status) => {
      queryClient.setQueryData([QUEUE_STATUS_KEY, sessionId], status);
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () => queueApi.cancel(sessionId!),
    onSuccess: (status) => {
      queryClient.setQueryData([QUEUE_STATUS_KEY, sessionId], status);
    },
  });

  const queueMessage = useCallback(
    async (message: string, executorConfig: ExecutorConfig) => {
      if (!sessionId) return;
      await queueMutation.mutateAsync({
        message,
        executorConfig,
      });
    },
    [sessionId, queueMutation]
  );

  const removeQueuedItem = useCallback(
    async (itemId: string) => {
      if (!sessionId) return;
      await removeItemMutation.mutateAsync(itemId);
    },
    [sessionId, removeItemMutation]
  );

  const steerQueuedItem = useCallback(
    async (itemId: string): Promise<SteerQueueResponse | undefined> => {
      if (!sessionId) return undefined;
      setSteeringItemId(itemId);
      try {
        const res = await queueApi.steerItem(sessionId, itemId);
        queryClient.setQueryData([QUEUE_STATUS_KEY, sessionId], res.queue);
        return res;
      } finally {
        setSteeringItemId((prev) => (prev === itemId ? null : prev));
      }
    },
    [sessionId, queryClient]
  );

  const cancelQueue = useCallback(async () => {
    if (!sessionId) return;
    await cancelMutation.mutateAsync();
  }, [sessionId, cancelMutation]);

  const refreshQueueStatus = useCallback(async () => {
    if (!sessionId) return;
    await refetch();
  }, [sessionId, refetch]);

  return {
    isQueued,
    queuedMessages,
    isQueueLoading:
      queueMutation.isPending ||
      removeItemMutation.isPending ||
      cancelMutation.isPending,
    steeringItemId,
    queueMessage,
    removeQueuedItem,
    steerQueuedItem,
    cancelQueue,
    refreshQueueStatus,
  };
}
