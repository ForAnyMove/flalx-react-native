import { logError, logInfo, logWarn } from "../../utils/log_util";
import { getSessionToken } from "../auth/authStorage";

// Must comfortably undercut typical proxy/load-balancer idle timeouts (AWS
// ALB/nginx/Heroku router defaults are commonly 60s) — this is the likely
// cause of the prod "connection just disappears" reports this heartbeat is
// meant to catch, since periodic outbound traffic alone keeps most of those
// timers from firing.
const HEARTBEAT_INTERVAL_MS = 25000;
// No inbound traffic at all (a PONG or otherwise) for this long => treat the
// socket as a zombie and force a reconnect. Kept above 2x the heartbeat
// interval so one delayed/dropped pong doesn't trigger a false reconnect.
const STALE_TIMEOUT_MS = 60000;
const RECONNECT_BASE_DELAY_MS = 1000;
const RECONNECT_MAX_DELAY_MS = 30000;
// Server close code for a rejected session token — retrying with the same
// credentials would just loop.
const UNAUTHORIZED_CLOSE_CODE = 4401;

// Without a token (production web) the backend authenticates the handshake by
// the `app_session` cookie, which requires the same (sub)domain.
function buildWsUrl(sessionToken, serverUrl) {
  const isSecure = /^https:\/\//.test(serverUrl) || /^wss:\/\//.test(serverUrl);
  const host = serverUrl.replace(/^https?:\/\//, '').replace(/^wss?:\/\//, '');
  const query = sessionToken ? `?token=${encodeURIComponent(sessionToken)}` : '';
  return `${isSecure ? 'wss' : 'ws'}://${host}/${query}`;
}

/**
 * Self-reconnecting WebSocket wrapper with an application-level heartbeat.
 *
 * The heartbeat is deliberately backend-agnostic: liveness is judged on ANY
 * inbound message resetting the staleness clock, not specifically a
 * `{type:'PONG'}` reply — so this can't misfire into a reconnect loop just
 * because the backend doesn't (yet) implement a pong handler for the
 * `{type:'PING'}` frames sent here. ASSUMED wire shape, not confirmed against
 * real backend source — flag/update if the backend uses something else.
 * Adding a real PONG reply server-side would sharpen stale-detection down to
 * the heartbeat interval instead of relying on whatever else happens to
 * arrive; without it, this still helps by generating periodic outbound
 * traffic (see the interval comment above).
 *
 * Reconnects with exponential backoff (1s → 30s cap, no jitter) on any
 * close/error/detected-stale event, until `disconnect()` is called — except a
 * 4401 close (session token rejected), which stops reconnecting.
 */
export function connectWebSocket({ serverUrl, onMessage, onStatusChange }) {
  let ws = null;
  let heartbeatTimer = null;
  let reconnectTimer = null;
  let reconnectAttempt = 0;
  let lastActivityAt = Date.now();
  let stopped = false;

  const clearHeartbeat = () => {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  };

  const clearReconnectTimer = () => {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };

  const scheduleReconnect = () => {
    if (stopped) return;
    clearReconnectTimer();
    const delay = Math.min(RECONNECT_BASE_DELAY_MS * 2 ** reconnectAttempt, RECONNECT_MAX_DELAY_MS);
    reconnectAttempt += 1;
    logInfo(`WebSocket reconnecting in ${delay}ms (attempt ${reconnectAttempt})`);
    reconnectTimer = setTimeout(connect, delay);
  };

  const startHeartbeat = () => {
    clearHeartbeat();
    lastActivityAt = Date.now();
    heartbeatTimer = setInterval(() => {
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      if (Date.now() - lastActivityAt > STALE_TIMEOUT_MS) {
        logInfo('WebSocket heartbeat stale — no inbound traffic, forcing reconnect');
        ws.close(); // triggers onclose -> scheduleReconnect
        return;
      }
      try {
        ws.send(JSON.stringify({ type: 'PING' }));
      } catch (error) {
        logError('WebSocket ping failed:', error);
      }
    }, HEARTBEAT_INTERVAL_MS);
  };

  const connect = async () => {
    if (stopped) return;
    clearReconnectTimer();
    // Read on every attempt so a reconnect always uses the current token.
    const sessionToken = await getSessionToken();
    if (stopped) return; // disconnect() may have run while reading the token
    const wsUrl = buildWsUrl(sessionToken, serverUrl);
    // Never log wsUrl — it carries the session token.
    logInfo(`Connecting to WebSocket at ${serverUrl}`);
    ws = new WebSocket(wsUrl);

    ws.onopen = () => {
      logInfo('WebSocket connected');
      reconnectAttempt = 0;
      startHeartbeat();
      onStatusChange?.(true);
    };

    ws.onmessage = (event) => {
      lastActivityAt = Date.now();
      let data;
      try {
        data = JSON.parse(event.data);
      } catch (error) {
        logError('WebSocket message parse failed:', error);
        return;
      }
      if (data?.type === 'PONG') return; // heartbeat ack, nothing to route
      onMessage(data);
    };

    ws.onclose = (event) => {
      logInfo('WebSocket disconnected');
      clearHeartbeat();
      onStatusChange?.(false);
      if (event?.code === UNAUTHORIZED_CLOSE_CODE) {
        logWarn('WebSocket session token rejected (4401) — not reconnecting');
        return;
      }
      scheduleReconnect();
    };

    ws.onerror = (error) => {
      // onclose always follows onerror here — reconnect is scheduled there
      // only, to avoid double-scheduling.
      logWarn('WebSocket error (will reconnect):', error?.message || 'connection aborted');
    };
  };

  connect();

  return {
    disconnect: () => {
      stopped = true;
      clearHeartbeat();
      clearReconnectTimer();
      if (ws) {
        ws.onclose = null; // an intentional close must not trigger a reconnect
        ws.close();
      }
    },
  };
}
