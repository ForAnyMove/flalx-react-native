import { useCallback, useEffect, useState } from 'react';
import {
  getNotificationSettings,
  setNotificationSettings,
} from '../src/api/notifications';
import { logError } from '../utils/log_util';

// General notifications switch (covers all notifications). The narrower
// new-job setting lives separately in newJobNotificationsManager.
export default function notificationSettingsManager({ session, user }) {
  const [enabled, setEnabled] = useState(true);
  const [loading, setLoading] = useState(false);

  const isAuthenticated = Boolean(session?.token);
  const userId = user?.current?.id;

  const refresh = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    try {
      const data = await getNotificationSettings(session);
      if (typeof data?.enabled === 'boolean') {
        setEnabled(data.enabled);
      }
    } catch (error) {
      logError('Error refreshing notification settings:', error);
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, userId]);

  useEffect(() => {
    if (!isAuthenticated) {
      setEnabled(true);
      return;
    }
    refresh();
  }, [isAuthenticated, userId, refresh]);

  const toggle = useCallback(
    async (nextValue) => {
      const targetValue = typeof nextValue === 'boolean' ? nextValue : !enabled;
      const previousValue = enabled;
      setEnabled(targetValue);
      setLoading(true);
      try {
        const res = await setNotificationSettings(session, targetValue);
        if (typeof res?.enabled === 'boolean') {
          setEnabled(res.enabled);
        }
      } catch (error) {
        setEnabled(previousValue);
        logError('Failed to toggle notifications:', error);
      } finally {
        setLoading(false);
      }
    },
    [enabled, session]
  );

  return {
    enabled,
    loading,
    toggle,
    refresh,
  };
}
