import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { connectWebSocket } from '../src/services/webSocketService';
import { useComponentContext } from './globalAppContext';
import { useNotification } from '../src/render';
import { useArchivedRefs } from '../src/services/useArchivedRefs';
import { useTranslation } from 'react-i18next';
import { Platform } from 'react-native';

const WebSocketContext = createContext();

export const useWebSocket = () => useContext(WebSocketContext);

export const WebSocketProvider = ({ children }) => {
  const {
    session,
    user,
    usersReveal,
    providersController,
    subscription,
    jobsController,
    jobTypesController,
    couponsManagerController,
    paymentsManagerController,
    languageController,
  } = useComponentContext();

  const wsRef = useRef(null);
  const [lastMessage, setLastMessage] = useState(null);
  const [connected, setConnected] = useState(false);

  const { showInfo } = useNotification();
  const { refs, fetchRefs, markSeen } = useArchivedRefs(session);
  const { t } = useTranslation();
  const showingRefId = useRef(null);

  // Show archived-ref banners one at a time (each on close → markSeen → next appears)
  useEffect(() => {
    if (refs.length === 0) return;

    const ref = refs[0];
    // Already showing this banner — don't interrupt (e.g. refs re-fetched mid-display)
    if (showingRefId.current === ref.job_id) return;

    const lang = languageController?.current ?? 'en';
    const key = `${ref.reason}_${ref.role}`;
    const baseText = t(`archivedRefs.${key}`, { defaultValue: '' });
    if (!baseText) {
      // Unknown reason+role — silently mark as seen and move on
      markSeen(ref.job_id);
      return;
    }
    const jobSummary = ref.job_snapshot?.markdown_summary_i18n?.[lang] ?? ref.job_snapshot?.markdown_summary_i18n?.en;
    const text = jobSummary ? `${baseText}\n\n${jobSummary}` : baseText;

    showingRefId.current = ref.job_id;
    showInfo(text, [], () => {
      showingRefId.current = null;
      markSeen(ref.job_id);
    });
  }, [refs]);

  const handleMessageReceivedRef = useRef(null);

  useEffect(() => {
    // session.status is true only once nextStep is 'authenticated', i.e. after
    // the MFA code has been entered when MFA is enabled.
    if (!session?.status || !user.current?.id || !session.serverURL) return;

    // connectWebSocket now owns its own heartbeat + auto-reconnect lifecycle
    // (see src/services/webSocketService.js) — this effect just needs to
    // hand it a fresh connection and tear it down on cleanup, no manual
    // readyState/handler juggling needed here anymore.
    wsRef.current = connectWebSocket({
      serverUrl: session.serverURL,
      onMessage: (data) => handleMessageReceivedRef.current?.(data),
      onStatusChange: (isConnected) => setConnected(isConnected),
    });

    return () => {
      wsRef.current?.disconnect();
      wsRef.current = null;
    };
  }, [session?.status, session?.serverURL, user.current?.id]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible' && session?.status && user.current?.id) {
        jobsController?.reloadAll?.();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, [session?.status, user.current?.id, jobsController]);

  const handleMessageReceived = (message) => {
    setLastMessage(message);

    switch (message.type) {
      case 'JOB_PAYMENT_SUCCESS': {
        jobsController.reloadCreator();
        break;
      }
      case 'USER_INFO_PAYMENT_SUCCESS': {
        if (message.userId) usersReveal.appendRevealed(message.userId);
        else usersReveal.refresh();
        break;
      }
      case 'JOB_PROVIDER_ACCESS_GRANTED': {
        jobsController.reloadAll();
        break;
      }
      case 'SUBSCRIPTION_CREATED':
      case 'SUBSCRIPTION_RENEWED':
      case 'SUBSCRIPTION_RENEWAL_FAILED':
      case 'SUBSCRIPTION_EXPIRED':
      case 'PAYMENT_METHOD_UPDATE_REQUIRED':
      case 'SUBSCRIPTION_DOWNGRADE_SCHEDULED':
      case 'SUBSCRIPTION_UPGRADE_INITIATED':
      case 'PLAN_CHANGE_APPROVED':
      case 'SUBSCRIPTION_PLAN_CHANGED_PENDING_PAYMENT':
      case 'SUBSCRIPTION_UPGRADE_SUCCESS':
      case 'SUBSCRIPTION_PAYMENT_SUCCESS':
      case 'SUBSCRIPTION_PLAN_CHANGES_CANCELLED':
      case 'PLAN_UPGRADE_COMPLETED':
      case 'SUBSCRIPTION_CANCELLED':
      case 'SUBSCRIPTION_REACTIVATED':
      case 'SUBSCRIPTION_PENDING_APPROVAL': {
        subscription.refresh();
        break;
      }
      case 'SUBSCRIPTION_PAYMENT_METHOD_CHANGED': {
        subscription.refresh();
        paymentsManagerController?.refreshSavedMethods?.();
        break;
      }
      case 'PAYMENT_METHOD_ADDED':
      case 'PAYMENT_METHOD_SET_AS_DEFAULT':
      case 'PAYMENT_METHOD_DELETED': {
        paymentsManagerController?.refreshSavedMethods?.();
        break;
      }
      case 'JOB_CREATED':
      case 'JOB_UPDATED':
      case 'JOB_PRICE_UPDATED': {
        jobsController?.reloadAll?.();
        break;
      }
      case 'NEW_JOB_AVAILABLE': {
        jobsController?.reloadExecutorNew?.();
        break;
      }
      case 'JOB_SUBTYPE_CREATED':
      case 'JOB_TYPE_CREATED': {
        jobTypesController?.reloadJobTypes?.();
        break;
      }
      case 'JOB_DELETED': { // notify all users
        const jobId = message.payload?.jobId;
        const deletedBy = message.payload?.deletedBy;
        jobsController.reloadExecutorNew();
        break;
      }
      case 'JOB_EXECUTOR_ASSIGNED': {
        const jobId = message.payload?.jobId;
        providersController?.invalidateJobParticipants?.(jobId);
        switch (message.payload?.role) {
          case 'creator':
            const executorId = message.payload?.executorId;
            // notify creator about assigned executor
            jobsController.reloadCreator();
            break;
          case 'executor':
            // notify executor about being assigned to job
            jobsController.reloadExecutor();
            break;
          case 'provider':
            // notify other providers that executor has been assigned
            jobsController.reloadExecutor();
            break;
          default:
            jobsController.reloadAll();
        }
        break;
      }
      case 'JOB_PROVIDER_ADDED': {
        const jobId = message.payload?.jobId;
        const source = message.payload?.source;
        const providerId = message.payload?.providerId;

        if (source) {
          // provider has been added, notify him
          jobsController.reloadExecutor();
        }
        if (providerId) {
          // provider added himself, notify creator
          jobsController.reloadCreator();
        }
        break;
      }
      case 'JOB_PROVIDER_REMOVED': {
        const jobId = message.payload?.jobId;
        const providerId = message.payload?.providerId;

        if (providerId) {
          // provider removed himself, notify creator
          jobsController.reloadCreator();
        } else {
          // provider has been removed, notify him
          jobsController.reloadExecutor();
        }
        break;
      }
      case 'JOB_STATUS_CHANGED': {
        const jobId = message.payload?.jobId;
        const newStatus = message.payload?.newStatus;
        // notify relevant parties about job status change
        // not implemented yet because no status changes exist at the moment

        jobsController.reloadAll();
        break;
      }
      case 'JOB_COMPLETED': {
        const jobId = message.payload?.jobId;
        jobsController.reloadAll();
        break;
      }
      case 'COMMENT_CREATED': {
        const commentId = message.payload?.commentId;
        const authorId = message.payload?.authorId;
        const userId = message.payload?.userId; // кому оставили комментарий
        const content = message.payload?.text || message.payload?.content;
        const rating = message.payload?.rating;
        const role = message.payload?.role || 'recipient';

        switch (role) {
          case 'recipient': {
            const ratingText = rating ? ` (${rating}★)` : '';
            const commentText = content ? `\n"${content}"` : '';
            showInfo(`${t('comments.new_review_received', { defaultValue: 'You received a new review' })}${ratingText}${commentText}`);
            if (user?.current?.id) {
              providersController?.refreshUserComments?.(user.current.id);
            }
            break;
          }
          case 'author':
            // notify author that comment was successfully posted
            break;
          default:
        }
        break;
      }
      case 'COMMENT_REPLIED': {
        const commentId = message.payload?.commentId;
        const originalCommentId = message.payload?.originalCommentId;
        const replyAuthorId = message.payload?.replyAuthorId;
        const originalAuthorId = message.payload?.originalAuthorId;

        // notify original comment author about reply
        break;
      }
      case 'COMMENT_STATUS_CHANGED': {
        const commentId = message.payload?.commentId;
        const newStatus = message.payload?.newStatus; // approved, rejected, hidden
        const reason = message.payload?.reason;

        switch (message.payload?.role) {
          case 'author':
            // notify comment author about status change
            break;
          case 'recipient':
            // notify recipient if comment was hidden/removed
            break;
          default:
        }
        break;
      }
      case 'FEEDBACK_REQUEST_SUBMITTED': {
        const requestId = message.payload?.requestId;
        const userId = message.payload?.userId;
        const requestType = message.payload?.requestType; // callback, general, bug_report

        switch (message.payload?.role) {
          case 'user':
            // notify user that feedback request was submitted
            // show confirmation: "Your feedback request has been submitted"
            break;
          case 'admin':
            // notify admin about new feedback request
            // show notification: "New feedback request received"
            break;
          default:
        }
        break;
      }
      case 'FEEDBACK_REQUEST_STATUS_CHANGED': {
        const requestId = message.payload?.requestId;
        const newStatus = message.payload?.newStatus; // pending, in_progress, completed, cancelled
        const adminId = message.payload?.adminId;
        const response = message.payload?.response;

        // notify user about status change of their feedback request
        // show notification: "Your feedback request status changed to: {newStatus}"
        break;
      }
      case 'CONTACT_MESSAGE_SUBMITTED': {
        const messageId = message.payload?.messageId;
        const userId = message.payload?.userId;
        const subject = message.payload?.subject;
        const messageType = message.payload?.messageType; // support, general, complaint

        switch (message.payload?.role) {
          case 'user':
            // notify user that contact message was submitted
            break;
          case 'admin':
            // notify admin about new contact message
            break;
          default:
        }
        break;
      }
      case 'CONTACT_MESSAGE_REPLIED': {
        const messageId = message.payload?.messageId;
        const originalMessageId = message.payload?.originalMessageId;
        const adminId = message.payload?.adminId;
        const replyContent = message.payload?.replyContent;

        // notify user about admin reply to their contact message
        break;
      }
      case 'CONTACT_MESSAGE_STATUS_CHANGED': {
        const messageId = message.payload?.messageId;
        const newStatus = message.payload?.newStatus; // open, in_progress, resolved, closed
        const adminId = message.payload?.adminId;

        // notify user about status change of their contact message
        break;
      }
      case 'PHONE_CHANGED': {
        // Fires once the SMS code for an account phone change is verified
        // (see session.changePhoneVerify) — the backend already applied it,
        // this just syncs our cached profile copy instantly.
        const phone = message.payload?.phone;
        if (phone) user.patchLocal({ phoneNumber: phone });
        break;
      }
      case 'EMAIL_CHANGED': {
        // Fires either once the confirmation link is clicked (normal flow) or
        // immediately from startEmailChange when "Secure email change" is off
        // and Supabase applies it right away — both cases land here.
        const email = message.payload?.email;
        if (email) user.patchLocal({ email });
        // The payload now carries emailVerified directly (e.g. true once the
        // confirmation link is clicked) — patch authUser with it instantly
        // so Profile.jsx's "email not confirmed" warning clears right away,
        // no need to wait on a full refreshMe() round-trip. Fall back to
        // refreshMe() only if an event ever omits it.
        if (typeof message.payload?.emailVerified === 'boolean') {
          session.patchLocalAuthUser({ emailVerified: message.payload.emailVerified });
        } else {
          session.refreshMe();
        }
        break;
      }
      case 'AVATAR_APPROVED': {
        // The pending avatar the user uploaded just got approved — it's now
        // the real avatar, same shape as the pending_avatar/rejected_avatar
        // pair from GET /users/me (see about-field-moderation memory).
        const avatarUrl = message.payload?.avatarUrl;
        if (avatarUrl) {
          user.patchLocal({ avatar: avatarUrl, pending_avatar: null, rejected_avatar: null });
        }
        break;
      }
      case 'AVATAR_REJECTED': {
        const { reason, comment } = message.payload ?? {};
        user.patchLocal({
          pending_avatar: null,
          rejected_avatar: { reason, comment, rejectedAt: new Date().toISOString() },
        });
        break;
      }
      case 'ABOUT_APPROVED': {
        const about = message.payload?.about;
        user.patchLocal({ about, pending_about: null, rejected_about: null });
        break;
      }
      case 'ABOUT_REJECTED': {
        const { reason, comment } = message.payload ?? {};
        user.patchLocal({
          pending_about: null,
          rejected_about: { reason, comment, rejectedAt: new Date().toISOString() },
        });
        break;
      }
      case 'PROFILE_UPDATED': {
        const userId = message.payload?.userId;
        const updatedFields = message.payload?.updatedFields; // array of field names
        const isPublicChange = message.payload?.isPublicChange;

        if (isPublicChange) {
          // notify followers/connections about public profile updates
        } else {
          // notify only the user about their own profile update
        }
        break;
      }
      case 'PROFILE_VIEWED': {
        const viewedUserId = message.payload?.viewedUserId;
        const viewerUserId = message.payload?.viewerUserId;
        const viewerName = message.payload?.viewerName;
        const viewCount = message.payload?.viewCount;

        // notify user that someone viewed their profile (if enabled)
        break;
      }
      case 'CONTACT_ACCESS_GRANTED': {
        const userId = message.payload?.userId;
        const grantedToUserId = message.payload?.grantedToUserId;
        const grantedToName = message.payload?.grantedToName;
        const accessType = message.payload?.accessType; // phone, email, social

        usersReveal.refresh();
        break;
      }
      case 'CONTACT_ACCESS_REVOKED': {
        const userId = message.payload?.userId;
        const revokedFromUserId = message.payload?.revokedFromUserId;
        const revokedFromName = message.payload?.revokedFromName;
        const accessType = message.payload?.accessType;

        usersReveal.refresh();
        break;
      }
      case 'USER_REGISTERED': {
        const userId = message.payload?.userId;
        const userName = message.payload?.userName;
        const registrationDate = message.payload?.registrationDate;

        // notify admins about new user registration (if enabled)
        break;
      }
      case 'MAINTENANCE_SCHEDULED': {
        const maintenanceId = message.payload?.maintenanceId;
        const startTime = message.payload?.startTime;
        const endTime = message.payload?.endTime;
        const description = message.payload?.description;
        const affectedServices = message.payload?.affectedServices; // array

        // notify all users about scheduled maintenance
        break;
      }
      case 'SYSTEM_UPDATE_AVAILABLE': {
        const updateId = message.payload?.updateId;
        const version = message.payload?.version;
        const features = message.payload?.features; // array of new features
        const releaseNotes = message.payload?.releaseNotes;

        // notify users about available system update
        break;
      }
      case 'SECURITY_ALERT': {
        const alertId = message.payload?.alertId;
        const alertType = message.payload?.alertType; // suspicious_login, password_breach, etc.
        const severity = message.payload?.severity; // low, medium, high, critical
        const description = message.payload?.description;
        const actionRequired = message.payload?.actionRequired;

        // notify user about security alert
        break;
      }
      case 'RATE_LIMIT_WARNING': {
        const userId = message.payload?.userId;
        const resource = message.payload?.resource; // api, uploads, requests
        const currentUsage = message.payload?.currentUsage;
        const limit = message.payload?.limit;
        const resetTime = message.payload?.resetTime;

        // notify user about approaching rate limit (development mode)
        break;
      }
      case 'JOB_CONFIRMATION_EXPIRED': {
        fetchRefs();
        jobsController.reloadAll();
        break;
      }
      case 'JOB_PROVIDER_SELECTED': {
        providersController?.invalidateJobParticipants?.(message.payload?.jobId);
        jobsController.reloadAll();
        break;
      }
      case 'JOB_PROVIDER_CONFIRMED': {
        providersController?.invalidateJobParticipants?.(message.payload?.jobId);
        jobsController.reloadAll();
        break;
      }
      case 'JOB_PROVIDER_REJECTED': {
        providersController?.invalidateJobParticipants?.(message.payload?.jobId);
        fetchRefs();
        jobsController.reloadAll();
        break;
      }
      case 'JOB_CHARGING_STARTED': {
        jobsController.reloadAll();
        break;
      }
      case 'JOB_CHARGE_COMPLETED': {
        providersController?.invalidateJobParticipants?.(message.payload?.jobId);
        jobsController.reloadAll();
        break;
      }
      case 'JOB_CHARGE_FAILED_RETRYING': {
        // ChosenUserModal handles this via lastMessage — no global action needed
        break;
      }
      case 'JOB_CHARGE_FINAL_FAILED': {
        fetchRefs();
        jobsController.reloadAll();
        break;
      }
      case 'JOB_CREATED_BY_YOU':
      case 'JOB_APPROVED':
      case 'JOB_UPDATE_REJECTED':
      case 'JOB_REJECTED': {
        jobsController.reloadCreator();
        break;
      }
      case 'JOB_UPDATED_REQUIRES_AGREEMENT': {
        jobsController.reloadExecutor();
        break;
      }
      case 'JOB_PROVIDER_AGREED':
      case 'JOB_PROVIDER_DECLINED': {
        jobsController.reloadCreator();
        break;
      }
      case 'COUPON_EARNED':
      case 'COUPON_USED':
      case 'COUPON_VOIDED':
      case 'COUPON_AUTHORIZED':
        couponsManagerController.refreshBalance();
        break;
      case 'PROFESSION_REQUEST_APPROVED':
      case 'PROFESSION_REQUEST_REJECTED':
      case 'PROFESSION_REQUEST_STATUS_CHANGED':
      case 'USER_PROFESSION_VERIFIED':
      case 'USER_PROFESSION_REJECTED':
      case 'USER_PROFESSION_REQUEST_APPROVED':
      case 'USER_PROFESSION_REQUEST_REJECTED':
      case 'USER_PROFESSION_REQUEST_STATUS_CHANGED':
      case 'USER_PROFESSION_ADDED':
      case 'USER_PROFESSION_REMOVED':
      case 'USER_PROFESSION_DELETED':
      case 'USER_PROFESSION_UPDATED':
      case 'SYSTEM_PROFESSION_REQUEST_APPROVED':
      case 'SYSTEM_PROFESSION_REQUEST_REJECTED':
      case 'TYPE_CREATION_APPROVED':
      case 'TYPE_CREATION_REJECTED':
      case 'USER_TYPE_REQUEST_APPROVED':
      case 'USER_TYPE_REQUEST_REJECTED': {
        jobTypesController?.reloadProfessionRequests?.();
        jobsController?.reloadExecutorNew?.();
        break;
      }
      case 'JOB_TYPE_CREATED':
      case 'JOB_TYPE_UPDATED':
      case 'JOB_SUBTYPE_CREATED':
      case 'JOB_SUBTYPE_UPDATED': {
        jobTypesController?.reloadAll?.();
        break;
      }
      default:
        console.log('UNHANDLED WS MESSAGE:', message?.type, message);
        break;
    }
  };

  handleMessageReceivedRef.current = handleMessageReceived;

  return (
    <WebSocketContext.Provider value={{ lastMessage, connected, fetchArchivedRefs: fetchRefs }}>
      {children}
    </WebSocketContext.Provider>
  );
};
