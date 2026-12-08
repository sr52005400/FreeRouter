const KEEPALIVE_COMMENT_BYTES = new TextEncoder().encode(': freerouter-keepalive\n\n');

export function createIdleProtectedStream(
  upstreamBody: ReadableStream<Uint8Array>,
  options: {
    idleTimeoutMs?: number;
    heartbeatIntervalMs?: number;
    onIdleTimeout?: () => void;
    onClientCancel?: () => void;
  } = {}
): ReadableStream<Uint8Array> {
  // Default 0 = unlimited stream idle window (suitable for long-running agentic loops)
  const idleTimeoutMs = options.idleTimeoutMs ?? 0;
  const heartbeatIntervalMs = options.heartbeatIntervalMs ?? 0;

  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  let closed = false;
  let lastByte: number | null = null;

  const clearIdleTimer = () => {
    if (idleTimer !== null) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  };

  const clearHeartbeatTimer = () => {
    if (heartbeatTimer !== null) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  };

  const cleanupTimers = () => {
    clearIdleTimer();
    clearHeartbeatTimer();
  };

  const resetIdleTimer = (controller: ReadableStreamDefaultController<Uint8Array>) => {
    clearIdleTimer();
    if (idleTimeoutMs <= 0) return;
    idleTimer = setTimeout(() => {
      if (closed) return;
      closed = true;
      cleanupTimers();
      options.onIdleTimeout?.();
      try {
        controller.error(new Error(`Upstream stream stalled with no data for ${idleTimeoutMs}ms.`));
      } catch {
        // stream already closed
      }
      void reader?.cancel().catch(() => {});
    }, idleTimeoutMs);
  };

  const startHeartbeat = (controller: ReadableStreamDefaultController<Uint8Array>) => {
    clearHeartbeatTimer();
    if (heartbeatIntervalMs <= 0) return;
    heartbeatTimer = setInterval(() => {
      if (closed) return;
      // Only emit SSE comment keepalive when at a clean line boundary and client is reading
      const atLineBoundary = lastByte === null || lastByte === 10;
      const hasBackpressure = controller.desiredSize !== null && controller.desiredSize <= 0;
      if (!atLineBoundary || hasBackpressure) return;
      try {
        controller.enqueue(KEEPALIVE_COMMENT_BYTES);
      } catch {
        // stream closed
      }
    }, heartbeatIntervalMs);
  };

  return new ReadableStream<Uint8Array>({
    start(controller) {
      reader = upstreamBody.getReader();
      resetIdleTimer(controller);
      startHeartbeat(controller);
    },
    async pull(controller) {
      if (!reader || closed) return;
      try {
        const { done, value } = await reader.read();
        if (closed) return;
        if (done) {
          closed = true;
          cleanupTimers();
          controller.close();
          return;
        }
        resetIdleTimer(controller);
        if (value && value.byteLength > 0) {
          lastByte = value[value.byteLength - 1] ?? lastByte;
          controller.enqueue(value);
        }
      } catch (err) {
        if (!closed) {
          closed = true;
          cleanupTimers();
          controller.error(err);
        }
      }
    },
    async cancel(reason) {
      if (!closed) {
        closed = true;
      }
      cleanupTimers();
      options.onClientCancel?.();
      try {
        await reader?.cancel(reason);
      } catch {
        // ignore upstream cancel errors
      }
    },
  });
}

export function createConnectAbortSignal(
  connectTimeoutMs: number,
  clientSignal?: AbortSignal
): {
  signal: AbortSignal;
  clearConnectTimeout: () => void;
  cleanup: () => void;
  wasConnectTimedOut: () => boolean;
} {
  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | null =
    connectTimeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort(new Error(`Upstream connection timed out after ${connectTimeoutMs}ms.`));
        }, connectTimeoutMs)
      : null;

  const onClientAbort = () => {
    controller.abort(clientSignal?.reason);
  };

  if (clientSignal) {
    if (clientSignal.aborted) {
      onClientAbort();
    } else {
      clientSignal.addEventListener('abort', onClientAbort, { once: true });
    }
  }

  const clearConnectTimeout = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const cleanup = () => {
    clearConnectTimeout();
    if (clientSignal) {
      clientSignal.removeEventListener('abort', onClientAbort);
    }
  };

  return {
    signal: controller.signal,
    clearConnectTimeout,
    cleanup,
    wasConnectTimedOut: () => timedOut,
  };
}
