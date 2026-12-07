import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Platform,
  Image,
  ScrollView,
} from 'react-native';
import { useWindowInfo } from '../context/windowContext';
import { scaleByHeight, scaleByHeightMobile } from '../utils/resizeFuncs';
import { useTranslation } from 'react-i18next';
import { useComponentContext } from '../context/globalAppContext';
import ImagePickerModal from './ui/ImagePickerModal';
import AppModal from './ui/AppModal';
import AppHeading from './ui/AppHeading';
import { icons } from '../constants/icons';
import { ACCESSIBILITY_HIT_SLOP } from '../constants/themes';
import { uploadImageAsset } from '../src/files/uploadFile';
import { logError } from '../utils/log_util';
import { useNotification } from '../src/render';

const AddProfessionModal = ({ visible, onClose, onSubmit }) => {
  const { themeController, languageController, user, setAppLoading } = useComponentContext();
  const { height, width, isLandscape } = useWindowInfo();
  const isWebLandscape = Platform.OS === 'web' && isLandscape;
  const { t } = useTranslation();
  const { showError } = useNotification();
  const isRTL = languageController.isRTL;

  const [passportPhotos, setPassportPhotos] = useState([]);
  const [certificatePhotos, setCertificatePhotos] = useState([]);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [activePicker, setActivePicker] = useState(null); // 'passport' or 'certificate'

  const sizes = useMemo(() => {
    const scale = isWebLandscape ? scaleByHeight : scaleByHeightMobile;
    return {
      modalWidth: isWebLandscape ? scale(450) : width * 0.9,
      modalMaxHeight: isWebLandscape ? height * 0.8 : height,
      borderRadius: scale(8),
      padding: scale(24),
      paddingVertical: scale(40),
      paddingHorizontal: scale(24),
      headerBottomMargin: scale(32),
      titleSize: scale(24),
      descriptionSize: scale(18),
      crossSpace: scale(8),
      iconSize: scale(24),
      buttonHeight: scale(62),
      buttonFontSize: scale(16),
      uploadRowHeight: scale(64),
      uploadRowWidth: isWebLandscape ? '100%' : '100%',
      uploadRowPaddingH: scale(16),
      uploadRowMarginBottom: scale(16),
      uploadIconSize: scale(40),
      uploadTextSize: scale(16),
      imageGridGap: scale(8),
      imageSize: scale(100),
      textMarginH: scale(10),
      removeIconSize: scale(16),
      successIconContainerSize: scale(112),
      successIconSize: scale(112),
      successTitleMarginTop: scale(24),
      successDescriptionMarginTop: scale(8),
      successButtonMarginTop: scale(32),
    };
  }, [height, width, isWebLandscape]);

  const handleOpenPicker = (type) => {
    setActivePicker(type);
    setPickerVisible(true);
  };

  // const handleAddImages = (images) => {
  //   if (activePicker === 'passport') {
  //     setPassportPhotos((prev) => [...prev, ...images]);
  //   } else if (activePicker === 'certificate') {
  //     setCertificatePhotos((prev) => [...prev, ...images]);
  //   }
  //   setPickerVisible(false);
  //   setActivePicker(null);
  // };

  const handleAddImages = async (uris) => {
    setAppLoading(true);
    try {
      const uploadedUrls = await Promise.all(
        uris.map(async (uri) => {
          // если хочешь лимит размера для локальных файлов:
          // if (uri.startsWith('file://')) await checkFileSize(uri, 5);

          const res = await uploadImageAsset(uri, { purpose: 'document', fileName: activePicker || 'document' });
          return res?.url || null;
        })
      );

      if (activePicker === 'passport') {
        setPassportPhotos((prev) => [...prev, ...uploadedUrls.filter(Boolean)]);
      } else if (activePicker === 'certificate') {
        setCertificatePhotos((prev) => [
          ...prev,
          ...uploadedUrls.filter(Boolean),
        ]);
      }
      setPickerVisible(false);
      setActivePicker(null);
    } catch (e) {
      logError('Ошибка загрузки изображений:', e);
      showError(e?.message || t('errors.unexpected_error'));
    } finally {
      setAppLoading(false);
    }
  };

  const handleRemoveImage = (index, type) => {
    if (type === 'passport') {
      setPassportPhotos((prev) => prev.filter((_, i) => i !== index));
    } else {
      setCertificatePhotos((prev) => prev.filter((_, i) => i !== index));
    }
  };

  const handleSubmit = () => {
    const requestData = {
      passport_photos: passportPhotos,
      certificate_photos: certificatePhotos,
    };

    onSubmit(requestData);
  };

  const handleClose = () => {
    onClose();
    setTimeout(() => {
      setIsSubmitted(false);
      setPassportPhotos([]);
      setCertificatePhotos([]);
    }, 300);
  };

  const styles = StyleSheet.create({
    modalOverlay: {
      flex: 1,
      backgroundColor: 'rgba(0, 0, 0, 0.5)',
      justifyContent: 'center',
      alignItems: 'center',
    },
    modalContainer: {
      width: sizes.modalWidth,
      maxHeight: sizes.modalMaxHeight,
      backgroundColor: themeController.current?.backgroundColor,
      borderRadius: sizes.borderRadius,
      paddingVertical: sizes.paddingVertical,
      paddingHorizontal: sizes.paddingHorizontal,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 10 },
      shadowOpacity: 0.25,
      shadowRadius: 20,
      elevation: 20,
      alignItems: 'center',
      position: 'relative',
      boxSizing: 'border-box',
    },
    header: {
      flexDirection: isRTL ? 'row-reverse' : 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: sizes.headerBottomMargin,
    },
    title: {
      fontSize: sizes.titleSize,
      fontWeight: 'bold',
      color: themeController.current?.textColor,
      flex: 1,
      textAlign: isRTL ? 'right' : 'left',
    },
    crossIcon: {
      width: sizes.iconSize,
      height: sizes.iconSize,
      tintColor: themeController.current?.textColor,
    },
    submitButton: {
      height: sizes.buttonHeight,
      width: '100%',
      backgroundColor: themeController.current?.buttonColorPrimaryDefault,
      borderRadius: sizes.borderRadius,
      justifyContent: 'center',
      alignItems: 'center',
      marginTop: sizes.uploadRowMarginBottom,
    },
    submitButtonText: {
      color: themeController.current?.buttonTextColorPrimary,
      fontSize: sizes.buttonFontSize,
    },
    uploadRow: {
      minHeight: sizes.uploadRowHeight,
      width: sizes.uploadRowWidth,
      backgroundColor: themeController.current?.formInputBackground,
      borderRadius: sizes.borderRadius,
      flexDirection: isRTL ? 'row-reverse' : 'row',
      alignItems: 'center',
      paddingHorizontal: sizes.uploadRowPaddingH,
      paddingVertical: sizes.crossSpace,
      justifyContent: 'space-between',
      marginBottom: sizes.uploadRowMarginBottom,
    },
    uploadRowInfo: {
      flex: 1,
      flexDirection: isRTL ? 'row-reverse' : 'row',
      alignItems: 'center',
    },
    uploadText: {
      flex: 1,
      fontSize: sizes.uploadTextSize,
      color: themeController.current?.textColor,
      marginHorizontal: sizes.textMarginH,
      textAlign: isRTL ? 'right' : 'left',
    },
    imageGrid: {
      // Order is handled in JS (renderImageGrid reverses the array for RTL)
      // instead of here — row-reverse on a ScrollView's contentContainerStyle
      // isn't reliable, and combining both would double-reverse back to LTR.
      flexDirection: 'row',
      // flexWrap: 'wrap',
      gap: sizes.imageGridGap,
      marginBottom: sizes.padding,
    },
    imageContainer: {
      position: 'relative',
      backgroundColor: themeController.current?.formInputBackground,
      borderRadius: sizes.borderRadius,
    },
    image: {
      width: sizes.imageSize,
      height: sizes.imageSize,
      borderRadius: sizes.borderRadius,
    },
    removeButton: {
      position: 'absolute',
      top: sizes.crossSpace / 2,
      right: sizes.crossSpace / 2,
      backgroundColor: themeController.current?.backgroundColor + '80',
      borderRadius: sizes.removeIconSize,
      padding: sizes.crossSpace / 4,
    },
    // Success view styles
    successContainer: {
      alignItems: 'center',
      width: '100%',
    },
    successIconContainer: {
      width: sizes.successIconContainerSize,
      height: sizes.successIconContainerSize,
      borderRadius: sizes.successIconContainerSize / 2,
      backgroundColor:
        themeController.current?.buttonColorPrimaryDefault + '20',
      justifyContent: 'center',
      alignItems: 'center',
    },
    successTitle: {
      fontSize: sizes.titleSize,
      fontWeight: 'bold',
      color: themeController.current?.primaryColor,
      marginTop: sizes.successTitleMarginTop,
      textAlign: 'center',
    },
    successDescription: {
      fontSize: sizes.descriptionSize,
      color: themeController.current?.unactiveTextColor,
      marginTop: sizes.successDescriptionMarginTop,
      textAlign: 'center',
      lineHeight: sizes.descriptionSize * 1.25,
    },
    okButton: {
      height: sizes.buttonHeight,
      backgroundColor: themeController.current?.buttonColorPrimaryDefault,
      borderRadius: sizes.borderRadius,
      justifyContent: 'center',
      alignItems: 'center',
      marginTop: sizes.successButtonMarginTop,
      width: '100%',
    },
    okButtonText: {
      color: themeController.current?.buttonTextColorPrimary,
      fontSize: sizes.buttonFontSize,
      fontWeight: 'bold',
    },
  });

  const renderImageGrid = (photos, type) => (
    <ScrollView contentContainerStyle={styles.imageGrid} horizontal={true}>
      {/* row-reverse on a ScrollView's contentContainerStyle isn't reliable —
          reverse the array itself, keeping each item's original index so
          removal still targets the right photo regardless of display order. */}
      {(isRTL ? photos.map((photo, i) => ({ photo, i })).reverse() : photos.map((photo, i) => ({ photo, i }))).map(({ photo, i: index }) => (
        <View key={index} style={styles.imageContainer}>
          <Image source={{ uri: photo }} style={styles.image} />
          <TouchableOpacity
            style={styles.removeButton}
            onPress={() => handleRemoveImage(index, type)}
            accessible={true}
            accessibilityRole="button"
            accessibilityLabel={t('common.remove', { defaultValue: 'מחק' })}
          >
            <Image
              source={icons.cross}
              style={{
                width: sizes.removeIconSize,
                height: sizes.removeIconSize,
                tintColor: themeController.current?.textColor,
              }}
            />
          </TouchableOpacity>
        </View>
      ))}
    </ScrollView>
  );

  return (
    <AppModal visible={visible} transparent={true} onRequestClose={handleClose}>
      <View style={styles.modalOverlay}>
        <View
          style={styles.modalContainer}
          accessibilityViewIsModal={true}
          role="dialog"
          aria-modal="true"
        >
          {isSubmitted ? (
            <>
              <View style={styles.successContainer}>
                <View style={styles.successIconContainer}>
                  <Image
                    source={icons.checkDefault}
                    style={{
                      width: sizes.successIconSize,
                      height: sizes.successIconSize,
                    }}
                    accessible={false}
                    aria-hidden={true}
                  />
                </View>
                <AppHeading level={2} style={styles.successTitle}>
                  {t('professions.verification.success_title')}
                </AppHeading>
                <Text style={styles.successDescription}>
                  {t('professions.verification.success_description')}
                </Text>
                <TouchableOpacity
                  style={styles.okButton}
                  onPress={handleClose}
                  accessible={true}
                  accessibilityRole="button"
                  accessibilityLabel={t('common.ok')}
                >
                  <Text style={styles.okButtonText}>{t('common.ok')}</Text>
                </TouchableOpacity>
              </View>
              <TouchableOpacity
                onPress={handleClose}
                style={{
                  position: 'absolute',
                  top: sizes.crossSpace,
                  right: sizes.crossSpace,
                }}
                accessible={true}
                accessibilityRole="button"
                accessibilityLabel={t('common.close', { defaultValue: 'סגור' })}
                hitSlop={ACCESSIBILITY_HIT_SLOP}
              >
                <Image source={icons.cross} style={styles.crossIcon} accessible={false} aria-hidden={true} />
              </TouchableOpacity>
            </>
          ) : (
            <>
              <View style={styles.header}>
                <AppHeading level={2} style={styles.title}>
                  {t('professions.verification.title')}
                </AppHeading>
              </View>
              <TouchableOpacity
                onPress={handleClose}
                style={{
                  position: 'absolute',
                  top: sizes.crossSpace,
                  right: sizes.crossSpace,
                }}
                accessible={true}
                accessibilityRole="button"
                accessibilityLabel={t('common.close', { defaultValue: 'סגור' })}
                hitSlop={ACCESSIBILITY_HIT_SLOP}
              >
                <Image source={icons.cross} style={styles.crossIcon} accessible={false} aria-hidden={true} />
              </TouchableOpacity>
              <ScrollView style={{ width: '100%' }}>
                {/* Passport Upload */}
                <TouchableOpacity
                  style={styles.uploadRow}
                  onPress={() => handleOpenPicker('passport')}
                  accessible={true}
                  accessibilityRole="button"
                  accessibilityLabel={t('professions.verification.passport')}
                >
                  <View style={styles.uploadRowInfo}>
                    <Image
                      source={icons.passport}
                      style={{
                        width: sizes.uploadIconSize,
                        height: sizes.uploadIconSize,
                      }}
                    />
                    <Text style={styles.uploadText}>
                      {t('professions.verification.passport_photo')}
                    </Text>
                  </View>
                  <Image
                    source={icons.plus}
                    style={{
                      width: sizes.uploadIconSize,
                      height: sizes.uploadIconSize,
                      tintColor: themeController.current?.primaryColor,
                    }}
                  />
                </TouchableOpacity>
                {passportPhotos.length > 0 &&
                  renderImageGrid(passportPhotos, 'passport')}

                {/* Certificate Upload */}
                <TouchableOpacity
                  style={styles.uploadRow}
                  onPress={() => handleOpenPicker('certificate')}
                >
                  <View style={styles.uploadRowInfo}>
                    <Image
                      source={icons.id}
                      style={{
                        width: sizes.uploadIconSize,
                        height: sizes.uploadIconSize,
                      }}
                    />
                    <Text style={styles.uploadText}>
                      {t('professions.verification.certificate_photo')}
                    </Text>
                  </View>
                  <Image
                    source={icons.plus}
                    style={{
                      width: sizes.uploadIconSize,
                      height: sizes.uploadIconSize,
                      tintColor: themeController.current?.primaryColor,
                    }}
                  />
                </TouchableOpacity>
                {certificatePhotos.length > 0 &&
                  renderImageGrid(certificatePhotos, 'certificate')}
              </ScrollView>
              <TouchableOpacity
                disabled={passportPhotos.length === 0 || certificatePhotos.length === 0}
                style={[
                  styles.submitButton,
                  (passportPhotos.length === 0 || certificatePhotos.length === 0) && {
                    opacity: 0.5,
                  },
                ]}
                onPress={handleSubmit}
              >
                <Text style={styles.submitButtonText}>
                  {t('common.submit')}
                </Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      </View>
      <ImagePickerModal
        visible={pickerVisible}
        onClose={() => setPickerVisible(false)}
        onAdd={handleAddImages}
        multiple
      />
    </AppModal>
  );
};

export default AddProfessionModal;
