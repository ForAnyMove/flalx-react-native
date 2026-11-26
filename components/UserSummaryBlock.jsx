import { useMemo, useState, useEffect } from 'react';
import {
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  TouchableWithoutFeedback,
  Platform,
  Pressable,
} from 'react-native';
import { LICENSES } from '../constants/licenses';
import { useComponentContext } from '../context/globalAppContext';
import { useTranslation } from 'react-i18next';
import { icons } from '../constants/icons';
import { scaleByHeight, scaleByHeightMobile } from '../utils/resizeFuncs';
import CommentsSection from './CommentsSection';
import PurchaseModal from './PurchaseModal';
import AppModal from './ui/AppModal';
import AppHeading from './ui/AppHeading';
import { ACCESSIBILITY_HIT_SLOP } from '../constants/themes';
import { useWebView } from '../context/webViewContext';
import { useWindowInfo } from '../context/windowContext';
import { useLocalization } from '../src/services/useLocalization';
import { logError } from '../utils/log_util';
import { useNotification } from '../src/render';
import JobExpectationsBadge from './ui/JobExpectationsBadge';
import ConfirmSelectProviderModal from './ConfirmSelectProviderModal';
import { formatPhoneDisplay } from '../src/phone/phoneUtils';
import { formatExperience } from '../utils/experience_ulit';

