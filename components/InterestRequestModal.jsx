import React, { useState, useMemo, useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Platform,
  Image,
  ActivityIndicator,
  ScrollView,
  TextInput,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { useComponentContext } from '../context/globalAppContext';
import { useWindowInfo } from '../context/windowContext';
import { icons } from '../constants/icons';
import { scale, scaleByHeight, scaleByHeightMobile } from '../utils/resizeFuncs';
import BaseActionModal from './BaseActionModal';
import PaymentFlowStep from './PaymentFlowStep';
import PaymentLegalNotice from './PaymentLegalNotice';
import CustomDateTimeInput from './ui/CustomDateTimeInput';
import { moveToTimezone } from '../utils/datetimeTimezone';

// в”Ђв”Ђв”Ђ Internal Helper Components (Defined outside to prevent focus loss) в”Ђв”Ђв”Ђ

const PaginationDots = ({ activeStep, sizes, theme, t, isRTL }) => (
  <View style={[styles.paginationContainer, { marginBottom: sizes.paginationMarginBottom }]}>
    <View style={[styles.dotsRow, isRTL && { flexDirection: 'row-reverse' }, { marginBottom: sizes.dotsRowMarginBottom }]}>
      <View style={[styles.dot, {
        width: activeStep === 1 ? sizes.dotActiveSize : sizes.dotInactiveSize,
        height: activeStep === 1 ? sizes.dotActiveSize : sizes.dotInactiveSize,
        backgroundColor: activeStep === 1 ? theme.primaryColor : theme.defaultBlocksMockBackground,
        borderRadius: (activeStep === 1 ? sizes.dotActiveSize : sizes.dotInactiveSize) / 2,
        marginHorizontal: sizes.dotMarginHorizontal,
      }]} />
      <View style={[styles.dot, {
        width: activeStep === 2 ? sizes.dotActiveSize : sizes.dotInactiveSize,
        height: activeStep === 2 ? sizes.dotActiveSize : sizes.dotInactiveSize,
        backgroundColor: activeStep === 2 ? theme.primaryColor : theme.defaultBlocksMockBackground,
        borderRadius: (activeStep === 2 ? sizes.dotActiveSize : sizes.dotInactiveSize) / 2,
        marginHorizontal: sizes.dotMarginHorizontal,
      }]} />
    </View>
    <Text style={[styles.stepText, { fontSize: sizes.stepTextFontSize, color: theme.formInputLabelColor }]}>
      {t('interestRequest.step_of', { current: activeStep, total: 2, defaultValue: `Step ${activeStep} of 2` })}
    </Text>
  </View>
);

const SuccessHeader = ({ subtitle, text, sizes, theme }) => (
  <View style={[styles.successHeaderContainer, { marginBottom: sizes.successHeaderMarginBottom }]}>
    <Image
      source={icons.checkDefault}
      style={[
        styles.successCircle,
        {
          width: sizes.successCircleSize,
          height: sizes.successCircleSize,
          marginBottom: sizes.successCircleMarginBottom
        }
      ]}
    />
    {subtitle && (
      <View style={[styles.subtitleBox, { borderBottomColor: theme.defaultBlocksMockBackground, paddingBottom: sizes.subtitleBoxPaddingBottom }]}>
        <Text style={[styles.successSubtitle, { color: theme.primaryColor, fontSize: sizes.statusTitleSize, marginBottom: sizes.successSubtitleMarginBottom }]}>{subtitle}</Text>
        {text && <Text style={[styles.successText, { color: theme.formInputLabelColor, fontSize: sizes.statusTextSize }]}>{text}</Text>}
      </View>
    )}
  </View>
);

const FormInput = ({ label, value, placeholder, onChangeText, hint, keyboardType, sizes, theme, isRTL, error, t }) => (
  <View style={[styles.inputWrapper, { marginBottom: sizes.sectionMarginBottom }]}>
    <Text style={[styles.inputLabelOutside, { color: theme.textColor, fontSize: sizes.sectionHeaderFontSize, marginBottom: sizes.sectionHeaderMarginBottom, textAlign: isRTL ? 'right' : 'left' }]}>
      {label}
    </Text>
    <View style={[
      styles.inputContainer,
      {
        backgroundColor: theme.formInputBackground,
        height: sizes.buttonHeight,
        borderRadius: sizes.borderRadius,
        paddingHorizontal: sizes.inputPaddingHorizontal,
        borderWidth: error ? 1 : 0,
        borderColor: theme.errorTextColor
      }
    ]}>
      <Text style={[styles.inputLabelInside, { color: theme.formInputLabelColor, fontSize: sizes.hintSize, left: sizes.inputPaddingHorizontal, top: sizes.inputLabelInsideTop }]}>
        {t('interestRequest.price_input_label', { defaultValue: 'Your price' })}
      </Text>
      <TextInput
        accessibilityLabel={t('interestRequest.price_input_label', { defaultValue: 'Your price' })}
        style={[styles.textInput, { color: theme.textColor, fontSize: sizes.inputTextSize, textAlign: isRTL ? 'right' : 'left', marginTop: sizes.textInputMarginTop }]}
        value={value}
        onChangeText={(text) => {
          const numericValue = text.replace(/[^0-9.]/g, '');
          onChangeText(numericValue);
        }}
        placeholder={placeholder}
        placeholderTextColor={theme.formInputPlaceholderColor}
        keyboardType="numeric"
      />
    </View>
    {hint && <Text style={[styles.hintText, { color: theme.unactiveTextColor, fontSize: sizes.hintSize, textAlign: isRTL ? 'right' : 'left', marginTop: sizes.hintTextMarginTop }]}>{hint}</Text>}
  </View>
);

const DateInput = ({
  label,
  modalTitle,
  value,
  localValue,
  onChange,
  sizes,
  error,
  placeholder,
  minValue,
  maxValue,
  minErrorMessage,
  maxErrorMessage,
  timezone,
  onTimezoneChange,
}) => (
  <CustomDateTimeInput
    label={label}
    modalTitle={modalTitle}
    value={value}
    localValue={localValue}
    onChange={onChange}
    error={error}
    mode="datetime"
    placeholder={placeholder}
    minValue={minValue}
    maxValue={maxValue}
    minErrorMessage={minErrorMessage}
    maxErrorMessage={maxErrorMessage}
    timezone={timezone}
    onTimezoneChange={onTimezoneChange}
    containerStyle={{
      height: sizes.buttonHeight,
      borderRadius: sizes.borderRadius,
      paddingHorizontal: sizes.inputPaddingHorizontal,
    }}
  />
);

const InterestRequestModal = ({
  visible,
  onClose,
  isBusinessJob,
  hasSubscription,
  requirePrice = true, // ask for the price (false when the job already has one)
  requireDate = true, // ask for the dates (false when the job already has them)
  price, // Total price for payment e.g. "$1.99"
  onConfirm, // callback(formData, paymentOptions)
  onPayWithCoupons,
  onOpenSubscriptions,
  formData,
  setFormData,
  step,
  setStep,
}) => {
  const {
    themeController,
    languageController,
    paymentsManagerController,
    couponsManagerController,
  } = useComponentContext();
  const theme = themeController.current;
  const { height, width, isLandscape } = useWindowInfo();
  const isWebLandscape = Platform.OS === 'web' && isLandscape;
  const { t } = useTranslation();
  const isRTL = languageController.isRTL;

  // в”Ђв”Ђв”Ђ State в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ
  const [selectedMethodId, setSelectedMethodId] = useState(null);
  const [saveForFuture, setSaveForFuture] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({ price: false, date: false });
  const [showAddMethod, setShowAddMethod] = useState(false);
  const [newMethodId, setNewMethodId] = useState(null);

  const savedMethods = paymentsManagerController?.savedMethods ?? [];
  const availableMethods = paymentsManagerController?.availableMethods ?? [];
  const couponsCount = couponsManagerController?.balance ?? 0;

  const needsForm = requirePrice || requireDate;

  // в”Ђв”Ђв”Ђ Effect: Reset/Initialize в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ
  useEffect(() => {
    if (visible) {
      couponsManagerController?.refreshBalance?.();
      // Only set step automatically if it's not already set to something meaningful or if it's a fresh open
      if (isBusinessJob && !hasSubscription && !needsForm) {
        setStep(2);
      }
      setFieldErrors({ price: false, date: false });
      setShowAddMethod(false);
      setNewMethodId(availableMethods.length > 0 ? availableMethods[0] : null);
      if (savedMethods.length > 0) {
        const defaultMethod = savedMethods.find(m => m.default) || savedMethods[0];
        setSelectedMethodId(defaultMethod.id);
      }
    }
  }, [visible, isBusinessJob, hasSubscription, needsForm]);

  // в”Ђв”Ђв”Ђ Sizes (Synchronized with Design Requirements) в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ
  const sizes = useMemo(() => {
    const web = (size) => scaleByHeight(size, height);
    const mobile = (size) => scaleByHeightMobile(size, height);
    const scale = isWebLandscape ? web : mobile;

    return {
      modalWidth: isWebLandscape ? scale(450) : '90%',
      borderRadius: scale(8),
      containerPaddingVertical: scale(32),
      containerPaddingHorizontal: isWebLandscape ? scale(75) : scale(16),
      inputPaddingHorizontal: scale(16),
      // Text
      titleSize: scale(24),
      titleBottomMargin: scale(24),
      // Cross icon
      crossIconSize: scale(24),
      crossIconPosition: scale(12),
      // Method list items
      itemHeight: scale(52),
      itemBorderRadius: scale(4),
      itemPaddingHorizontal: scale(8),
      itemMarginBottom: scale(16),
      itemCircleSize: scale(24),
      itemTitleSize: scale(15),
      itemIconMargin: scale(12),
      itemContentMarginHorizontal: scale(16),
      // Scroll
      methodScrollMaxHeight: isWebLandscape ? scaleByHeight(280, height) : height * 0.32,
      // Section headers
      sectionHeaderFontSize: scale(18),
      sectionHeaderMarginBottom: scale(8),
      sectionMarginBottom: scale(24),
      // Checkbox
      checkboxSize: scale(18),
      checkboxRadius: scale(4),
      checkboxMarginBottom: scale(16),
      checkboxTextSize: scale(16),
      // Status screens
      statusIconSize: scale(64),
      statusTitleSize: scale(20),
      statusTextSize: scale(16),
      // Buttons
      buttonHeight: scale(62),
      buttonTextSize: scale(20),
      // Change method link
      changeLinkMarginTop: scale(16),
      changeLinkTextSize: scale(16),

      // InterestRequest Specific
      dotActiveSize: scale(12),
      dotInactiveSize: scale(8),
      dotGap: scale(8),
      paginationMarginBottom: scale(16),
      stepTextFontSize: scale(16),
      successCircleSize: scale(80),
      successIconSize: scale(40),
      hintSize: scale(12),
      inputTextSize: scale(18),
      totalPriceSize: scale(24),
      couponIconSize: scale(24),
      couponButtonGap: scale(6),
      legalNoticeFontSize: scale(11),
      legalNoticeMarginTop: scale(12),
      legalNoticeMarginBottom: scale(16),
      backButtonMarginBottom: scale(12),
      backButtonGap: scale(6),
      backButtonIconSize: scale(18),
      backButtonTextSize: scale(16),
      backButtonTop: scale(15),

      // New restored sizes
      dotsRowMarginBottom: scale(8),
      dotMarginHorizontal: scale(4),
      smallGap: scale(8),
      buttonMarginTop: scale(12),
      successHeaderMarginBottom: scale(24),
      successCircleMarginBottom: scale(16),
      subtitleBoxPaddingBottom: scale(16),
      successSubtitleMarginBottom: scale(4),
      inputLabelInsideTop: scale(6),
      textInputMarginTop: scale(14),
      hintTextMarginTop: scale(6),
      dateRowMarginTop: scale(14),
      paymentHeaderMarginBottom: scale(24),
      methodsSectionMarginBottom: scale(16),
      confirmTextLineHeight: scale(22),
      // Method icons sizes
      paypalMethodHeight: scale(38),
      paypalMethodWidth: scale(150),
      hypMethodHeight: scale(34),
      hypMethodWidth: scale(80),
      apple_payMethodHeight: scale(38),
      apple_payMethodWidth: scale(140),
      google_payMethodHeight: scale(38),
      google_payMethodWidth: scale(140),
      methodIconWidth: scale(80),
      methodIconHeight: scale(34),
    };
  }, [height, width, isWebLandscape]);

  // в”Ђв”Ђв”Ђ Handlers в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ
  const handleContinue = () => {
    const priceMissing = requirePrice && formData.price.trim() === '';
    const dateMissing = requireDate && formData.startDate === null;

    setFieldErrors({ price: priceMissing, date: dateMissing });
    if (priceMissing || dateMissing) return;

    if (hasSubscription) {
      onConfirm(formData, {});
    } else {
      setStep(2);
    }
  };

  const handleFinalSubmit = () => {
    const savedMethod = savedMethods.find(m => m.id === selectedMethodId);
    const paymentOptions = {
      paymentMethod: savedMethod?.type,
      savedPaymentMethodId: selectedMethodId,
    };
    onConfirm(formData, paymentOptions);
  };

  const handleAddMethodPay = () => {
    const paymentOptions = {
      paymentMethod: newMethodId,
      ...(saveForFuture && { savePaymentMethod: true }),
    };
    onConfirm(formData, paymentOptions);
  };

  const handleDateChange = (field, localField, nextValue, meta) => {
    setFormData(prev => ({
      ...prev,
      [field]: nextValue,
      [localField]: meta?.localDateTime,
      sourceTimezone: meta?.timezone || prev.sourceTimezone,
    }));
    setFieldErrors(prev => ({ ...prev, date: false }));
  };

  // Both fields keep the clock time they show; the moments follow the new zone.
  const handleTimezoneChange = (timezone) => {
    setFormData(prev => {
      if (timezone === prev.sourceTimezone) return prev;
      const start = moveToTimezone(prev.startDate, prev.startLocal, prev.sourceTimezone, timezone);
      const end = moveToTimezone(prev.endDate, prev.endLocal, prev.sourceTimezone, timezone);
      return {
        ...prev,
        ...(start && { startDate: start.value, startLocal: start.localDateTime }),
        ...(end && { endDate: end.value, endLocal: end.localDateTime }),
        sourceTimezone: timezone,
      };
    });
  };

  const handleBackToForm = () => {
    setShowAddMethod(false);
    setStep(1);
  };

  const renderStepBackButton = () => (
    <TouchableOpacity
      style={[
        styles.stepBackButton,
        {
          alignSelf: isRTL ? 'flex-end' : 'flex-start',
          flexDirection: isRTL ? 'row-reverse' : 'row',
          position: 'absolute',
          top: sizes.backButtonTop,
          [isRTL ? 'right' : 'left']: sizes.crossIconPosition,
          gap: sizes.backButtonGap,
        },
      ]}
      onPress={handleBackToForm}
    >
      <Image
        source={isRTL ? icons.forward : icons.back}
        style={{
          width: sizes.backButtonIconSize,
          height: sizes.backButtonIconSize,
          tintColor: theme.primaryColor,
        }}
        resizeMode="contain"
      />
      <Text style={[styles.stepBackText, { color: theme.primaryColor, fontSize: sizes.backButtonTextSize }]}>
        {t('common.back')}
      </Text>
    </TouchableOpacity>
  );

  // в”Ђв”Ђв”Ђ Render Content в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ
  const renderForm = () => {
    const showHeader = hasSubscription;
    return (
      <View style={styles.content}>
        {showHeader ? (
          <SuccessHeader
            subtitle={t('interestRequest.sub_active_no_fee', { defaultValue: 'Subscription active - no fee' })}
            sizes={sizes}
            theme={theme}
          />
        ) : (
          <PaginationDots activeStep={1} sizes={sizes} theme={theme} t={t} isRTL={isRTL} />
        )}

        <Text style={[styles.modalTitle, { color: theme.textColor, fontSize: sizes.titleSize, marginBottom: sizes.titleBottomMargin }]}>
          {t('interestRequest.your_application', { defaultValue: 'Your application' })}
        </Text>

        {requirePrice && <FormInput
          label={t('interestRequest.price_header', { defaultValue: 'Price' })}
          value={formData.price}
          onChangeText={(v) => {
            setFormData(p => ({ ...p, price: v }));
            setFieldErrors(p => ({ ...p, price: false }));
          }}
          placeholder={isRTL ? "0₪" : "₪0"}
          hint={t('interestRequest.price_hint', { defaultValue: 'Enter the amount you are willing to work for' })}
          sizes={sizes}
          theme={theme}
          isRTL={isRTL}
          error={fieldErrors.price}
          t={t}
        />}

        {requireDate && <View style={[styles.timeSection, { marginBottom: sizes.sectionMarginBottom }]}>
          <Text style={[styles.inputLabelOutside, { color: theme.textColor, fontSize: sizes.sectionHeaderFontSize, marginBottom: sizes.sectionHeaderMarginBottom, textAlign: isRTL ? 'right' : 'left' }]}>
            {t('interestRequest.time_label', { defaultValue: 'Available time' })}
          </Text>
          <View style={{ gap: sizes.itemMarginBottom / 2, marginBottom: sizes.smallGap }}>
            <DateInput
              label={t('common.from', { defaultValue: 'From' })}
              modalTitle={t('dateTimePicker.start_time', { defaultValue: 'Start Time' })}
              value={formData.startDate}
              localValue={formData.startLocal}
              onChange={(nextValue, meta) => handleDateChange('startDate', 'startLocal', nextValue, meta)}
              sizes={sizes}
              error={fieldErrors.date}
              placeholder={t('dateTimePicker.select', { defaultValue: 'Select date and time' })}
              maxValue={formData.endDate}
              maxErrorMessage={t('dateTimePicker.start_after_end')}
              timezone={formData.sourceTimezone}
              onTimezoneChange={handleTimezoneChange}
            />
            <DateInput
              label={t('common.to', { defaultValue: 'To' })}
              modalTitle={t('dateTimePicker.end_time', { defaultValue: 'End Time' })}
              value={formData.endDate}
              localValue={formData.endLocal}
              onChange={(nextValue, meta) => handleDateChange('endDate', 'endLocal', nextValue, meta)}
              sizes={sizes}
              error={fieldErrors.date}
              placeholder={t('dateTimePicker.select', { defaultValue: 'Select date and time' })}
              minValue={formData.startDate}
              minErrorMessage={t('dateTimePicker.end_before_start')}
              timezone={formData.sourceTimezone}
              onTimezoneChange={handleTimezoneChange}
            />
          </View>
          <Text style={[styles.hintText, { color: theme.unactiveTextColor, fontSize: sizes.hintSize, textAlign: isRTL ? 'right' : 'left' }]}>
            {t('interestRequest.time_hint', { defaultValue: 'If exact вЂ” pick same date for both' })}
          </Text>
        </View>}

        <TouchableOpacity
          style={[styles.primaryButton, { backgroundColor: theme.primaryColor, height: sizes.buttonHeight, borderRadius: sizes.borderRadius }]}
          onPress={handleContinue}
        >
          <Text style={[styles.buttonText, { color: theme.buttonTextColorPrimary, fontSize: sizes.buttonTextSize }]}>
            {hasSubscription ? t('interestRequest.submit_application', { defaultValue: 'Submit application' }) : t('interestRequest.continue_to_payment', { defaultValue: 'Continue to payment' })}
          </Text>
        </TouchableOpacity>
      </View>
    );
  };

  const renderPayment = () => {
    const isClientJob = !isBusinessJob;

    const step2Header = (
      <>
        {needsForm && <PaginationDots activeStep={2} sizes={sizes} theme={theme} t={t} isRTL={isRTL} />}

        <View style={[styles.paymentHeader, { marginBottom: sizes.paymentHeaderMarginBottom }]}>
          <Text style={[styles.modalTitle, { color: theme.textColor, fontSize: sizes.titleSize, marginBottom: sizes.successSubtitleMarginBottom }]}>
            {isClientJob ? t('interestRequest.payment', { defaultValue: 'Payment' }) : t('interestRequest.submit_application_title', { defaultValue: 'Submit application' })}
          </Text>
          <Text style={[styles.totalPrice, { color: theme.textColor, fontSize: sizes.totalPriceSize }]}>
            {t('interestRequest.total', { defaultValue: 'Total:' })} <Text style={{ color: theme.primaryColor }}>{price}</Text>
          </Text>
        </View>

        <PaymentLegalNotice
          title={t('payment_modal.legal_authorization_title')}
          texts={[
            t('payment_modal.legal_authorization_body'),
            t('payment_modal.legal_authorization_provider_body'),
          ]}
          theme={theme}
          isRTL={isRTL}
          fontSize={sizes.legalNoticeFontSize}
          style={{
            marginTop: sizes.legalNoticeMarginTop,
            marginBottom: sizes.legalNoticeMarginBottom,
          }}
        />
      </>
    );

    const step2Footer = (
      <View style={styles.footerContainer}>
        <TouchableOpacity
          style={[styles.outlineButton, { borderColor: theme.primaryColor, height: sizes.buttonHeight, borderRadius: sizes.borderRadius, backgroundColor: theme.backgroundColor }, !selectedMethodId && { opacity: 0.4 }]}
          onPress={handleFinalSubmit}
          disabled={!selectedMethodId}
        >
          <Text style={[styles.outlineButtonText, { color: theme.primaryColor, fontSize: sizes.buttonTextSize }]}>
            {t('interestRequest.pay_and_submit', { price, defaultValue: `Pay ${price} & Submit` })}
          </Text>
        </TouchableOpacity>

        {onPayWithCoupons && (
          <TouchableOpacity
            style={[
              styles.outlineButton,
              {
                borderColor: theme.buttonColorSecondaryDefault || theme.primaryColor,
                height: sizes.buttonHeight,
                borderRadius: sizes.borderRadius,
                backgroundColor: theme.backgroundColor,
                marginTop: sizes.buttonMarginTop,
              },
            ]}
            onPress={onPayWithCoupons}
          >
            <View
              style={{
                flexDirection: isRTL ? 'row-reverse' : 'row',
                alignItems: 'center',
                justifyContent: 'center',
                width: '100%',
                gap: sizes.couponButtonGap,
              }}
            >
              <Text
                style={[
                  styles.outlineButtonText,
                  {
                    color: theme.buttonColorSecondaryDefault || theme.primaryColor,
                    fontSize: sizes.buttonTextSize,
                  },
                ]}
              >
                {t('payment_modal.pay_with_coupon_balance', {
                  balance: couponsCount,
                })}
              </Text>
              <Image
                source={icons.coupon}
                style={{
                  width: sizes.couponIconSize,
                  height: sizes.couponIconSize,
                  tintColor: theme.buttonColorSecondaryDefault || theme.primaryColor,
                }}
              />
            </View>
          </TouchableOpacity>
        )}

        <TouchableOpacity
          style={[styles.primaryButton, { backgroundColor: theme.primaryColor, height: sizes.buttonHeight, borderRadius: sizes.borderRadius, marginTop: sizes.buttonMarginTop }]}
          onPress={onOpenSubscriptions}
        >
          <Text style={[styles.buttonText, { color: theme.buttonTextColorPrimary, fontSize: sizes.buttonTextSize }]}>
            {t('payment_modal.get_subscription', { defaultValue: 'Get a subscription' })}
          </Text>
        </TouchableOpacity>
      </View>
    );

    return (
      <PaymentFlowStep
        showAddMethod={showAddMethod}
        setShowAddMethod={setShowAddMethod}
        availableMethods={availableMethods}
        savedMethods={savedMethods}
        selectedMethodId={selectedMethodId}
        setSelectedMethodId={setSelectedMethodId}
        newMethodId={newMethodId}
        setNewMethodId={setNewMethodId}
        saveForFuture={saveForFuture}
        setSaveForFuture={setSaveForFuture}
        sizes={sizes}
        theme={theme}
        t={t}
        isRTL={isRTL}
        step2Header={step2Header}
        step2Footer={step2Footer}
        addMethodNotice={
          <PaymentLegalNotice
            title={t('payment_modal.legal_authorization_title')}
            texts={[
              t('payment_modal.legal_authorization_body'),
              t('payment_modal.legal_authorization_provider_body'),
            ]}
            theme={theme}
            isRTL={isRTL}
            fontSize={sizes.legalNoticeFontSize}
            style={{ marginBottom: sizes.legalNoticeMarginBottom }}
          />
        }
        onAddMethodPay={handleAddMethodPay}
        addMethodPayLabel={`${t('payment_modal.pay')} ${price}`}
      />
    );
  };

  const renderBusinessSubscribed = () => (
    <View style={styles.content}>
      <SuccessHeader
        subtitle={t('interestRequest.sub_active', { defaultValue: 'Subscription active' })}
        text={t('interestRequest.sub_free_info', { defaultValue: 'Application is free with your subscription' })}
        sizes={sizes}
        theme={theme}
      />

      <Text style={[styles.modalTitle, { color: theme.textColor, fontSize: sizes.titleSize, textAlign: 'center', marginBottom: sizes.titleBottomMargin }]}>
        {t('interestRequest.submit_your_app_query', { defaultValue: 'Submit your application?' })}
      </Text>

      <Text style={[styles.confirmText, { color: theme.unactiveTextColor, fontSize: sizes.sectionHeaderFontSize, textAlign: 'center', marginBottom: sizes.sectionMarginBottom, lineHeight: sizes.confirmTextLineHeight }]}>
        {t('interestRequest.interest_sent_immediately', { defaultValue: 'Your interest will be sent to the client immediately.' })}
      </Text>

      <TouchableOpacity
        style={[styles.primaryButton, { backgroundColor: theme.primaryColor, height: sizes.buttonHeight, borderRadius: sizes.borderRadius }]}
        onPress={() => onConfirm({}, {})}
      >
        <Text style={[styles.buttonText, { color: theme.buttonTextColorPrimary, fontSize: sizes.buttonTextSize }]}>
          {t('interestRequest.submit_application', { defaultValue: 'Submit application' })}
        </Text>
      </TouchableOpacity>
    </View>
  );

  // в”Ђв”Ђв”Ђ Main Content Selector в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ
  let content;
  if (isBusinessJob && hasSubscription && !needsForm) {
    content = renderBusinessSubscribed();
  } else if (step === 2) {
    content = renderPayment();
  } else {
    content = renderForm();
  }

  return (
    <>
      <BaseActionModal
        visible={visible}
        onClose={() => {
          if (showAddMethod) {
            setShowAddMethod(false);
          } else {
            onClose();
          }
        }}
        sizes={sizes}
        theme={theme}
        isRTL={isRTL}
        overlayColor="rgba(59, 70, 99, 0.6)"
      >
        <ScrollView style={{ width: '100%' }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <View style={{ width: '100%' }}>
            {content}
            {step === 2 && !showAddMethod && needsForm && !hasSubscription && renderStepBackButton()}
          </View>
        </ScrollView>
      </BaseActionModal>
    </>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(59, 70, 99, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  container: {
    position: 'relative',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 10,
    elevation: 5,
  },
  closeBtn: {
    position: 'absolute',
    zIndex: 10,
  },
  content: {
    width: '100%',
  },
  // Pagination
  paginationContainer: {
    alignItems: 'center',
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
  },
  stepText: {
    fontFamily: 'Rubik-Medium',
  },
  stepBackButton: {
    alignItems: 'center',
  },
  stepBackText: {
    fontFamily: 'Rubik-Medium',
  },
  // Success Header
  successHeaderContainer: {
    alignItems: 'center',
  },
  successCircle: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  subtitleBox: {
    alignItems: 'center',
    borderBottomWidth: 1,
    width: '100%',
  },
  successSubtitle: {
    fontFamily: 'Rubik-Medium',
    textAlign: 'center',
  },
  successText: {
    fontFamily: 'Rubik-Regular',
    textAlign: 'center',
  },
  // General
  modalTitle: {
    fontFamily: 'Rubik-Bold',
    textAlign: 'center',
  },
  inputWrapper: {
  },
  inputLabelOutside: {
    fontFamily: 'Rubik-Bold',
  },
  inputContainer: {
    justifyContent: 'center',
    position: 'relative',
  },
  inputLabelInside: {
    position: 'absolute',
    fontFamily: 'Rubik-Medium',
  },
  textInput: {
    fontFamily: 'Rubik-Medium',
    padding: 0,
  },
  hintText: {
    fontFamily: 'Rubik-Regular',
  },
  timeSection: {
  },
  row: {
    flexDirection: 'row',
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dateText: {
    fontFamily: 'Rubik-Medium',
  },
  // Buttons
  footerContainer: {
    width: '100%',
  },
  primaryButton: {
    width: '100%',
    justifyContent: 'center',
    alignItems: 'center',
  },
  outlineButton: {
    width: '100%',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
  },
  buttonText: {
    fontFamily: 'Rubik-Medium',
  },
  outlineButtonText: {
    fontFamily: 'Rubik-Medium',
  },
  // Payment
  paymentHeader: {
    alignItems: 'center',
  },
  totalPrice: {
    fontFamily: 'Rubik-Bold',
  },
  methodsSection: {
  },
  methodsLabel: {
    fontFamily: 'Rubik-Medium',
  },
  methodsScroll: {
    width: '100%',
  },
  methodItem: {
    width: '100%',
    alignItems: 'center',
  },
  methodLabel: {
    fontFamily: 'Rubik-Medium',
  },
  addMethodLink: {
    alignSelf: 'center',
  },
  addMethodText: {
    fontFamily: 'Rubik-Bold',
    textDecorationLine: 'underline',
  },
  checkboxRow: {
    alignItems: 'center',
  },
  checkbox: {
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  checkboxText: {
    fontFamily: 'Rubik-Medium',
    flex: 1,
  },
  confirmText: {
    fontFamily: 'Rubik-Regular',
  },
});

export default InterestRequestModal;

