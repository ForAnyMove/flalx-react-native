import { fetchWithSession } from './apiBase';
import { logError } from '../../utils/log_util';

/**
 * GET /api/notifications/new-jobs
 * Returns { enabled: boolean }
 */
export async function getNewJobNotificationsStatus(session) {
  try {
    const response = await fetchWithSession({
      session,
      endpoint: '/api/notifications/new-jobs',
      method: 'GET',
    });
    return response.data;
  } catch (error) {
    logError('Error fetching new job notifications status:', error);
    throw error;
  }
}

/**
 * PUT /api/notifications/new-jobs
 * Body: { enabled: boolean }
 * Returns { success: boolean, enabled: boolean }
 */
export async function setNewJobNotificationsStatus(session, enabled) {
  try {
    const response = await fetchWithSession({
      session,
      endpoint: '/api/notifications/new-jobs',
      method: 'PUT',
      data: { enabled: Boolean(enabled) },
    });
    return response.data;
  } catch (error) {
    logError('Error updating new job notifications status:', error);
    throw error;
  }
}
