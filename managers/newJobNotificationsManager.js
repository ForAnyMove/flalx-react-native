import { useCallback, useEffect, useState } from 'react';
import {
  getNewJobNotificationsStatus,
  setNewJobNotificationsStatus,
} from '../src/api/notifications';
import { logError } from '../utils/log_util';

export default function newJobNotificationsManager({ session, user }) {
  const [enabled, setEnabled] = useState(true);
  const [loading, setLoading] = useState(false);

  const isAuthenticated = Boolean(session?.token);
  const isBusiness = user?.current?.account_type === 'business';
  const userId = user?.current?.id;

  const refresh = useCallback(async () => {
    if (!isAuthenticated || !isBusiness) return;
    setLoading(true);
    try {
      const data = await getNewJobNotificationsStatus(session);
      if (typeof data?.enabled === 'boolean') {
        setEnabled(data.enabled);
      }
    } catch (error) {
      logError('Error refreshing new job notifications setting:', error);
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, isBusiness, userId]);

  useEffect(() => {
    if (!isAuthenticated) {
      setEnabled(true);
      return;
    }
    if (typeof user?.current?.new_job_notifications_enabled === 'boolean') {
      setEnabled(user.current.new_job_notifications_enabled);
    }
    if (isBusiness) {
      refresh();
    }
  }, [isAuthenticated, isBusiness, userId, refresh]);

  const toggle = useCallback(
    async (nextValue) => {
      const targetValue = typeof nextValue === 'boolean' ? nextValue : !enabled;
      const previousValue = enabled;
      setEnabled(targetValue);
      setLoading(true);
      try {
        const res = await setNewJobNotificationsStatus(session, targetValue);
        if (typeof res?.enabled === 'boolean') {
          setEnabled(res.enabled);
          user?.patchLocal?.({ new_job_notifications_enabled: res.enabled });
        }
      } catch (error) {
        setEnabled(previousValue);
        logError('Failed to toggle new job notifications:', error);
      } finally {
        setLoading(false);
      }
    },
    [enabled, session, user]
  );

  return {
    enabled,
    loading,
    toggle,
    refresh,
  };
}