const UserSummaryBlock = ({
  user,
  status = 'store-waiting',
  currentJobId,
  closeAllModal,
  jobAgreement,
  isClientCreator = false,
  providerStatus,
  hasPendingProvider = false,
  jobExpectations = null,
}) => {
  const {
    themeController,
    jobsController,
    languageController,
    usersReveal,
    setAppLoading,
    couponsManagerController,
    providersController,
  } = useComponentContext();
  const { t } = useTranslation();
  const { openWebView } = useWebView();
  const { showWarning } = useNotification();
  const { tField } = useLocalization(languageController.current);
  const isRTL = languageController?.isRTL;
  const [modalVisible, setModalVisible] = useState(false);
  const [showContactInfo, setShowContactInfo] = useState(false);
  const [purchaseModalVisible, setPurchaseModalVisible] = useState(false);
  const [confirmModalVisible, setConfirmModalVisible] = useState(false);
  // Full participant record, fetched lazily — see effect below.
  const [fullUser, setFullUser] = useState(null);

  const { width, height, isLandscape, effectiveSidebarWidth } = useWindowInfo();
  const isWebLandscape = Platform.OS === 'web' && isLandscape;

  // компактные размеры для веб-альбомной (меньше, чем на мобильном)
  const sizes = useMemo(() => {
    const web = (size) => scaleByHeight(size, height);
    const mobile = (size) => scaleByHeightMobile(size, height);
    const scale = isWebLandscape ? web : mobile;

    return {
      font: scale(16),
      smallFont: scale(14),
      sectionTitleSize: scale(18),
      small: scale(14),
      starSize: scale(24),
      ratingSize: scale(18),
      inputFont: isWebLandscape ? height * 0.013 : mobile(10),
      padding: isWebLandscape ? web(16) : mobile(8),
      paddingHorizontal: scale(17),
      margin: isWebLandscape ? height * 0.01 : mobile(10),
      borderRadius: scale(8),
      thumb: isWebLandscape ? height * 0.11 : mobile(80),
      headerHeight: isWebLandscape ? web(50) : height * 0.07,
      headerMargin: isWebLandscape ? web(30) : mobile(5),
      avatar: isWebLandscape ? web(48) : mobile(33),
      icon: scale(24),
      iconSmall: isWebLandscape ? height * 0.025 : mobile(20),
      panelWidth: isWebLandscape ? Math.min(width * 0.55, 720) : undefined,
      cardWidth: '100%',
      logoFont: scale(24),
      containerHeight: scale(80),
      pagePaddingHorizontal: isWebLandscape
        ? scale(24)
        : scaleByHeightMobile(15, height),
      nameSize: scale(28),
      professionSize: scale(20),
      btnRadius: scale(8),
      unlockContactBtnHeight: scale(38),
      unlockContactBtnPaddingHorizontal: scale(24),
      unlockContactBtnFontSize: scale(20),
      iconMargin: scale(7),
      showContactInfoMarginBottom: scale(10),
      modalAvatar: isWebLandscape ? web(112) : mobile(112),
      avatarMarginTop: scale(24),
      avatarMarginBottom: scale(8),
      contactInfoHeight: scale(50),
      badgeHeight: scale(34),
      badgeGap: scale(8),
      badgePaddingHorizontal: scale(12),
      providerInfoGap: scale(8),
      titleMarginBottom: scale(4),
      professionMarginBottom: scale(32),
      infoSectionsContainerMarginBottom: isWebLandscape
        ? 0
        : scaleByHeightMobile(15, height),
      infoSectionsContainerGap: isWebLandscape
        ? 0
        : scaleByHeightMobile(15, height),
      infoSectionMarginBottom: isWebLandscape ? web(23) : mobile(16),
      selectButtonMarginBottom: isWebLandscape ? web(8) : mobile(16),
      modalHeaderPaddingTop: isWebLandscape
        ? scaleByHeight(32, height)
        : scaleByHeightMobile(16, height),
      createRequestBtnHeight: isWebLandscape
        ? scaleByHeight(62, height)
        : scaleByHeightMobile(62, height),
      aboutMaxHeight: isWebLandscape ? web(100) : mobile(100), headerMarginBottom: scale(20),
      modalHeaderPadding: scale(20),
      expBadgePaddingHorizontal: scale(10),
      expBadgePaddingVertical: scale(2),
      expBadgeRadius: scale(4),
      placeholderHeight: scale(24),
      placeholderMarginVertical: scale(8),
      placeholderSmallWidth: scale(150),
      placeholderLargeWidth: scale(220),
      lockIconSize: scale(60),
      bottomContainerPaddingTop: scale(16),
      shadowOffsetHeight: scale(-3),
      shadowRadius: scale(4),
      elevation: scale(8),
      starGap: scale(2),
      expectationsMarginTop: scale(6),
      expectationsBadgePaddingV: scale(2),
      expectationsBadgePaddingH: scale(6),
    };
  }, [isWebLandscape, width, height]);

  const userId = user.id || user?._j?.id;

  // `user` here is only the lean data embedded in the job response
  // (job.creator, or a job.providers[] entry) — enough for the compact card
  // below, but not necessarily the full profile (about, all professions,
  // revealed contact info, ...). Same pattern as opening a job detail screen
  // (useJobDetailNavigation.js): fetch the real thing first, behind the
  // global loading spinner, and only open the fullscreen panel once it's
  // actually ready — no flash of lean data replaced by full data after open.
  const isContactRevealedByStatus =
    status === 'store-in-progress' ||
    status === 'store-done' ||
    status === 'jobs-in-progress' ||
    status === 'jobs-done';

  const openDetails = async () => {
    if (!currentJobId || !userId) {
      setModalVisible(true);
      return;
    }
    setAppLoading(true);
    try {
      const cached = await providersController.getJobParticipant(currentJobId, userId);
      const needsRefresh =
        isContactRevealedByStatus && (!cached || (!cached.email && !cached.phoneNumber));
      const full = needsRefresh
        ? await providersController.getJobParticipant(currentJobId, userId, { forceRefresh: true })
        : cached;
      if (full) setFullUser(full);
    } catch (error) {
      logError('Error fetching job participant:', error);
      // Fall through and open with whatever lean data we already have
      // rather than leaving the user stuck on a spinner.
    } finally {
      setAppLoading(false);
      setModalVisible(true);
    }
  };

  useEffect(() => {
    if (currentJobId && userId && status && (modalVisible || isContactRevealedByStatus)) {
      providersController
        .getJobParticipant(currentJobId, userId, {
          forceRefresh: isContactRevealedByStatus && (!fullUser?.email && !fullUser?.phoneNumber),
        })
        .then((full) => {
          if (full) setFullUser(full);
        })
        .catch((error) => {
          logError('Error re-fetching job participant on status change:', error);
        });
    }
  }, [status, currentJobId, userId, modalVisible, isContactRevealedByStatus]);


  const baseUser = fullUser ?? (user.id ? user : user._j);
  const propUser = user.id ? user : user._j;

  const _userData = {
    ...baseUser,
    // Always prefer the newest email/phoneNumber from the propUser
    // because the propUser comes from the live websocket/job-list update,
    // whereas fullUser might be a stale fetch.
    email: propUser?.email ?? baseUser?.email,
    phoneNumber: propUser?.phoneNumber ?? baseUser?.phoneNumber,
  };

  const {
    avatar,
    name,
    surname,
    professions,
    experience,
    jobTypes,
    jobSubTypes,
    about,
    email,
    phoneNumber,
    is_deleted,
  } = _userData;
  // Deliberately read the proposal fields off the original preloaded `user`
  // (job.providers[] entry), not `_userData` — the participant fetch above
  // is a general profile lookup, not scoped to this specific application,
  // so it has no reason to carry proposed_price/proposed_time_*. Falling
  // back to `_userData` here would make the price/date badge disappear the
  // moment the fullscreen panel finishes loading the full profile.
  const proposed_price = user.proposed_price ?? jobExpectations?.proposed_price;
  const proposed_time_from = user.proposed_time_from ?? jobExpectations?.proposed_time_from;
  const proposed_time_to = user.proposed_time_to ?? jobExpectations?.proposed_time_to;
  const proposed_time_from_local = user.proposed_time_from_local ?? jobExpectations?.proposed_time_from_local;
  const proposed_time_to_local = user.proposed_time_to_local ?? jobExpectations?.proposed_time_to_local;
  const source_timezone = user.source_timezone ?? jobExpectations?.source_timezone;

  const handleUserRevealTry = async (payload = {}) => {
    try {
      setAppLoading(true);

      const result = await usersReveal.tryReveal(user.id, payload);
      if (result?.paymentUrl) {
        openWebView(result.paymentUrl);
      }

      setAppLoading(false);
      return result;
    } catch (error) {
      logError('Error revealing user:', error);
      setAppLoading(false);
      throw error;
    }
  };

  const handlePayCouponsReveal = () => {
    setPurchaseModalVisible(false);
    setAppLoading(true);
    usersReveal
      .tryReveal(user.id, { useCoupon: true })
      .then(() => {
        couponsManagerController?.refreshBalance?.();
      })
      .catch((e) => {
        if (
          e?.response?.status === 400 &&
          e?.response?.data?.code === 'NO_COUPONS_AVAILABLE'
        ) {
          showWarning(
            t('errors.no_coupons', {
              defaultValue: 'You have no coupons available',
            }),
          );
        }
      })
      .finally(() => setAppLoading(false));
  };


  const renderStars = (rating) => {
    const stars = [];
    const fullStars = Math.floor(rating || 0);
    const hasHalfStar = (rating || 0) - fullStars >= 0.5;

    for (let i = 1; i <= 5; i++) {
      let iconSource = icons.star;

      if (i > fullStars) {
        if (i === fullStars + 1 && hasHalfStar) {
          iconSource = icons.halfStar;
        } else {
          iconSource = icons.emptyStar;
        }
      }

      stars.push(
        <Image
          key={i}
          source={iconSource}
          style={{
            width: sizes.starSize,
            height: sizes.starSize,
          }}
        />
      );
    }
    return (
      <View
        style={{
          flexDirection: isRTL ? 'row-reverse' : 'row',
          alignItems: 'center',
          gap: sizes.starGap,
        }}
      >
        {stars}
        <Text
          style={{
            fontSize: sizes.ratingSize,
            color: themeController.current?.textColor,
            marginLeft: isRTL ? 0 : 4,
            marginRight: isRTL ? 4 : 0,
            fontFamily: 'Rubik-Bold',
          }}
        >
          {rating ? rating.toFixed(1).replace('.', ',') : '0,0'}
        </Text>
      </View>
    );
  };

  return (
    <>
      {/* Summary Block */}
      <TouchableOpacity
        activeOpacity={0.7}
        onPress={openDetails}
        accessible={true}
        accessibilityRole="button"
        accessibilityLabel={`${name || ''} ${surname || ''}, ${LICENSES[professions?.[0]] || ''}`}
        accessibilityHint={t('accessibility.openProfileHint', { defaultValue: 'לחץ לצפייה בפרופיל המלא' })}
        style={[
          styles.summaryContainer,
          // isRTL && { flexDirection: 'row-reverse' },
          {
            // Forced LTR base: ProvidersSection.jsx's web grid sets an
            // *ambient* CSS `direction: isRTL ? 'rtl' : 'ltr'` on the list
            // container, which is inherited here — combined with this card's
            // own isRTL-driven row-reverse below, that's a double-flip that
            // cancels back out (looks unmirrored either way). Resetting
            // direction locally makes the row-reverse below behave the same
            // regardless of what ancestor set.
            direction: 'ltr',
            height: 'auto',
            minHeight: sizes.containerHeight,
            paddingVertical: sizes.padding,
            width: sizes.cardWidth,
            flexDirection: isRTL ? 'row-reverse' : 'row',
            backgroundColor: themeController.current?.formInputBackground,
            borderRadius: sizes.borderRadius,
            paddingHorizontal: sizes.paddingHorizontal,
          },
        ]}
      >
        <View
          style={{
            flex: 1,
            flexDirection: 'column',
            alignSelf: 'flex-start',
          }}
        >
          <View
            style={{
              flexDirection: isRTL ? 'row-reverse' : 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <View
              style={[
                styles.avatarNameContainer,
                {
                  flexDirection: isRTL ? 'row-reverse' : 'row',
                  gap: sizes.providerInfoGap * 1.5,
                  flex: 1,
                },
              ]}
            >
              {is_deleted ? (
                <View
                  style={[
                    styles.avatarPlaceholder,
                    {
                      width: sizes.avatar * 1.5,
                      height: sizes.avatar * 1.5,
                      borderRadius: (sizes.avatar * 1.5) / 2,
                      justifyContent: 'center',
                      alignItems: 'center',
                      backgroundColor: themeController.current?.backgroundColor,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: sizes.smallFont,
                      color: themeController.current?.unactiveTextColor,
                      fontFamily: 'Rubik-SemiBold',
                    }}
                  >
                    {t('common.deleted')}
                  </Text>
                </View>
              ) : avatar ? (
                <Image
                  source={{ uri: avatar }}
                  style={[
                    styles.avatar,
                    {
                      width: sizes.avatar * 1.5,
                      height: sizes.avatar * 1.5,
                      borderRadius: (sizes.avatar * 1.5) / 2,
                    },
                  ]}
                />
              ) : (
                <View
                  style={[
                    styles.avatarPlaceholder,
                    {
                      width: sizes.avatar * 1.5,
                      height: sizes.avatar * 1.5,
                      borderRadius: (sizes.avatar * 1.5) / 2,
                    },
                  ]}
                >
                  <Image
                    source={
                      themeController.current.isTheme
                        ? icons.monotoneAvatar
                        : icons.defaultAvatar
                    }
                    style={{ width: '100%', height: '100%' }}
                  />
                </View>
              )}
              <View style={{ flex: 1 }}>
                <Text
                  style={{
                    fontSize: sizes.font,
                    color: themeController.current?.textColor,
                    fontFamily: 'Rubik-SemiBold',
                    textAlign: isRTL ? 'right' : 'left',
                  }}
                >
                  {is_deleted
                    ? t('profile.deleted_user')
                    : `${name} ${surname}`}
                </Text>
                {!is_deleted && (
                  <Text
                    style={{
                      fontSize: sizes.smallFont,
                      color: themeController.current?.unactiveTextColor,
                      marginBottom: 0,
                      textAlign: isRTL ? 'right' : 'left',
                    }}
                  >
                    {LICENSES[professions?.[0]] || (typeof professions?.[0] === 'string' ? professions?.[0] : '') || ''}
                  </Text>
                )}
              </View>
            </View>

            {/* Right side: Rating */}
            <View style={{ alignItems: isRTL ? 'flex-start' : 'flex-end' }}>
              {user?.rating && renderStars(user.rating)}
            </View>
          </View>
          {(proposed_price || proposed_time_from) && (
            <JobExpectationsBadge
              expectations={{
                proposed_price,
                proposed_time_from,
                proposed_time_to,
                proposed_time_from_local,
                proposed_time_to_local,
                source_timezone,
              }}
              isRTL={isRTL}
              containerStyle={{ marginTop: sizes.expectationsMarginTop, justifyContent: isRTL ? 'flex-end' : 'flex-start' }}
              badgeStyle={{ paddingVertical: sizes.expectationsBadgePaddingV, paddingHorizontal: sizes.expectationsBadgePaddingH }}
              textStyle={{ fontSize: sizes.smallFont - 2 }}
            />
          )}
        </View>
      </TouchableOpacity>

      {/* Fullscreen Modal (прозрачная, клик по пустой зоне закрывает) */}
      <AppModal visible={modalVisible} animationType='slide' transparent>
        <View style={{ flex: 1 }} pointerEvents='box-none'>
          {/* Backdrop: клик по фону — закрыть */}
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => {
              setModalVisible(false);
              setShowContactInfo(false);
            }}
          />
          {/* Контентная панель; клики внутри не закрывают */}
          <View
            style={[
              styles.panel,
              {
                backgroundColor: themeController.current?.backgroundColor,
                // Panel slides in from the side opposite alignSelf below
                ...(isRTL
                  ? { borderTopRightRadius: sizes.borderRadius, borderBottomRightRadius: sizes.borderRadius }
                  : { borderTopLeftRadius: sizes.borderRadius, borderBottomLeftRadius: sizes.borderRadius }),
                paddingBottom: sizes.padding,
                paddingHorizontal: sizes.pagePaddingHorizontal,
                width: isWebLandscape ? width - effectiveSidebarWidth : '100%',
                alignSelf: isRTL ? 'flex-start' : 'flex-end',
                height: '100%',
              },
            ]}
          >
            {/* Header */}
            <View
              style={[
                styles.modalHeader,
                {
                  flexDirection: isRTL ? 'row-reverse' : 'row',
                  paddingHorizontal: sizes.modalHeaderPadding,
                  paddingVertical: sizes.modalHeaderPaddingTop,
                  backgroundColor: themeController.current?.backgroundColor,
                  borderBottomColor:
                    themeController.current?.profileDefaultBackground,
                  height: sizes.headerHeight,
                  marginTop: sizes.headerMargin,
                  borderBottomWidth: 2,
                },
              ]}
            >
              <TouchableOpacity
                onPress={() => {
                  setModalVisible(false);
                  setShowContactInfo(false);
                }}
                accessible={true}
                accessibilityRole="button"
                accessibilityLabel={t('common.back', { defaultValue: 'חזרה' })}
                hitSlop={ACCESSIBILITY_HIT_SLOP}
              >
                <Image
                  source={isRTL ? icons.forward : icons.back}
                  accessible={false}
                  aria-hidden={true}
                  style={{
                    width: sizes.icon,
                    height: sizes.icon,
                    tintColor: themeController.current?.textColor,
                  }}
                />
              </TouchableOpacity>
              <AppHeading
                level={1}
                style={[
                  styles.modalTitle,
                  {
                    fontSize: sizes.logoFont,
                    color: themeController.current?.primaryColor,
                  },
                ]}
              >
                FLALX
              </AppHeading>
            </View>

            <ScrollView contentContainerStyle={{}}>
              {is_deleted ? (
                <View
                  style={[
                    styles.modalAvatarPlaceholder,
                    {
                      width: sizes.modalAvatar,
                      height: sizes.modalAvatar,
                      borderRadius: sizes.modalAvatar / 2,
                      alignSelf: 'center',
                      marginTop: sizes.avatarMarginTop,
                      marginBottom: sizes.avatarMarginBottom,
                      justifyContent: 'center',
                      alignItems: 'center',
                      backgroundColor: themeController.current?.formInputBackground,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: sizes.professionSize,
                      color: themeController.current?.unactiveTextColor,
                      fontFamily: 'Rubik-SemiBold',
                    }}
                  >
                    {t('common.deleted')}
                  </Text>
                </View>
              ) : (
                <Image
                  source={
                    avatar
                      ? { uri: avatar }
                      : themeController.current.isTheme
                        ? icons.defaultAvatar
                        : icons.monotoneAvatar
                  }
                  style={[
                    styles.modalAvatar,
                    {
                      width: sizes.modalAvatar,
                      height: sizes.modalAvatar,
                      borderRadius: sizes.modalAvatar / 2,
                      alignSelf: 'center',
                      marginTop: sizes.avatarMarginTop,
                      marginBottom: sizes.avatarMarginBottom,
                    },
                  ]}
                />
              )}
              <View
                style={{
                  flexDirection: isRTL ? 'row-reverse' : 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: sizes.badgeGap / 2,
                  marginBottom:
                    professions?.[0] && !is_deleted
                      ? sizes.titleMarginBottom
                      : sizes.professionMarginBottom,
                }}
              >
                <Text
                  style={[
                    styles.modalName,
                    {
                      fontSize: sizes.nameSize,
                      fontFamily: 'Rubik-Bold',
                      textAlign: 'center',
                      color: themeController.current?.textColor,
                      marginBottom: 0,
                    },
                  ]}
                >
                  {is_deleted
                    ? t('profile.user_deleted')
                    : `${name} ${surname}`}
                </Text>
              </View>
              {professions?.[0] && !is_deleted && (
                <Text
                  style={{
                    fontSize: sizes.professionSize,
                    color: themeController.current?.unactiveTextColor,
                    textAlign: 'center',
                    marginBottom: sizes.professionMarginBottom,
                  }}
                >
                  {LICENSES[professions?.[0]]}
                </Text>
              )}

              {/* Контейнер для сетки 2x2 */}
              <View
                style={[
                  {
                    marginBottom: sizes.infoSectionsContainerMarginBottom,
                    gap: sizes.infoSectionsContainerGap,
                  },
                  isWebLandscape && {
                    flexDirection: isRTL ? 'row-reverse' : 'row',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    alignSelf: isRTL ? 'flex-end' : 'flex-start',
                  },
                  isWebLandscape && { width: '66%' },
                ]}
              >
                {/* Professions */}
                {professions && professions?.length > 0 && !is_deleted && (
                  <View
                    style={[
                      {
                        width: '100%',
                        marginBottom: sizes.infoSectionMarginBottom,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.sectionTitle,
                        {
                          fontSize: sizes.sectionTitleSize,
                          color: themeController.current?.textColor,
                          marginBottom: sizes.infoSectionMarginBottom / 2,
                        },
                      ]}
                    >
                      {t('profile.professions', { defaultValue: 'Professions' })}
                    </Text>
                    <View style={{ gap: sizes.badgeGap }}>
                      {professions?.map((p, i) => {
                        const typeLabel = tField(p.job_type, 'name');
                        const subtypeLabel = tField(p.job_subtype, 'name');
                        const rawExp =
                          p.experience ??
                          p.years_of_experience ??
                          p.yearsOfExperience ??
                          p.years_experience ??
                          (professions?.length === 1 ? (experience ?? _userData?.years_of_experience ?? _userData?.yearsOfExperience) : null);
                        const expLabel = formatExperience(rawExp, t, p.verified_at || p.updated_at || p.created_at);
                        const hasExperience = Boolean(expLabel && expLabel !== '-');
                        return (
                          <View
                            key={i}
                            style={{
                              flexDirection: isRTL ? 'row-reverse' : 'row',
                              alignItems: 'center',
                              backgroundColor: themeController.current?.formInputBackground,
                              padding: sizes.padding,
                              borderRadius: sizes.borderRadius,
                            }}
                          >
                            <Text style={{ fontSize: sizes.font, color: themeController.current?.textColor, fontFamily: 'Rubik-Medium' }}>
                              {typeLabel}
                            </Text>
                            <Image
                              source={icons.forward}
                              style={{
                                width: sizes.iconSmall,
                                height: sizes.iconSmall,
                                tintColor: themeController.current?.unactiveTextColor,
                                marginHorizontal: sizes.badgeGap,
                                transform: [{ rotate: isRTL ? '180deg' : '0deg' }],
                              }}
                            />
                            <Text style={{ fontSize: sizes.font, color: themeController.current?.textColor }}>
                              {subtypeLabel}
                            </Text>
                            <View style={{ flex: 1 }} />
                            {hasExperience && (
                              <View
                                style={{
                                  backgroundColor: `${themeController.current?.primaryColor}1A`,
                                  paddingHorizontal: sizes.expBadgePaddingHorizontal,
                                  paddingVertical: sizes.expBadgePaddingVertical,
                                  borderRadius: sizes.expBadgeRadius,
                                }}
                              >
                                <Text style={{ fontSize: sizes.smallFont, color: themeController.current?.primaryColor, fontFamily: 'Rubik-Medium' }}>
                                  {expLabel}
                                </Text>
                              </View>
                            )}
                          </View>
                        );
                      })}
                    </View>
                  </View>
                )}

                {/* Sub Types */}
                {/* <Text
                    style={[
                      styles.sectionTitle,
                      {
                        fontSize: isWebLandscape ? height * 0.016 : RFValue(12),
                        marginBottom: sizes.padding * 0.5,
                        textAlign: isRTL ? 'right' : 'left',
                      },
                    ]}
                  >
                    {t('userSummary.subTypesTitle', {
                      defaultValue: 'Sub types of job am I interested',
                    })}
                  </Text>
                  <View
                    style={[
                      styles.wrapRow,
                      {
                        gap: sizes.padding * 0.35,
                        marginBottom: sizes.margin,
                        flexDirection: isRTL ? 'row-reverse' : 'row',
                      },
                    ]}
                  >
                    {jobSubTypes?.map((sub, index) => (
                      <View
                        key={index}
                        style={[
                          styles.typeBadge,
                          {
                            borderRadius: sizes.borderRadius,
                            paddingHorizontal: sizes.padding * 0.75,
                            paddingVertical: sizes.padding * 0.45,
                            margin: sizes.padding * 0.25,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.typeText,
                            {
                              fontSize: isWebLandscape
                                ? height * 0.013
                                : RFValue(10),
                            },
                          ]}
                        >
                          {JOB_SUB_TYPES[sub]}
                        </Text>
                      </View>
                    ))}
                  </View> */}

                {/* About */}
                <View
                  style={[
                    {
                      width: '100%',
                      marginBottom: sizes.infoSectionMarginBottom,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.sectionTitle,
                      {
                        fontSize: sizes.sectionTitleSize,
                        color: themeController.current?.textColor,
                        marginBottom: sizes.infoSectionMarginBottom / 2,
                        textAlign: isRTL ? 'right' : 'left',
                      },
                    ]}
                  >
                    {t('profile.about_me')}
                  </Text>
                  <Text
                    style={[
                      {
                        fontSize: sizes.small,
                        color: themeController.current?.unactiveTextColor,
                        maxHeight: sizes.aboutMaxHeight,
                        overflow: 'auto',
                        textAlign: isRTL ? 'right' : 'left',
                      },
                    ]}
                  >
                    {about}
                  </Text>
                </View>

                <View
                  style={[
                    {
                      width: '100%',
                      marginBottom: sizes.infoSectionMarginBottom,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.sectionTitle,
                      {
                        fontSize: sizes.sectionTitleSize,
                        color: themeController.current?.textColor,
                        marginBottom: sizes.infoSectionMarginBottom / 2,
                      },
                    ]}
                  >
                    {t('profile.contact_info', {
                      defaultValue: 'Contact information',
                    })}
                  </Text>
                  {!(status === 'store-in-progress' || status === 'store-done' || status === 'jobs-in-progress' || status === 'jobs-done') ? (
                    <View
                      style={{
                        backgroundColor: themeController.current?.formInputBackground,
                        padding: sizes.padding,
                        borderRadius: sizes.borderRadius,
                        flexDirection: isRTL ? 'row-reverse' : 'row',
                        alignItems: 'center',
                      }}
                    >
                      <View
                        style={{
                          [isRTL ? 'marginLeft' : 'marginRight']: sizes.padding,
                        }}
                      >
                        <Image
                          source={icons.lock}
                          style={{ width: sizes.lockIconSize, height: sizes.lockIconSize }}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text
                          style={{
                            fontSize: sizes.font,
                            color: themeController.current?.textColor,
                            fontFamily: 'Rubik-Medium',
                            textAlign: isRTL ? 'right' : 'left',
                          }}
                        >
                          {status === 'store-waiting' || status === 'store-new'
                            ? t('profile.available_after_selection')
                            : t('profile.available_if_creator_chooses')}
                        </Text>
                        <View
                          style={{
                            flexDirection: isRTL ? 'row-reverse' : 'row',
                            gap: sizes.badgeGap * 2,
                            marginVertical: sizes.placeholderMarginVertical,
                            justifyContent: isRTL ? 'flex-end' : 'flex-start',
                          }}
                        >
                          <View style={{ width: sizes.placeholderSmallWidth, height: sizes.placeholderHeight, backgroundColor: `${themeController.current?.primaryColor}1A`, borderRadius: sizes.expBadgeRadius }} />
                          <View style={{ width: sizes.placeholderLargeWidth, height: sizes.placeholderHeight, backgroundColor: `${themeController.current?.primaryColor}1A`, borderRadius: sizes.expBadgeRadius }} />
                        </View>
                        <Text
                          style={{
                            fontSize: sizes.smallFont,
                            color: themeController.current?.formInputLabelColor,
                            textAlign: isRTL ? 'right' : 'left',
                          }}
                        >
                          {status === 'store-waiting' || status === 'store-new'
                            ? t('profile.contact_reveal_provider_confirms')
                            : t('profile.contact_reveal_choosen')}
                        </Text>
                      </View>
                    </View>
                  ) : (
                    <View
                      style={{
                        flexDirection: isRTL ? 'row-reverse' : 'row',
                        alignItems: 'center',
                        height: sizes.contactInfoHeight,
                        gap: sizes.padding,
                      }}
                    >
                      {phoneNumber && (
                        <View
                          style={{
                            flexDirection: isRTL ? 'row-reverse' : 'row',
                            alignItems: 'center',
                          }}
                        >
                          <Image
                            source={icons.mobile}
                            style={{
                              width: sizes.iconSmall,
                              height: sizes.iconSmall,
                              [isRTL ? 'marginLeft' : 'marginRight']: sizes.iconMargin,
                              tintColor: themeController.current?.primaryColor,
                            }}
                          />
                          <Text
                            style={[
                              styles.contactInfo,
                              {
                                fontSize: sizes.small,
                                color: themeController.current?.textColor,
                              },
                            ]}
                          >
                            {formatPhoneDisplay(phoneNumber)}
                          </Text>
                        </View>
                      )}
                      {email && (
                        <View
                          style={{
                            flexDirection: isRTL ? 'row-reverse' : 'row',
                            alignItems: 'center',
                          }}
                        >
                          <Image
                            source={icons.emailContact}
                            style={{
                              width: sizes.iconSmall,
                              height: sizes.iconSmall,
                              [isRTL ? 'marginLeft' : 'marginRight']: sizes.iconMargin,
                              tintColor: themeController.current?.primaryColor,
                            }}
                          />
                          <Text
                            style={[
                              {
                                fontSize: sizes.small,
                                color: themeController.current?.textColor,
                              },
                            ]}
                          >
                            {email}
                          </Text>
                        </View>
                      )}
                    </View>
                  )}
                </View>
              </View>
              {Boolean(proposed_price || proposed_time_from || proposed_time_to) && <View
                style={{
                  flexDirection: isRTL ? 'row-reverse' : 'row',
                  height: sizes.contactInfoHeight,
                  gap: sizes.padding,
                }}
              >
                <JobExpectationsBadge
                  expectations={{
                    proposed_price,
                    proposed_time_from,
                    proposed_time_to,
                    proposed_time_from_local,
                    proposed_time_to_local,
                    source_timezone,
                  }}
                  isRTL={isRTL}
                />
              </View>}
              <CommentsSection userId={user.id} />
            </ScrollView>

            {status === 'store-waiting' && (
              <View
                style={{
                  marginHorizontal: -sizes.pagePaddingHorizontal,
                  marginBottom: -sizes.padding,
                  paddingHorizontal: sizes.pagePaddingHorizontal,
                  paddingTop: sizes.bottomContainerPaddingTop,
                  paddingBottom: sizes.padding,
                  backgroundColor: themeController.current?.backgroundColor,
                  borderTopWidth: 1,
                  borderTopColor: themeController.current?.profileDefaultBackground,
                  shadowColor: '#000',
                  shadowOffset: { width: 0, height: sizes.shadowOffsetHeight },
                  shadowOpacity: 0.1,
                  shadowRadius: sizes.shadowRadius,
                  elevation: sizes.elevation,
                }}
              >
                {providerStatus === 'pending_supplier_approval' ? (
                  <View
                    style={[
                      styles.primaryBtn,
                      {
                        flexDirection: isRTL ? 'row-reverse' : 'row',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: sizes.badgeGap,
                        backgroundColor: themeController.current?.buttonColorTertiaryDisabled,
                        borderRadius: sizes.borderRadius,
                        height: sizes.createRequestBtnHeight,
                      },
                      isWebLandscape && {
                        width: '30%',
                        alignSelf: isRTL ? 'flex-end' : 'flex-start',
                        marginBottom: sizes.infoSectionMarginBottom,
                      },
                    ]}
                  >
                    <Image
                      source={icons.pending}
                      style={{
                        width: sizes.icon,
                        height: sizes.icon,
                        tintColor: themeController.current?.buttonTextColorTertiary,
                      }}
                    />
                    <Text
                      style={{
                        fontSize: sizes.font,
                        color: themeController.current?.buttonTextColorTertiary,
                        fontFamily: 'Rubik-SemiBold',
                        textAlign: 'center',
                      }}
                    >
                      {t('userSummary.awaitingConfirmation', {
                        defaultValue: 'Awaiting provider confirmation',
                      })}
                    </Text>
                  </View>
                ) : (jobAgreement != null && jobAgreement !== 'agreed') ? (
                  <Text
                    style={[
                      styles.primaryBtn,
                      {
                        backgroundColor:
                          themeController.current?.buttonColorPrimaryDisabled,
                        borderRadius: sizes.borderRadius,
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: 0,
                        height: sizes.createRequestBtnHeight,
                        marginBottom: sizes.selectButtonMarginBottom,
                        flexDirection: isRTL ? 'row-reverse' : 'row',
                        gap: sizes.padding,
                      },
                      isWebLandscape && {
                        width: '30%',
                        alignSelf: isRTL ? 'flex-end' : 'flex-start',
                      },
                    ]}
                    disabled={true}
                  >
                    {t('userSummary.providerNotAgreed', {
                      defaultValue:
                        'Provider has not yet agreed to the updated job terms',
                    })}
                  </Text>
                ) : (
                  <>
                    <TouchableOpacity
                      style={[
                        styles.primaryBtn,
                        {
                          backgroundColor:
                            themeController.current?.buttonColorPrimaryDefault,
                          borderRadius: sizes.borderRadius,
                          alignItems: 'center',
                          justifyContent: 'center',
                          padding: 0,
                          height: sizes.createRequestBtnHeight,
                        },
                        isWebLandscape && {
                          width: '30%',
                          alignSelf: isRTL ? 'flex-end' : 'flex-start',
                          marginBottom: sizes.infoSectionMarginBottom,
                        },
                      ]}
                      onPress={() => {
                        setAppLoading(true);
                        jobsController.actions
                          .selectProvider(currentJobId, userId)
                          .then(() => {
                            setAppLoading(false);
                          })
                          .catch((e) => {
                            console.log('Failed to select provider', e);
                            setAppLoading(false);
                          });
                      }}
                    >
                      <Text
                        style={[
                          {
                            fontSize: sizes.professionSize,
                            color:
                              themeController.current?.buttonTextColorPrimary,
                          },
                        ]}
                      >
                        {t('userSummary.approve', { defaultValue: 'Approve' })}
                      </Text>
                    </TouchableOpacity>
                  </>
                )}
              </View>
            )}

            {/* {status === 'store-in-progress' && (
                  <View>
                    <TouchableOpacity
                      style={[
                        styles.primaryBtn,
                        {
                          backgroundColor:
                            themeController.current?.buttonColorPrimaryDefault,
                          borderRadius: sizes.borderRadius,
                          alignItems: 'center',
                          justifyContent: 'center',
                          padding: 0,
                          height: sizes.createRequestBtnHeight,
                        },
                        isWebLandscape && {
                          width: '30%',
                          alignSelf: isRTL ? 'flex-end' : 'flex-start',
                          marginBottom: sizes.infoSectionMarginBottom,
                        },
                      ]}
                      onPress={() => {
                        jobsController.actions
                          .removeExecutor(currentJobId)
                          .then(() => {
                            setModalVisible(false);
                            closeAllModal();
                          });
                      }}
                    >
                      <Text
                        style={[
                          {
                            fontSize: sizes.professionSize,
                            color:
                              themeController.current?.buttonTextColorPrimary,
                          },
                        ]}
                      >
                        {t('userSummary.removeExecutor', {
                          defaultValue: 'Remove executor',
                        })}
                      </Text>
                    </TouchableOpacity>
                  </View>
                )} */}
          </View>
        </View>
      </AppModal>

      <PurchaseModal
        visible={purchaseModalVisible}
        onClose={() => setPurchaseModalVisible(false)}
        type='regular'
        onPurchase={handleUserRevealTry}
        onPayWithCoupons={handlePayCouponsReveal}
        price={usersReveal?.product ? `${usersReveal.product.price} ${usersReveal.product.currency}` : ''}
      />

      <ConfirmSelectProviderModal
        visible={confirmModalVisible}
        onClose={() => setConfirmModalVisible(false)}
        onConfirm={async () => {
          try {
            await jobsController.actions.approveProvider(currentJobId, userId);
            return true;
          } catch (error) {
            logError('Error approving provider:', error);
            return false;
          }
        }}
        providerName={
          is_deleted
            ? t('profile.deleted_user')
            : `${name} ${surname}`
        }
        onSuccessClose={() => {
          setConfirmModalVisible(false);
          setModalVisible(false);
          setShowContactInfo(false);
          closeAllModal();
        }}
      />
    </>
  );
};

export default UserSummaryBlock;

const styles = StyleSheet.create({
  summaryContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    // borderWidth: 1,
    // borderColor: 'rgba(0,0,0,0.05)',
    // shadowColor: '#000',
    // shadowOffset: { width: 0, height: 2 },
    // shadowOpacity: 0.05,
    // shadowRadius: 4,
    // elevation: 2,
  },
  avatarNameContainer: {
    alignItems: 'center',
  },
  avatar: {
    backgroundColor: '#ddd',
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarPlaceholder: {
    backgroundColor: '#ddd',
    justifyContent: 'center',
    alignItems: 'center',
  },
  nameText: {
    fontWeight: '500',
  },
  visitButton: {},
  visitButtonText: {
    textDecorationLine: 'underline',
  },
  modalContent: {},
  modalAvatar: {
    alignSelf: 'center',
  },
  modalAvatarPlaceholder: {
    backgroundColor: '#ddd',
    justifyContent: 'center',
    alignItems: 'center',
    alignSelf: 'center',
  },
  modalName: {
    textAlign: 'center',
  },
  centerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  wrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  professionBadge: {
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  typeBadge: {
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  typeText: {
    color: '#444',
  },
  sectionTitle: {
    // fontWeight: '600',
    // color: '#333',
  },
  aboutText: {
    color: '#444',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderColor: '#ccc',
    justifyContent: 'space-between',
  },
  modalTitle: {
    fontWeight: 'bold',
    color: '#0A62EA',
    fontFamily: 'Rubik-Bold',
  },
  primaryBtn: {
    alignItems: 'center',
  },
  primaryText: {},

  // фон модалки (перехватчик кликов)
  backdrop: {
    flex: 1,
  },
  // панель контента модалки (справа)
  panel: {
    // базовые значения переопределяются динамически через inline-стили
  },
});
