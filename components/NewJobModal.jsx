import { useEffect, useMemo, useState, useRef } from 'react';
import {
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  Keyboard,
  Pressable,
} from 'react-native';
import { useComponentContext } from '../context/globalAppContext';
import CustomFlatList from './ui/CustomFlatList';
import DateTimeInput from './ui/DateTimeInput';
import DateTimeInputDouble from './ui/DateTimeInputDouble';
import ImagePickerModal from './ui/ImagePickerModal';
import ConfirmModal from './ui/ConfirmModal';
import { icons } from '../constants/icons';
import { uploadImageAsset } from '../src/files/uploadFile';
import { useWindowInfo } from '../context/windowContext';
import { useTranslation } from 'react-i18next';
import { scaleByHeight, scaleByHeightMobile } from '../utils/resizeFuncs';
import { t } from 'i18next';
import SubscriptionsModal from './SubscriptionsModal';
import { createJob, payForJob } from '../src/api/jobs';
import { useNotification } from '../src/render';
import { useWebView } from '../context/webViewContext';
import AutocompletePicker from './ui/AutocompletePicker';
import AddressPicker from './ui/AddressPicker';
import { useLocalization } from '../src/services/useLocalization';
import CustomPicker from './ui/CustomPicker';
import CustomExperiencePicker from './ui/CustomExperiencePicker';
import { formatCurrency } from '../utils/currency_formatter';
import { logError, logWarn } from '../utils/log_util';
import CustomTextInput from './ui/CustomTextInput';
import { getDeviceTimezone, moveToTimezone } from '../utils/datetimeTimezone';
import ImageViewerModal from './ui/ImageViewerModal';
import PublishStatusModal from './PublishStatusModal';
import AppHeading from './ui/AppHeading';
import { ACCESSIBILITY_HIT_SLOP } from '../constants/themes';

async function editJobById(jobId, updates, session) {
  try {
    const token = session?.token?.access_token;

    const response = await fetch(`${session.serverURL}/jobs/${jobId}`, {
      method: 'PATCH',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(updates),
    });

    if (!response.ok) {
      const errorData = await response.json();
      const error = new Error(errorData.error || 'Error updating job');
      error.code = errorData.code;
      throw error;
    }

    const updatedJob = await response.json();
    return updatedJob;
  } catch (error) {
    logError('Ошибка обновления job:', error.message);
    throw error;
  }
}

async function createNewJob(jobData, session, openWebView, updateJobsList, paymentOptions = {}) {
  try {
    // Step 1 — create job record
    const data = await createJob(jobData, session);
    if (!data.job) throw new Error('Job creation failed: no job returned');

    // Step 2 — authorize payment immediately after creation
    const payResult = await payForJob(data.job.id, session, paymentOptions);

    if (payResult.paymentUrl) {
      // A real redirect link always wins, even if success/directAuth also
      // came back true — never silently drop a link the backend gave us.
      openWebView(payResult.paymentUrl, () => { });
    } else if (payResult.success) {
      // Coupon / subscription bypass — job already pending_moderation
      updateJobsList?.();
    } else if (payResult.directAuth) {
      // Saved payment method — direct auth, no redirect needed
      updateJobsList?.();
    } else {
      logWarn('createNewJob: no success/directAuth/paymentUrl in payResult, no redirect opened:', payResult);
      updateJobsList?.();
    }
  } catch (error) {
    logError('Ошибка создания job:', error.message);
    throw error;
  }

  // try {
  //   const token = session?.token?.access_token;

  //   const response = await fetch(`${session.serverURL}/jobs`, {
  //     method: 'POST',
  //     headers: {
  //       'Content-Type': 'application/json',
  //       Authorization: `Bearer ${token}`, // если у тебя авторизация через JWT
  //     },
  //     body: JSON.stringify(jobData),
  //   });

  //   if (!response.ok) {
  //     const errorData = await response.json();
  //     throw new Error(errorData.error || 'Ошибка при создании заявки');
  //   }

  //   const createdJob = await response.json();
  //   return createdJob;
  // } catch (error) {
  //   logInfo('Ошибка создания job:', error.message);
  //   throw error;
  // }
}

// Compares the fields that go through moderation (description/images),
// treating a missing value the same as the empty one the form shows for it.
function isSameModeratedValue(field, a, b) {
  const normalize = (value) => value ?? (field === 'images' ? [] : '');
  return JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));
}

// Job dates are compared as moments, not strings ("+00:00" and ".000Z" are the
// same time), down to the minute so seconds dropped by the form aren't a change.
// Only for values with an offset/"Z" — not startLocal/endLocal.
const toMinute = (value) =>
  value ? Math.floor(new Date(value).getTime() / 60000) : null;
const sameDate = (a, b) => toMinute(a) === toMinute(b);

// варианты статусов и цены
const STATUS_OPTIONS = {
  normal: { i18n: 'default', default: 'Default' },
  top: { i18n: 'top', default: 'TOP' },
  quick: { i18n: 'quick', default: 'Quickly' },
  pro: { i18n: 'pro', default: 'for Pro users' },
};

export default function NewJobModal({
  activeKey = '',
  closeModal,
  redirectToWaiting,
  editMode = false,
  currentJobId = null,
  initialJob = null,
  executorId,
  executor,
}) {
  const {
    themeController,
    session,
    user,
    jobsController,
    languageController,
    setAppLoading,
    subscription,
    jobTypesController,
  } = useComponentContext();
  const { tField } = useLocalization(languageController.current);
  const { width, height, isLandscape, effectiveSidebarWidth = 0 } = useWindowInfo();
  const { t } = useTranslation();
  const { showError, showWarning } = useNotification();
  const isRTL = languageController.isRTL;
  const isWebLandscape = Platform.OS === 'web' && isLandscape;
  const isAndroid = Platform.OS === 'android';
  const isClient = user.current?.account_type === 'client';
  const isBusiness = user.current?.account_type === 'business';

  // Any field the job shows in the UI can potentially be a moderation draft,
  // not just description/images — unsubmitted_edits is read generically here
  // (per-field, since draft values are PATCH-shaped, e.g. plain IDs, not the
  // resolved {id,key,name,...} objects initialJob itself carries) rather than
  // hardcoding which fields go through moderation, so the edit form always
  // resumes whatever was actually rejected instead of the stale-but-live value.
  const editDraft = initialJob?.unsubmitted_edits || {};

  // Объявляем состояния сначала, чтобы они были доступны в useMemo
  const [type, setType] = useState(
    initialJob
      ? (editDraft.type?.key ?? initialJob.type.key) || ''
      : activeKey?.typeKey || activeKey || ''
  );

  const [subType, setSubType] = useState(
    (editDraft.subType?.key ?? initialJob?.subType.key) || activeKey?.subTypeKey || ''
  );

  const descriptionRef = useRef(null);
  const priceRef = useRef(null);

  // Преобразуем данные из jobTypesController в нужный формат
  const jobTypesOptions = useMemo(() => {
    const options = {};
    if (executor != null) {
      executor.professions.forEach((profession) => {
        const { job_type, job_subtype } = profession;
        options[job_type.key] = tField(job_type, 'name');
      });
    } else {
      jobTypesController.jobTypesWithSubtypes?.forEach((type) => {
        options[type.key] = tField(type, 'name');
      });
    }
    return options;
  }, [jobTypesController.jobTypesWithSubtypes, languageController.current]);

  const jobSubTypesOptions = useMemo(() => {
    const options = {};
    if (type) {
      if (executor != null) {
        executor.professions.forEach((profession) => {
          const { job_type, job_subtype } = profession;
          if (job_type.key === type) {
            options[job_subtype.key] = tField(job_subtype, 'name');
          }
        });
      } else if (jobTypesController.jobTypesWithSubtypes) {
        const selectedType = jobTypesController.jobTypesWithSubtypes.find(
          (t) => t.key === type
        );
        if (selectedType?.subtypes) {
          selectedType.subtypes.forEach((subtype) => {
            options[subtype.key] = tField(subtype, 'name');
          });
        }
      }
    }
    return options;
  }, [
    jobTypesController.jobTypesWithSubtypes,
    type,
    languageController.current,
  ]);

  const [statusOptions, setStatusOptions] = useState(STATUS_OPTIONS);
  const sizes = useMemo(() => {
    const webLandscapeScale = (size) => scaleByHeight(size, height);
    const mobileScale = (size) => scaleByHeightMobile(size, height);

    return {
      font: isWebLandscape ? webLandscapeScale(12) : mobileScale(12),
      inputFont: isWebLandscape ? webLandscapeScale(16) : mobileScale(16),
      baseFont: isWebLandscape ? webLandscapeScale(16) : mobileScale(16),
      labelMarginBottom: isWebLandscape ? webLandscapeScale(4) : Platform.OS === 'android' ? -mobileScale(2) : mobileScale(4),
      descriptionLabelMarginBottom: isWebLandscape ? webLandscapeScale(4) : Platform.OS === 'android' ? mobileScale(2) : mobileScale(4),
      padding: isWebLandscape ? webLandscapeScale(4) : mobileScale(8),
      inputContainerPaddingHorizontal: isWebLandscape
        ? webLandscapeScale(16)
        : mobileScale(16),
      inputContainerPaddingVertical: isWebLandscape
        ? webLandscapeScale(10)
        : mobileScale(10),
      margin: isWebLandscape ? webLandscapeScale(18) : mobileScale(10),
      mobileGap: mobileScale(16),
      borderRadius: isWebLandscape ? webLandscapeScale(8) : mobileScale(8),
      thumb: isWebLandscape
        ? webLandscapeScale(128)
        : mobileScale(85, { maxScale: 1.35 }),
      thumbGap: isWebLandscape ? webLandscapeScale(16) : mobileScale(16),
      headerMargin: isWebLandscape ? webLandscapeScale(30) : mobileScale(5),
      modalPadding: isWebLandscape ? webLandscapeScale(45) : mobileScale(35),
      modalRadius: isWebLandscape ? webLandscapeScale(8) : mobileScale(8),
      modalCrossTopRightPos: isWebLandscape
        ? webLandscapeScale(7)
        : mobileScale(10),
      modalTitle: isWebLandscape ? webLandscapeScale(24) : mobileScale(22),
      modalTitleMarginBottom: isWebLandscape
        ? webLandscapeScale(22)
        : mobileScale(22),
      modalSub: isWebLandscape ? webLandscapeScale(20) : mobileScale(20),
      chipFont: isWebLandscape ? webLandscapeScale(14) : mobileScale(14),
      chipHeight: isWebLandscape ? webLandscapeScale(34) : mobileScale(34),
      chipPadH: isWebLandscape ? webLandscapeScale(11) : mobileScale(11),
      chipGap: isWebLandscape ? webLandscapeScale(8) : mobileScale(8),
      chipMarginBottom: isWebLandscape
        ? webLandscapeScale(40 / 3)
        : mobileScale(40 / 3),
      modalCardW: isWebLandscape ? webLandscapeScale(450) : '88%',
      btnH: isWebLandscape ? webLandscapeScale(62) : mobileScale(62),
      btnW: isWebLandscape ? webLandscapeScale(300) : '100%',
      btnMarginBottom: isWebLandscape ? webLandscapeScale(16) : mobileScale(10),
      headerHeight: isWebLandscape ? webLandscapeScale(50) : height * 0.07,
      headerPaddingHorizontal: isWebLandscape
        ? webLandscapeScale(7)
        : mobileScale(3),
      containerPaddingHorizontal: isWebLandscape
        ? webLandscapeScale(20)
        : mobileScale(14),
      inputHeight: isWebLandscape ? webLandscapeScale(64) : mobileScale(64),
      photosLabelSize: isWebLandscape ? webLandscapeScale(18) : mobileScale(18),
      photosLabelMarginBottom: isWebLandscape
        ? webLandscapeScale(14)
        : mobileScale(16),
      saveBtnWidth: isWebLandscape ? webLandscapeScale(380) : '100%',
      saveBtnHeight: isWebLandscape ? webLandscapeScale(62) : mobileScale(62),
      saveBtnFont: isWebLandscape ? webLandscapeScale(20) : mobileScale(20),
      iconSize: isWebLandscape ? webLandscapeScale(24) : mobileScale(24),
      removeIconSize: isWebLandscape ? webLandscapeScale(20) : mobileScale(20),
      removeIconPosition: isWebLandscape
        ? webLandscapeScale(3)
        : mobileScale(4),
      imageSize: isWebLandscape
        ? webLandscapeScale(32)
        : mobileScale(32, { maxScale: 1.35 }),
      crossIconSize: isWebLandscape ? webLandscapeScale(24) : mobileScale(20),
      logoSize: isWebLandscape ? webLandscapeScale(24) : mobileScale(18),
      descriptionHeight: isWebLandscape ? height * 0.12 : mobileScale(70),
      mobileBottomContainerPaddingVertical: mobileScale(16),
      dateTimeGapMobile: mobileScale(20),
      mobileBottomPaddingExtraSpace: mobileScale(120),
    };
  }, [isWebLandscape, height]);

  const [filteredTypes, setFilteredTypes] = useState({});
  const [filteredSubTypes, setFilteredSubTypes] = useState({});

  // Обновляем фильтрованные данные при изменении исходных данных
  useEffect(() => {
    setFilteredTypes(jobTypesOptions);
  }, [jobTypesOptions]);

  useEffect(() => {
    setFilteredSubTypes(jobSubTypesOptions);
    // Очищаем выбранный подтип если он не принадлежит текущему типу
    if (subType && Object.keys(jobSubTypesOptions).length > 0) {
      if (!jobSubTypesOptions[subType]) {
        setSubType('');
      }
    }
  }, [jobSubTypesOptions]);

  // Очищаем подтип при смене типа
  useEffect(() => {
    if (
      type !== (initialJob?.type?.key || activeKey?.typeKey || activeKey || '')
    ) {
      setSubType('');
    }
  }, [type]);

  // Остальные локальные стейты
  const [description, setDescription] = useState(
    editDraft.description ?? initialJob?.description ?? ''
  );
  const [price, setPrice] = useState(editDraft.price ?? initialJob?.price ?? '');
  const [images, setImages] = useState(
    editDraft.images ?? initialJob?.images ?? []
  ); // тут будут уже public URLs
  const [location, setLocation] = useState(editDraft.location ?? initialJob?.location ?? null);
  const [startDateTime, setStartDateTime] = useState(
    editDraft.startDateTime ?? initialJob?.startDateTime ?? null
  );
  const [endDateTime, setEndDateTime] = useState(
    editDraft.endDateTime ?? initialJob?.endDateTime ?? null
  );
  const [startLocal, setStartLocal] = useState(
    editDraft.startLocal ?? initialJob?.startLocal ?? initialJob?.start_local ?? null
  );
  const [endLocal, setEndLocal] = useState(
    editDraft.endLocal ?? initialJob?.endLocal ?? initialJob?.end_local ?? null
  );
  const [sourceTimezone, setSourceTimezone] = useState(
    editDraft.source_timezone ?? initialJob?.source_timezone ?? initialJob?.sourceTimezone ?? getDeviceTimezone()
  );
  // The zone the form opened with, to tell whether the user picked another one.
  const [initialTimezone] = useState(sourceTimezone);
  const [jobType, setJobType] = useState('normal');
  const selectedOption =
    jobsController.products.find((o) => o.type === jobType) ||
    jobsController.products[0];

  const [isExperienceRequired, setIsExperienceRequired] = useState(false);
  const [experience, setExperience] = useState(editDraft.experience ?? initialJob?.experience ?? null);

  // Вспомогательная функция для надежного сопоставления типа/подтипа по key, id, name и локализованным названиям
  const matchJobTypeOrSubtype = (item, val) => {
    if (!item || val === undefined || val === null || val === '') return false;
    let target = val;
    if (typeof target === 'object') {
      target = target.key || target.id || target.name || '';
    }
    const targetStr = String(target).trim().toLowerCase();
    if (!targetStr) return false;

    const candidates = [
      item.key,
      item.id,
      item.name,
      item.name_he,
      item.name_en,
      item.name_ru,
      item.name_i18n?.en,
      item.name_i18n?.he,
      item.name_i18n?.ru,
      item.translations?.en,
      item.translations?.he,
      item.translations?.ru,
    ];

    return candidates.some(
      (c) => c !== undefined && c !== null && String(c).trim().toLowerCase() === targetStr
    );
  };

  // Хук для отслеживания смены type или subType и отображения поля ввода опыта, если профессия требует опыта
  useEffect(() => {
    let requiresExperience = false;
    if (jobTypesController.jobTypesWithSubtypes && type) {
      const selectedTypeObj = jobTypesController.jobTypesWithSubtypes.find(
        (t) => matchJobTypeOrSubtype(t, type)
      );
      // Проверяем, требует ли верификации выбранный тип
      const typeRequiresVerification = selectedTypeObj?.requires_verification === true;

      // Проверяем, требует ли верификации выбранный подтип внутри выбранного типа (или глобально)
      let subTypeRequiresVerification = false;
      if (subType) {
        const foundSubtype =
          selectedTypeObj?.subtypes?.find((st) => matchJobTypeOrSubtype(st, subType)) ||
          jobTypesController.jobTypesWithSubtypes
            .flatMap((t) => t.subtypes || [])
            .find((st) => matchJobTypeOrSubtype(st, subType));
        subTypeRequiresVerification = foundSubtype?.requires_verification === true;
      }

      if (typeRequiresVerification || subTypeRequiresVerification) {
        requiresExperience = true;
      }
    }

    if (editDraft.experience !== undefined && editDraft.experience !== null) {
      requiresExperience = true;
    } else if (initialJob?.experience !== undefined && initialJob?.experience !== null) {
      requiresExperience = true;
    }

    setIsExperienceRequired(requiresExperience);
  }, [type, subType, jobTypesController.jobTypesWithSubtypes, editDraft.experience, initialJob?.experience]);


  const [statusModalVisible, setStatusModalVisible] = useState(false);
  const [publishStep, setPublishStep] = useState(1);
  const [plansModalVisible, setPlansModalVisible] = useState(false);

  const [modalVisible, setModalVisible] = useState(false);
  const [imagePreviewVisible, setImagePreviewVisible] = useState(false);
  const [imagePreviewIndex, setImagePreviewIndex] = useState(0);

  const [imageContainerWidth, setImageContainerWidth] = useState(0);

  const portraitImageGap = useMemo(() => {
    return Math.max(6, Math.round(scaleByHeightMobile(8, height, { minScale: 0.5, maxScale: 1.35 })));
  }, [height]);

  const portraitBaseItemSize = useMemo(() => {
    return scaleByHeightMobile(85, height, { minScale: 0.5, maxScale: 1.35 });
  }, [height]);

  const portraitColumnsCount = useMemo(() => {
    const available =
      imageContainerWidth > 0
        ? imageContainerWidth
        : width - (sizes.containerPaddingHorizontal || 14) * 2;
    const cols = Math.floor(
      (available + portraitImageGap) / (portraitBaseItemSize + portraitImageGap)
    );
    return Math.max(1, cols);
  }, [
    imageContainerWidth,
    width,
    sizes.containerPaddingHorizontal,
    portraitImageGap,
    portraitBaseItemSize,
  ]);

  const portraitItemSize = useMemo(() => {
    const availableImageWidth =
      imageContainerWidth > 0
        ? imageContainerWidth
        : width - (sizes.containerPaddingHorizontal || 14) * 2;
    return Math.max(
      36,
      Math.floor(
        (availableImageWidth - (portraitColumnsCount - 1) * portraitImageGap) /
          portraitColumnsCount
      )
    );
  }, [
    imageContainerWidth,
    width,
    sizes.containerPaddingHorizontal,
    portraitImageGap,
    portraitColumnsCount,
  ]);

  const portraitRows = useMemo(() => {
    const items = [
      { type: 'add' },
      ...images.map((uri, index) => ({ type: 'image', uri, index })),
    ];
    const rows = [];
    const step = portraitColumnsCount > 0 ? portraitColumnsCount : 4;
    for (let i = 0; i < items.length; i += step) {
      rows.push(items.slice(i, i + step));
    }
    return rows;
  }, [images, portraitColumnsCount]);

  // Состояния для управления фокусом на полях ввода
  const [focusStates, setFocusStates] = useState([false, false, false]);

  const [fieldErrors, setFieldErrors] = useState({});

  // Список обязательных для заполнения полей.
  // Просто добавьте или удалите названия полей для изменения логики валидации.
  const requiredFields = [
    'type',
    'subType',
    // 'price',
    // 'startDateTime',
    // 'endDateTime',
    // 'location',
    // 'description',
  ];

  const { openWebView } = useWebView();

  // Changes held back until the creator confirms that saving them returns the
  // job to "Published".
  const [pendingPublishChanges, setPendingPublishChanges] = useState(null);

  const submitJobChanges = async (jobChanges) => {
    setAppLoading(true);
    try {
      await editJobById(currentJobId, jobChanges, session);
      // The PATCH response lacks resolved type/subType, responses and creator
      // data, so the job is re-fetched instead of merging it locally.
      await jobsController.reloadCreator();
      redirectToWaiting?.();
    } catch (err) {
      if (err.code === 'JOB_IN_MODERATION') {
        showWarning(t('newJob.jobInModeration'));
        closeModal?.();
        await jobsController.reloadCreator();
      } else {
        showError(t('errors.unexpected_error'));
      }
    } finally {
      setAppLoading(false);
    }
  };

  const confirmPublishChanges = () => {
    const jobChanges = pendingPublishChanges;
    setPendingPublishChanges(null);
    if (jobChanges) submitJobChanges(jobChanges);
  };

  // Функция для получения ID типа по ключу
  const getTypeIdByKey = (typeKey) => {
    if (!typeKey || !jobTypesController.jobTypesWithSubtypes) return null;
    const foundType = jobTypesController.jobTypesWithSubtypes.find(
      (t) => t.key === typeKey
    );
    return foundType?.id || null;
  };

  // Функция для получения ID подтипа по ключу
  const getSubTypeIdByKey = (subTypeKey) => {
    if (!subTypeKey || !jobTypesController.jobTypesWithSubtypes) return null;
    for (const jobType of jobTypesController.jobTypesWithSubtypes) {
      const foundSubType = jobType.subtypes?.find(
        (st) => st.key === subTypeKey
      );
      if (foundSubType) return foundSubType.id;
    }
    return null;
  };

  const handleCreate = (paymentOptions = {}) => {
    let effStartDateTime = startDateTime;
    let effEndDateTime = endDateTime;
    let effStartLocal = startLocal;
    let effEndLocal = endLocal;

    if (effStartDateTime && !effEndDateTime) {
      effEndDateTime = effStartDateTime;
      effEndLocal = effStartLocal;
    } else if (!effStartDateTime && effEndDateTime) {
      effStartDateTime = effEndDateTime;
      effStartLocal = effEndLocal;
    }

    const newErrors = {};
    requiredFields.forEach((field) => {
      // Проверяем, заполнено ли поле. Для location нужна особая проверка.
      if (field === 'location') {
        newErrors[field] = !location || !location?.address;
      } else {
        const fieldValues = { type, subType, price, startDateTime: effStartDateTime, endDateTime: effEndDateTime, description };
        newErrors[field] = !fieldValues[field];
      }
    });

    setFieldErrors(newErrors);

    const hasErrors = Object.values(newErrors).some((e) => e);

    if (hasErrors) return;

    if (editMode && currentJobId) {
      const jobChanges = {};

      // The form holds keys, while the job carries resolved {id, key} objects.
      if (type !== initialJob.type?.key) jobChanges.type = getTypeIdByKey(type);
      if (subType !== initialJob.subType?.key)
        jobChanges.subType = getSubTypeIdByKey(subType);
      // description/images are compared with what the form was filled from (the
      // draft, if it has the field), so an untouched rejected draft isn't
      // sent to moderation again.
      const formValues = { description, images };
      Object.entries(formValues).forEach(([field, value]) => {
        const shown = field in editDraft ? editDraft[field] : initialJob[field];
        if (!isSameModeratedValue(field, value, shown)) jobChanges[field] = value;
      });
      if (price !== initialJob.price) jobChanges.price = price;
      // if (location !== initialJob.location) jobChanges.location = location;
      // New comparison for location object
      if (JSON.stringify(location) !== JSON.stringify(initialJob.location))
        jobChanges.location = location;
      // сравнение дат (если обе существуют и разные)
      if (experience !== initialJob.experience)
        jobChanges.experience = experience;
      // Uses the form's own dates, not the eff* copies: a job may keep only one
      // date, and copying it into the other would count as a real change.
      const startChanged =
        !!startDateTime && !sameDate(startDateTime, initialJob.startDateTime);
      const endChanged =
        !!endDateTime && !sameDate(endDateTime, initialJob.endDateTime);
      // The local value travels only together with its date: the server reads it
      // first, so on its own it could move an otherwise unchanged date.
      if (startChanged) {
        jobChanges.startDateTime = new Date(startDateTime).toISOString();
        if (startLocal) jobChanges.startLocal = startLocal;
      }
      if (endChanged) {
        jobChanges.endDateTime = new Date(endDateTime).toISOString();
        if (endLocal) jobChanges.endLocal = endLocal;
      }
      // A changed date must come with the zone shown in the form (the server
      // can't read it otherwise); without one, only a zone the user picked.
      if (startChanged || endChanged || sourceTimezone !== initialTimezone) {
        jobChanges.source_timezone = sourceTimezone || getDeviceTimezone();
      }
      if (Object.keys(jobChanges).length === 0) {
        redirectToWaiting?.();
        return;
      }

      const willBePublished =
        initialJob.status === 'update_requires_editing' &&
        Object.keys(editDraft).length > 0 &&
        Object.entries(formValues).every(([field, value]) =>
          isSameModeratedValue(field, value, initialJob[field])
        );

      if (willBePublished) {
        setPendingPublishChanges(jobChanges);
      } else {
        submitJobChanges(jobChanges);
      }
    } else {
      const newJob = {
        type: getTypeIdByKey(type),
        subType: getSubTypeIdByKey(subType),
        description,
        price,
        images,
        location,
        experience,
        // Преобразуем даты в ISO формат
        startDateTime: effStartDateTime
          ? new Date(effStartDateTime).toISOString()
          : null,
        endDateTime: effEndDateTime ? new Date(effEndDateTime).toISOString() : null,
        startLocal: effStartLocal,
        endLocal: effEndLocal,
        source_timezone: sourceTimezone,
        // createdAt: new Date().toISOString(),
        jobType: jobType, // статус задания
        creator: user.current.id,
      };
      if (executorId) {
        newJob.personalExecutor = executorId;
      }

      setAppLoading(true);

      createNewJob(
        newJob,
        session,
        openWebView,
        () => {
          jobsController.reloadCreator();
          setAppLoading(false);
        },
        paymentOptions
      ).then(() => {
        setAppLoading(false);
        redirectToWaiting?.();
      }).catch((err) => {
        setAppLoading(false);
        const code = err?.response?.data?.code;
        if (code === 'INSUFFICIENT_COUPONS') {
          showError(t('errors.insufficient_coupons'));
        } else if (code === 'TIME_REQUIRED') {
          showError(t('errors.time_required'));
        } else {
          showError(t('errors.unexpected_error'));
        }
      });
    }
  };

  const handleStartDateTimeChange = (nextValue, meta) => {
    setStartDateTime(nextValue);
    if (meta?.localDateTime) setStartLocal(meta.localDateTime);
    if (meta?.timezone) setSourceTimezone(meta.timezone);
  };

  const handleEndDateTimeChange = (nextValue, meta) => {
    setEndDateTime(nextValue);
    if (meta?.localDateTime) setEndLocal(meta.localDateTime);
    if (meta?.timezone) setSourceTimezone(meta.timezone);
  };

  // Both fields keep the clock time they show; the moments follow the new zone.
  const handleTimezoneChange = (timezone) => {
    if (timezone === sourceTimezone) return;
    const start = moveToTimezone(startDateTime, startLocal, sourceTimezone, timezone);
    const end = moveToTimezone(endDateTime, endLocal, sourceTimezone, timezone);
    if (start) {
      setStartDateTime(start.value);
      setStartLocal(start.localDateTime);
    }
    if (end) {
      setEndDateTime(end.value);
      setEndLocal(end.localDateTime);
    }
    setSourceTimezone(timezone);
  };

  const handleImageAdd = async (uris) => {
    setAppLoading(true);
    try {
      const uploadedUrls = await Promise.all(
        uris.map(async (uri) => {
          // если хочешь лимит размера для локальных файлов:
          // if (uri.startsWith('file://')) await checkFileSize(uri, 5);

          const res = await uploadImageAsset(uri, { purpose: 'attachment', fileName: 'job' });
          return res?.url || null;
        })
      );

      setImages((prev) => [...prev, ...uploadedUrls.filter(Boolean)]);
    } catch (e) {
      logInfo('Ошибка загрузки изображений:', e);
      showError(e?.message || t('errors.unexpected_error'));
    } finally {
      setAppLoading(false);
    }
  };

  // Функция удаления картинки по индексу
  const [pendingRemoveIndex, setPendingRemoveIndex] = useState(null);
  const removeImage = (indexToRemove) => {
    setImages((prevImages) =>
      prevImages.filter((_, index) => index !== indexToRemove)
    );
  };
  const confirmRemoveImage = () => {
    if (pendingRemoveIndex !== null) removeImage(pendingRemoveIndex);
    setPendingRemoveIndex(null);
  };

  const filterOptions = (text, options, setter, targetSetter) => {
    targetSetter(text);
    if (text.length === 0) {
      setter([]);
    } else {
      const filtered = Object.fromEntries(
        Object.keys(options)
          .filter((key) =>
            options[key].toLowerCase().includes(text.toLowerCase())
          )
          .map((key) => [key, options[key]])
      );
      setter(filtered);
    }
  };

  // Элементы мобильной версии формы
  const formContent = [
    <AutocompletePicker
      label={t('newJob.type', { defaultValue: 'Type' })}
      selectedValue={type}
      value={type}
      setValue={(text) => {
        setType(text);
        if (fieldErrors.type && text) {
          setFieldErrors((prev) => ({ ...prev, type: false }));
        }
        // Сбрасываем ошибку подтипа при смене типа
        if (fieldErrors.subType) {
          setFieldErrors((prev) => ({ ...prev, subType: false }));
        }
      }}
      filtered={filteredTypes}
      setFiltered={setFilteredTypes}
      options={jobTypesOptions}
      placeholder={t('newJob.selectOrType', {
        defaultValue: 'Select or type...',
      })}
      onFocusChange={(focused) => {
        const newFocus = [...focusStates];
        newFocus[0] = focused;
        setFocusStates(newFocus);
      }}
      stateFocusIndex={0}
      setFocusStates={setFocusStates}
      filterOptions={filterOptions}
      focusStates={focusStates}
      error={fieldErrors.type}
      backgroundColor={themeController.current?.formInputBackground}
      isRTL={isRTL}
      isWebLandscape={isWebLandscape}
      sizeOverrides={sizes}
    />,
    <AutocompletePicker
      label={t('newJob.subType', { defaultValue: 'Sub type' })}
      selectedValue={subType}
      value={subType}
      setValue={(text) => {
        setSubType(text);
        if (fieldErrors.subType && text) {
          setFieldErrors((prev) => ({ ...prev, subType: false }));
        }
      }}
      filtered={filteredSubTypes}
      setFiltered={setFilteredSubTypes}
      options={jobSubTypesOptions}
      placeholder={t('newJob.selectOrType', {
        defaultValue: 'Select or type...',
      })}
      onFocusChange={(focused) => {
        const newFocus = [...focusStates];
        newFocus[1] = focused;
        setFocusStates(newFocus);
      }}
      stateFocusIndex={1}
      setFocusStates={setFocusStates}
      filterOptions={filterOptions}
      focusStates={focusStates}
      error={fieldErrors.subType}
      backgroundColor={themeController.current?.formInputBackground}
      isRTL={isRTL}
      isWebLandscape={isWebLandscape}
      sizeOverrides={sizes}
    />,
    isExperienceRequired ? (
      <CustomExperiencePicker
        key='experience'
        label={t('register.experience_label')}
        selectedValue={experience}
        onValueChange={setExperience}
        isRTL={isRTL}
        containerStyle={{
          marginBottom: sizes.typeTagsSelectorMarginBottom,
        }}
      />
    ) : null,
    <AddressPicker
      key='location'
      label={t('newJob.location', { defaultValue: 'Location' })}
      initialAddress={location?.address || ''}
      onLocationSelect={setLocation}
      placeholder={t('newJob.typePlaceholder', { defaultValue: 'Type...' })}
      isRTL={isRTL}
      error={fieldErrors.location}
      language={languageController.current}
    />,
    <TouchableOpacity
      activeOpacity={1}
      onPress={() => descriptionRef.current?.focus()}
      style={[
        styles.inputBlock,
        {
          backgroundColor: themeController.current?.formInputBackground,
          padding: 0,
          paddingHorizontal: sizes.inputContainerPaddingHorizontal,
          paddingVertical: sizes.inputContainerPaddingVertical,
          borderRadius: sizes.borderRadius,
        },
        isWebLandscape && {
          marginBottom: sizes.margin,
        },
        fieldErrors.description && styles.errorBorder,
        isAndroid && {
          justifyContent: 'center',
        },
      ]}
      key='description'
    >
      <Text
        style={[
          styles.label,
          {
            marginBottom: sizes.labelMarginBottom,
            color: fieldErrors.description
              ? 'red'
              : themeController.current?.unactiveTextColor,
            fontSize: sizes.font,
          },
          isRTL && { textAlign: 'right' },
          isWebLandscape && { fontSize: sizes.font },
          Platform.OS === 'android' && !isWebLandscape && { marginBottom: sizes.descriptionLabelMarginBottom },
        ]}
      >
        {t('newJob.description', { defaultValue: 'Description' })}
      </Text>
      <CustomTextInput
        ref={descriptionRef}
        value={description}
        onChangeText={setDescription}
        placeholder={t('newJob.typePlaceholder', { defaultValue: 'Type...' })}
        placeholderTextColor={
          themeController.current?.formInputPlaceholderColor
        }
        style={[
          styles.input,
          {
            height: sizes.descriptionHeight,
            color: themeController.current?.textColor,
            fontSize: sizes.inputFont,
            borderRadius: sizes.borderRadius,
            fontFamily: 'Rubik-Regular',
          },
          isRTL && { textAlign: 'right' },
          isWebLandscape && {
            height: height * 0.12,
          },
          isAndroid && {
            padding: 0,
            margin: 0,
          },
        ]}
        multiline
      />
    </TouchableOpacity>,
    !isClient && (
      <TouchableOpacity
        activeOpacity={1}
        onPress={() => priceRef.current?.focus()}
        style={[
          styles.inputBlock,
          {
            padding: 0,
            paddingHorizontal: sizes.inputContainerPaddingHorizontal,
            justifyContent: 'center',
            borderRadius: sizes.borderRadius,
            height: sizes.inputHeight,
            backgroundColor: themeController.current?.formInputBackground,
          },
          fieldErrors.price && styles.errorBorder,
          isAndroid && {
            justifyContent: 'center',
          },
        ]}
        key='price'
      >
        <Text
          style={[
            styles.label,
            {
              marginBottom: sizes.labelMarginBottom,
              color: fieldErrors.price
                ? 'red'
                : themeController.current?.unactiveTextColor,
              fontSize: sizes.font,
            },
            isRTL && { textAlign: 'right' },
            isWebLandscape && { fontSize: sizes.font },
          ]}
        >
          {t('newJob.price', { defaultValue: 'Price' })}
        </Text>
        <CustomTextInput
          ref={priceRef}
          value={price}
          onChangeText={(text) => setPrice(text.replace(/[^0-9]/g, ''))}
          placeholder={t('newJob.typePlaceholder', { defaultValue: 'Type...' })}
          placeholderTextColor={
            themeController.current?.formInputPlaceholderColor
          }
          style={[
            styles.input,
            {
              color: themeController.current?.textColor,
              fontSize: sizes.inputFont,
              fontFamily: 'Rubik-Regular',
            },
            isRTL && { textAlign: 'right' },
            isAndroid && {
              padding: 0,
              margin: 0,
            },
          ]}
          keyboardType='numeric'
        />
      </TouchableOpacity>
    ),
    <View
      style={styles.imageInputBlock}
      key='images'
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width;
        if (w > 0 && Math.abs(w - imageContainerWidth) > 1) {
          setImageContainerWidth(w);
        }
      }}
    >
      <Text
        style={[
          styles.label,
          isRTL && { textAlign: 'right' },
          {
            fontSize: sizes.photosLabelSize,
            marginBottom: sizes.photosLabelMarginBottom,
            color: themeController.current?.textColor,
          },
        ]}
      >
        {t('newJob.uploadingPhotos', { defaultValue: 'Uploading photos' })}
      </Text>

      {!isLandscape ? (
        <View style={{ gap: portraitImageGap }}>
          {portraitRows.map((rowItems, rowIndex) => (
            <View
              key={`img-row-${rowIndex}`}
              style={{
                flexDirection: isRTL ? 'row-reverse' : 'row',
                gap: portraitImageGap,
              }}
            >
              {rowItems.map((item) => {
                if (item.type === 'add') {
                  return (
                    <TouchableOpacity
                      key='add-btn'
                      onPress={() => setModalVisible(true)}
                      accessible={true}
                      accessibilityRole="button"
                      accessibilityLabel={t('newJob.uploadingPhotos', { defaultValue: 'Add photo' })}
                      style={[
                        styles.addImageButton,
                        {
                          backgroundColor:
                            themeController.current?.profileDefaultBackground,
                          width: portraitItemSize,
                          height: portraitItemSize,
                          borderRadius: sizes.borderRadius,
                        },
                      ]}
                    >
                      <Image
                        source={icons.plus}
                        accessible={false}
                        aria-hidden={true}
                        style={{
                          width: Math.round(portraitItemSize * 0.32),
                          height: Math.round(portraitItemSize * 0.32),
                          tintColor: themeController.current?.primaryColor,
                        }}
                        resizeMode='contain'
                      />
                    </TouchableOpacity>
                  );
                }

                return (
                  <TouchableOpacity
                    key={`img-${item.index}`}
                    activeOpacity={0.85}
                    style={[
                      styles.imageWrapper,
                      {
                        width: portraitItemSize,
                        height: portraitItemSize,
                      },
                    ]}
                    onPress={() => {
                      setImagePreviewIndex(item.index);
                      setImagePreviewVisible(true);
                    }}
                    accessible={true}
                    accessibilityRole="button"
                    accessibilityLabel={t('showJob.photoIndex', { defaultValue: 'Photo {{index}}', index: item.index + 1 })}
                  >
                    <Image
                      source={{ uri: item.uri }}
                      style={[
                        styles.imageThumbnail,
                        {
                          width: portraitItemSize,
                          height: portraitItemSize,
                          borderRadius: sizes.borderRadius,
                        },
                      ]}
                      resizeMode='cover'
                      accessible={false}
                      aria-hidden={true}
                    />
                    <TouchableOpacity
                      style={[
                        styles.removeIcon,
                        {
                          borderRadius: Math.round(portraitItemSize * 0.22),
                          top: sizes.removeIconPosition,
                          right: sizes.removeIconPosition,
                          width: Math.round(portraitItemSize * 0.22),
                          height: Math.round(portraitItemSize * 0.22),
                        },
                      ]}
                      onPress={() => setPendingRemoveIndex(item.index)}
                      hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                      accessible={true}
                      accessibilityRole="button"
                      accessibilityLabel={t('common.remove', { defaultValue: 'מחק' })}
                    >
                      <Image
                        source={icons.cross}
                        style={{
                          width: Math.round(portraitItemSize * 0.14),
                          height: Math.round(portraitItemSize * 0.14),
                          tintColor: themeController.current?.textColor,
                        }}
                        resizeMode='contain'
                        accessible={false}
                        aria-hidden={true}
                      />
                    </TouchableOpacity>
                  </TouchableOpacity>
                );
              })}
            </View>
          ))}
        </View>
      ) : (
        <View
          style={[styles.imageRow, isRTL && { flexDirection: 'row-reverse' }]}
        >
          {/* Кнопка добавления */}
          <TouchableOpacity
            onPress={() => setModalVisible(true)}
            accessible={true}
            accessibilityRole="button"
            accessibilityLabel={t('newJob.uploadingPhotos', { defaultValue: 'Add photo' })}
            style={[
              styles.addImageButton,
              {
                backgroundColor:
                  themeController.current?.profileDefaultBackground,
                width: sizes.thumb,
                height: sizes.thumb,
                borderRadius: sizes.borderRadius,
                marginRight: isRTL ? 0 : sizes.margin / 2,
                marginLeft: isRTL ? sizes.margin / 2 : 0,
              },
            ]}
          >
            <Image
              source={icons.plus}
              style={{
                width: sizes.imageSize,
                height: sizes.imageSize,
                tintColor: themeController.current?.primaryColor,
              }}
              resizeMode='contain'
              accessible={false}
              aria-hidden={true}
            />
          </TouchableOpacity>

          {/* Скролл с картинками */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.imageScrollContainer}
          >
            {(isRTL ? images.map((uri, i) => ({ uri, i })).reverse() : images.map((uri, i) => ({ uri, i }))).map(({ uri, i: index }) => (
              <TouchableOpacity
                key={index}
                activeOpacity={0.85}
                style={[
                  styles.imageWrapper,
                  {
                    marginRight: isRTL ? 0 : sizes.margin / 2,
                    marginLeft: isRTL ? sizes.margin / 2 : 0,
                  },
                ]}
                onPress={() => {
                  setImagePreviewIndex(index);
                  setImagePreviewVisible(true);
                }}
                accessible={true}
                accessibilityRole="button"
                accessibilityLabel={t('showJob.photoIndex', { defaultValue: 'Photo {{index}}', index: index + 1 })}
              >
                <Image
                  source={{ uri }}
                  style={[
                    styles.imageThumbnail,
                    {
                      width: sizes.thumb,
                      height: sizes.thumb,
                      borderRadius: sizes.borderRadius,
                    },
                  ]}
                  accessible={false}
                  aria-hidden={true}
                />
                <TouchableOpacity
                  style={[
                    styles.removeIcon,
                    {
                      borderRadius: sizes.removeIconSize,
                      top: sizes.removeIconPosition,
                      right: sizes.removeIconPosition,
                      width: sizes.removeIconSize,
                      height: sizes.removeIconSize,
                    },
                  ]}
                  onPress={() => setPendingRemoveIndex(index)}
                  accessible={true}
                  accessibilityRole="button"
                  accessibilityLabel={t('common.remove', { defaultValue: 'מחק' })}
                >
                  <Image
                    source={icons.cross}
                    style={{
                      width: sizes.crossIconSize,
                      height: sizes.crossIconSize,
                      tintColor: themeController.current?.textColor,
                    }}
                    resizeMode='contain'
                    accessible={false}
                    aria-hidden={true}
                  />
                </TouchableOpacity>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}

      <ImagePickerModal
        visible={modalVisible}
        onClose={() => setModalVisible(false)}
        onAdd={handleImageAdd}
        limitType='jobImages'
        multiple
      />
      <ConfirmModal
        visible={pendingRemoveIndex !== null}
        title={t('common.confirm_remove_image')}
        onCancel={() => setPendingRemoveIndex(null)}
        onConfirm={confirmRemoveImage}
        confirmText={t('common.remove')}
        destructive
      />
    </View>,
    !isClient && (
      <View
        style={[
          styles.row,
          {
            gap: sizes.dateTimeGapMobile,
            paddingBottom: sizes.mobileBottomPaddingExtraSpace, // чтобы не закрывались кнопками
          },
          isRTL && { flexDirection: 'row-reverse' },
        ]}
        key='dateTimeRange'
      >
        {Platform.OS !== 'android' ? (
          <DateTimeInput
            key='startDateTime'
            label={t('newJob.startDateTime', {
              defaultValue: 'Start date and time',
            })}
            modalTitle={t('dateTimePicker.start_time', {
              defaultValue: 'Start Time',
            })}
            value={startDateTime}
            localValue={startLocal}
            onChange={handleStartDateTimeChange}
            error={fieldErrors.startDateTime}
            maxValue={endDateTime}
            maxErrorMessage={t('dateTimePicker.start_after_end')}
            timezone={sourceTimezone}
            onTimezoneChange={handleTimezoneChange}
          />
        ) : (
          <DateTimeInputDouble
            label={t('newJob.startDateTime', {
              defaultValue: 'Start date and time',
            })}
            modalTitle={t('dateTimePicker.start_time', {
              defaultValue: 'Start Time',
            })}
            value={startDateTime}
            localValue={startLocal}
            onChange={handleStartDateTimeChange}
            error={fieldErrors.startDateTime}
            maxValue={endDateTime}
            maxErrorMessage={t('dateTimePicker.start_after_end')}
            timezone={sourceTimezone}
            onTimezoneChange={handleTimezoneChange}
          />
        )}
        {Platform.OS !== 'android' ? (
          <DateTimeInput
            key='endDateTime'
            label={t('newJob.endDateTime', {
              defaultValue: 'End date and time',
            })}
            modalTitle={t('dateTimePicker.end_time', {
              defaultValue: 'End Time',
            })}
            value={endDateTime}
            localValue={endLocal}
            onChange={handleEndDateTimeChange}
            error={fieldErrors.endDateTime}
            minValue={startDateTime}
            minErrorMessage={t('dateTimePicker.end_before_start')}
            timezone={sourceTimezone}
            onTimezoneChange={handleTimezoneChange}
          />
        ) : (
          <DateTimeInputDouble
            label={t('newJob.endDateTime', {
              defaultValue: 'End date and time',
            })}
            modalTitle={t('dateTimePicker.end_time', {
              defaultValue: 'End Time',
            })}
            value={endDateTime}
            localValue={endLocal}
            onChange={handleEndDateTimeChange}
            error={fieldErrors.endDateTime}
            minValue={startDateTime}
            minErrorMessage={t('dateTimePicker.end_before_start')}
            timezone={sourceTimezone}
            onTimezoneChange={handleTimezoneChange}
          />
        )}
      </View>
    ),
  ].filter(Boolean); // Фильтруем null значения

  const bg = themeController.current?.formInputBackground;

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={{ flex: 1 }}
    >
      <View
        style={{
          flex: 1,
          backgroundColor: themeController.current?.backgroundColor,
          paddingHorizontal: sizes.containerPaddingHorizontal,
        }}
      >
        <View
          style={[
            styles.header,
            {
              backgroundColor: themeController.current?.backgroundColor,
              borderBottomColor:
                themeController.current?.profileDefaultBackground,
              height: sizes.headerHeight,
              paddingHorizontal: sizes.headerPaddingHorizontal,
              marginVertical: sizes.headerMargin,
            },
            isRTL && { flexDirection: 'row-reverse' },
          ]}
        >
          <TouchableOpacity
            onPress={() => closeModal()}
            accessibilityRole="button"
            accessibilityLabel={t('common.close') || 'סגור'}
            hitSlop={ACCESSIBILITY_HIT_SLOP}
          >
            <Image
              source={icons.cross}
              style={{
                width: sizes.crossIconSize,
                height: sizes.crossIconSize,
                tintColor: themeController.current?.formInputLabelColor,
              }}
              resizeMode='contain'
            />
          </TouchableOpacity>
          <AppHeading
            level={1}
            style={[
              styles.logo,
              {
                color: themeController.current?.primaryColor,
                fontSize: sizes.logoSize,
              },
            ]}
          >
            FLALX
          </AppHeading>
        </View>

        {Platform.OS === 'web' ? (
          <>
            {isWebLandscape ? (
              // <GridWebLandscape />

              <ScrollView
                contentContainerStyle={[
                  styles.container,
                  // { padding: sizes.margin },
                ]}
                keyboardShouldPersistTaps='handled'
              >
                <View
                  direction={isRTL ? 'rtl' : 'ltr'}
                  style={[
                    styles.gridContainer,
                    {
                      justifyContent: isRTL ? 'end' : 'start',
                      position: 'relative',
                      gridRowGap: scaleByHeight(15, height),
                      gridColumnGap: scaleByHeight(21, height),
                      gridTemplateColumns: `repeat(2, ${scaleByHeight(
                        330,
                        height
                      )}px)`,
                      gridTemplateRows: isExperienceRequired
                        ? `
                          ${scaleByHeight(64, height)}px 
                          ${scaleByHeight(64, height)}px 
                          ${scaleByHeight(64, height)}px 
                          ${scaleByHeight(64, height)}px 
                          ${scaleByHeight(75, height)}px 
                          ${scaleByHeight(75, height)}px 
                          ${scaleByHeight(64, height)}px 
                          ${scaleByHeight(64, height)}px 
                        `
                        : `
                          ${scaleByHeight(64, height)}px 
                          ${scaleByHeight(64, height)}px 
                          ${scaleByHeight(64, height)}px 
                          ${scaleByHeight(75, height)}px 
                          ${scaleByHeight(75, height)}px 
                          ${scaleByHeight(64, height)}px 
                          ${scaleByHeight(64, height)}px 
                        `,
                    },
                  ]}
                >
                  {/* Row 1: Type (1/2) + Description (1/2, высота побольше) */}
                  <View
                    style={[
                      styles.gridHalf,
                      {
                        // marginBottom: sizes.margin,
                        zIndex: 10,
                        gridArea: isRTL ? '1 / 2 / 2 / 3' : '1 / 1 / 2 / 2',
                      },
                    ]}
                  >
                    <AutocompletePicker
                      label={t('newJob.type', { defaultValue: 'Type' })}
                      value={type}
                      setValue={(text) => {
                        setType(text);
                        if (fieldErrors.type && text) {
                          setFieldErrors((prev) => ({ ...prev, type: false }));
                        }
                        // Сбрасываем ошибку подтипа при смене типа
                        if (fieldErrors.subType) {
                          setFieldErrors((prev) => ({
                            ...prev,
                            subType: false,
                          }));
                        }
                      }}
                      filtered={filteredTypes}
                      setFiltered={setFilteredTypes}
                      options={jobTypesOptions}
                      placeholder={t('newJob.selectOrType', {
                        defaultValue: 'Select or type...',
                      })}
                      onFocusChange={(focused) => {
                        const newFocus = [...focusStates];
                        newFocus[0] = focused;
                        setFocusStates(newFocus);
                      }}
                      stateFocusIndex={0}
                      setFocusStates={setFocusStates}
                      filterOptions={filterOptions}
                      focusStates={focusStates}
                      error={fieldErrors.type}
                      backgroundColor={bg}
                      isRTL={isRTL}
                      isWebLandscape={isWebLandscape}
                      sizeOverrides={sizes}
                    />
                  </View>

                  <View
                    style={[
                      styles.gridHalf,
                      {
                        // marginBottom: sizes.margin,
                        zIndex: 9,
                        gridArea: isExperienceRequired
                          ? isRTL
                            ? '1 / 1 / 4 / 2'
                            : '1 / 2 / 4 / 3'
                          : isRTL
                            ? '1 / 1 / 3 / 2'
                            : '1 / 2 / 3 / 3',
                      },
                    ]}
                  >
                    <TouchableOpacity
                      activeOpacity={1}
                      onPress={() => descriptionRef.current?.focus()}
                      style={[
                        styles.inputBlock,
                        { backgroundColor: bg },
                        {
                          padding: 0,
                          paddingHorizontal:
                            sizes.inputContainerPaddingHorizontal,
                          paddingVertical: sizes.inputContainerPaddingVertical,
                          borderRadius: sizes.borderRadius,
                          marginBottom: 0,
                          height: '100%',
                        },
                        fieldErrors.description && styles.errorBorder,
                        isAndroid && {
                          justifyContent: 'center',
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.label,
                          {
                            marginBottom: sizes.labelMarginBottom,
                            color: fieldErrors.description
                              ? 'red'
                              : themeController.current?.unactiveTextColor,
                            fontSize: sizes.font,
                          },
                          isRTL && { textAlign: 'right' },
                        ]}
                      >
                        {t('newJob.description', {
                          defaultValue: 'Description',
                        })}
                      </Text>
                      <CustomTextInput
                        ref={descriptionRef}
                        value={description}
                        onChangeText={setDescription}
                        placeholder={t('newJob.typePlaceholder', {
                          defaultValue: 'Type...',
                        })}
                        placeholderTextColor={
                          themeController.current?.formInputLabelColor
                        }
                        style={[
                          {
                            padding: 0,
                            color: themeController.current?.textColor,
                            fontSize: sizes.inputFont,
                            borderRadius: sizes.borderRadius,
                            backgroundColor: 'transparent',
                            textAlign: isRTL ? 'right' : 'left',
                          },
                          isAndroid && {
                            padding: 0,
                            margin: 0,
                          },
                        ]}
                        multiline
                      />
                    </TouchableOpacity>
                  </View>

                  {/* Row 2: Sub type (1/2) + Price (1/2) */}
                  <View
                    style={[
                      styles.gridHalf,
                      {
                        // marginBottom: sizes.margin,
                        zIndex: 8,
                        gridArea: isRTL ? '2 / 2 / 3 / 3' : '2 / 1 / 3 / 2',
                      },
                    ]}
                  >
                    <AutocompletePicker
                      label={t('newJob.subType', { defaultValue: 'Sub type' })}
                      value={subType}
                      setValue={(text) => {
                        setSubType(text);
                        if (fieldErrors.subType && text) {
                          setFieldErrors((prev) => ({
                            ...prev,
                            subType: false,
                          }));
                        }
                      }}
                      filtered={filteredSubTypes}
                      setFiltered={setFilteredSubTypes}
                      options={jobSubTypesOptions}
                      placeholder={t('newJob.selectOrType', {
                        defaultValue: 'Select or type...',
                      })}
                      onFocusChange={(focused) => {
                        const newFocus = [...focusStates];
                        newFocus[1] = focused;
                        setFocusStates(newFocus);
                      }}
                      stateFocusIndex={1}
                      setFocusStates={setFocusStates}
                      filterOptions={filterOptions}
                      focusStates={focusStates}
                      error={fieldErrors.subType}
                      backgroundColor={bg}
                      isRTL={isRTL}
                      isWebLandscape={isWebLandscape}
                      sizeOverrides={sizes}
                    />
                  </View>

                  {/* Row 3: Experience (1/2, when required) */}
                  {isExperienceRequired && (
                    <View
                      style={[
                        styles.gridHalf,
                        {
                          zIndex: 7,
                          gridArea: isRTL ? '3 / 2 / 4 / 3' : '3 / 1 / 4 / 2',
                        },
                      ]}
                    >
                      <CustomExperiencePicker
                        label={t('register.experience_label')}
                        selectedValue={experience}
                        onValueChange={setExperience}
                        isRTL={isRTL}
                        containerStyle={{
                          marginBottom: sizes.typeTagsSelectorMarginBottom,
                        }}
                      />
                    </View>
                  )}

                  {/* Row 3 (or Row 4 if experience required): Location (1/2) */}
                  <View
                    style={[
                      styles.gridHalf,
                      {
                        zIndex: 6,
                        gridArea: isExperienceRequired
                          ? isRTL
                            ? '4 / 2 / 5 / 3'
                            : '4 / 1 / 5 / 2'
                          : isRTL
                            ? '3 / 2 / 4 / 3'
                            : '3 / 1 / 4 / 2',
                      },
                    ]}
                  >
                    <AddressPicker
                      label={t('newJob.location', {
                        defaultValue: 'Location',
                      })}
                      initialAddress={location?.address || ''}
                      onLocationSelect={setLocation}
                      placeholder={t('newJob.typePlaceholder', {
                        defaultValue: 'Type...',
                      })}
                      isRTL={isRTL}
                      error={fieldErrors.location}
                      language={languageController.current}
                    />
                  </View>

                  {!isClient && (
                    <View
                      key='price'
                      style={[
                        styles.gridHalf,
                        {
                          zIndex: 5,
                          gridArea: isExperienceRequired
                            ? isRTL
                              ? '4 / 1 / 5 / 2'
                              : '4 / 2 / 5 / 3'
                            : isRTL
                              ? '3 / 1 / 4 / 2'
                              : '3 / 2 / 4 / 3',
                        },
                      ]}
                    >
                      <TouchableOpacity
                        activeOpacity={1}
                        onPress={() => priceRef.current?.focus()}
                        style={[
                          styles.inputBlock,
                          { backgroundColor: bg },
                          {
                            padding: 0,
                            paddingHorizontal:
                              sizes.inputContainerPaddingHorizontal,
                            justifyContent: 'center',
                            borderRadius: sizes.borderRadius,
                            marginBottom: 0,
                            height: sizes.inputHeight,
                          },
                          fieldErrors.price && styles.errorBorder,
                          isAndroid && {
                            justifyContent: 'center',
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.label,
                            isRTL && { textAlign: 'right' },
                            {
                              marginBottom: sizes.labelMarginBottom,
                              fontSize: sizes.font,
                              color: fieldErrors.price
                                ? 'red'
                                : themeController.current?.unactiveTextColor,
                            },
                          ]}
                        >
                          {t('newJob.price', { defaultValue: 'Price' })}
                        </Text>
                        <CustomTextInput
                          ref={priceRef}
                          key='priceInput'
                          value={price}
                          onChangeText={(text) =>
                            setPrice(text.replace(/[^0-9]/g, ''))
                          }
                          placeholder={t('newJob.typePlaceholder', {
                            defaultValue: 'Type...',
                          })}
                          placeholderTextColor={
                            themeController.current?.formInputPlaceholderColor
                          }
                          style={[
                            {
                              padding: 0,
                              color: fieldErrors.price
                                ? 'red'
                                : themeController.current?.textColor,
                              fontSize: sizes.inputFont,
                              borderRadius: sizes.borderRadius,
                              backgroundColor: 'transparent',
                              textAlign: isRTL ? 'right' : 'left',
                            },
                            isAndroid && {
                              padding: 0,
                              margin: 0,
                            },
                          ]}
                          keyboardType='numeric'
                        />
                      </TouchableOpacity>
                    </View>
                  )}

                  {/* Row 4: Uploading photos (full) */}
                  <View
                    style={[
                      styles.gridFull,
                      {
                        // marginBottom: sizes.margin,
                        zIndex: 4,
                        gridArea: isExperienceRequired
                          ? '5 / 1 / 7 / 3'
                          : '4 / 1 / 6 / 3',
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.label,
                        isRTL && { textAlign: 'right' },
                        {
                          fontSize: sizes.photosLabelSize,
                          marginBottom: sizes.photosLabelMarginBottom,
                          color: themeController.current?.textColor,
                        },
                      ]}
                    >
                      {t('newJob.uploadingPhotos', {
                        defaultValue: 'Uploading photos',
                      })}
                    </Text>

                    <View
                      style={[
                        styles.imageRow,
                        isRTL && { flexDirection: 'row-reverse' },
                      ]}
                    >
                      <TouchableOpacity
                        onPress={() => setModalVisible(true)}
                        accessible={true}
                        accessibilityRole="button"
                        accessibilityLabel={t('newJob.uploadingPhotos', { defaultValue: 'Add photo' })}
                        style={[
                          styles.addImageButton,
                          {
                            backgroundColor:
                              themeController.current?.profileDefaultBackground,
                            width: sizes.thumb,
                            height: sizes.thumb,
                            borderRadius: sizes.borderRadius,
                            marginRight: isRTL ? 0 : sizes.margin / 2,
                            marginLeft: isRTL ? sizes.margin / 2 : 0,
                          },
                        ]}
                      >
                        <Image
                          source={icons.plus}
                          accessible={false}
                          aria-hidden={true}
                          style={{
                            width: sizes.imageSize,
                            height: sizes.imageSize,
                            tintColor: themeController.current?.primaryColor,
                          }}
                          resizeMode='contain'
                        />
                      </TouchableOpacity>

                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={styles.imageScrollContainer}
                      >
                        {(isRTL ? images.map((uri, i) => ({ uri, i })).reverse() : images.map((uri, i) => ({ uri, i }))).map(({ uri, i: index }) => (
                          <TouchableOpacity
                            key={index}
                            activeOpacity={0.85}
                            style={[
                              styles.imageWrapper,
                              {
                                backgroundColor:
                                  themeController.current?.formInputBackground,
                                marginRight: isRTL ? 0 : sizes.margin / 2,
                                marginLeft: isRTL ? sizes.margin / 2 : 0,
                              },
                            ]}
                            onPress={() => {
                              setImagePreviewIndex(index);
                              setImagePreviewVisible(true);
                            }}
                            accessible={true}
                            accessibilityRole="button"
                            accessibilityLabel={t('showJob.photoIndex', { defaultValue: 'Photo {{index}}', index: index + 1 })}
                          >
                            <Image
                              source={{ uri }}
                              style={{
                                width: sizes.thumb,
                                height: sizes.thumb,
                                borderRadius: sizes.borderRadius,
                              }}
                              accessible={false}
                              aria-hidden={true}
                            />
                            <TouchableOpacity
                              style={[
                                styles.removeIcon,
                                {
                                  borderRadius: sizes.removeIconSize,
                                  top: sizes.removeIconPosition,
                                  right: sizes.removeIconPosition,
                                  width: sizes.removeIconSize,
                                  height: sizes.removeIconSize,
                                },
                              ]}
                              onPress={() => setPendingRemoveIndex(index)}
                              accessible={true}
                              accessibilityRole="button"
                              accessibilityLabel={t('common.remove', { defaultValue: 'מחק' })}
                            >
                              <Image
                                source={icons.cross}
                                style={{
                                  width: sizes.crossIconSize,
                                  height: sizes.crossIconSize,
                                  tintColor: themeController.current?.textColor,
                                }}
                                resizeMode='contain'
                                accessible={false}
                                aria-hidden={true}
                              />
                            </TouchableOpacity>
                          </TouchableOpacity>
                        ))}
                      </ScrollView>
                    </View>
                  </View>

                  <ImagePickerModal
                    visible={modalVisible}
                    onClose={() => setModalVisible(false)}
                    onAdd={handleImageAdd}
                    limitType='jobImages'
                    multiple
                  />
                  <ConfirmModal
                    visible={pendingRemoveIndex !== null}
                    title={t('common.confirm_remove_image')}
                    onCancel={() => setPendingRemoveIndex(null)}
                    onConfirm={confirmRemoveImage}
                    confirmText={t('common.remove')}
                    destructive
                  />

                  {/* Дата и время начала */}
                  {!isClient && (
                    <>
                      <View
                        style={[
                          styles.gridHalf,
                          {
                            /* zIndex: 3, */
                            gridArea: isExperienceRequired
                              ? isRTL
                                ? '7 / 2 / 8 / 3'
                                : '7 / 1 / 8 / 2'
                              : isRTL
                                ? '6 / 2 / 7 / 3'
                                : '6 / 1 / 7 / 2',
                          },
                          { flexDirection: isRTL ? 'row-reverse' : 'row' },
                        ]}
                      >
                        {Platform.OS !== 'android' ? (
                          <DateTimeInput
                            key='startDateTime'
                            label={t('newJob.startDateTime', {
                              defaultValue: 'Start date and time',
                            })}
                            modalTitle={t('dateTimePicker.start_time', {
                              defaultValue: 'Start Time',
                            })}
                            value={startDateTime}
                            localValue={startLocal}
                            onChange={handleStartDateTimeChange}
                            error={fieldErrors.startDateTime}
                            maxValue={endDateTime}
                            maxErrorMessage={t('dateTimePicker.start_after_end')}
                            timezone={sourceTimezone}
                            onTimezoneChange={handleTimezoneChange}
                          />
                        ) : (
                          <DateTimeInputDouble
                            label={t('newJob.startDateTime', {
                              defaultValue: 'Start date and time',
                            })}
                            modalTitle={t('dateTimePicker.start_time', {
                              defaultValue: 'Start Time',
                            })}
                            value={startDateTime}
                            localValue={startLocal}
                            onChange={handleStartDateTimeChange}
                            error={fieldErrors.startDateTime}
                            maxValue={endDateTime}
                            maxErrorMessage={t('dateTimePicker.start_after_end')}
                            timezone={sourceTimezone}
                            onTimezoneChange={handleTimezoneChange}
                          />
                        )}
                      </View>

                      <View
                        style={[
                          styles.gridHalf,
                          {
                            /* zIndex: 2, */
                            gridArea: isExperienceRequired
                              ? isRTL
                                ? '7 / 1 / 8 / 2'
                                : '7 / 2 / 8 / 3'
                              : isRTL
                                ? '6 / 1 / 7 / 2'
                                : '6 / 2 / 7 / 3',
                          },
                          { flexDirection: isRTL ? 'row-reverse' : 'row' },
                        ]}
                      >
                        {Platform.OS !== 'android' ? (
                          <DateTimeInput
                            key='endDateTime'
                            label={t('newJob.endDateTime', {
                              defaultValue: 'End date and time',
                            })}
                            modalTitle={t('dateTimePicker.end_time', {
                              defaultValue: 'End Time',
                            })}
                            value={endDateTime}
                            localValue={endLocal}
                            onChange={handleEndDateTimeChange}
                            error={fieldErrors.endDateTime}
                            minValue={startDateTime}
                            minErrorMessage={t('dateTimePicker.end_before_start')}
                            timezone={sourceTimezone}
                            onTimezoneChange={handleTimezoneChange}
                          />
                        ) : (
                          <DateTimeInputDouble
                            label={t('newJob.endDateTime', {
                              defaultValue: 'End date and time',
                            })}
                            modalTitle={t('dateTimePicker.end_time', {
                              defaultValue: 'End Time',
                            })}
                            value={endDateTime}
                            localValue={endLocal}
                            onChange={handleEndDateTimeChange}
                            error={fieldErrors.endDateTime}
                            minValue={startDateTime}
                            minErrorMessage={t('dateTimePicker.end_before_start')}
                            timezone={sourceTimezone}
                            onTimezoneChange={handleTimezoneChange}
                          />
                        )}
                      </View>
                    </>
                  )}
                  {/* Кнопка отправки */}
                  <View
                    style={[
                      /* styles.gridFull, */
                      {
                        alignItems: isRTL ? 'flex-end' : 'flex-start',
                        backgroundColor:
                          themeController.current?.backgroundColor,
                        zIndex: 1,
                        gridArea: isExperienceRequired
                          ? isRTL
                            ? '8 / 1 / 9 / 3'
                            : '8 / 1 / 9 / 3'
                          : isRTL
                            ? '7 / 1 / 8 / 3'
                            : '7 / 1 / 8 / 3',
                      },
                    ]}
                  >
                    <TouchableOpacity
                      style={[
                        styles.createButton,
                        {
                          backgroundColor:
                            themeController.current?.buttonColorPrimaryDefault,
                          width: '60%',
                          alignSelf: isRTL ? 'flex-end' : 'flex-start',
                          paddingVertical: sizes.padding * 1.2,
                          borderRadius: sizes.borderRadius,
                          height: sizes.saveBtnHeight,
                          width: sizes.saveBtnWidth,
                          marginTop: scaleByHeight(17, height),
                        },
                      ]}
                      onPress={
                        editMode
                          ? () => handleCreate()
                          : () => setStatusModalVisible(true)
                      }
                      accessibilityRole="button"
                      accessibilityLabel={editMode ? (t('common.save') || 'Save') : (t('common.create') || 'Create')}
                    >
                      <Text
                        style={{
                          color:
                            themeController.current?.buttonTextColorPrimary,
                          textAlign: 'center',
                          fontSize: sizes.saveBtnFont,
                        }}
                      >
                        {editMode
                          ? t('common.save', { defaultValue: 'Save' })
                          : t('common.create', { defaultValue: 'Create' })}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </ScrollView>
            ) : (
              <CustomFlatList
                data={formContent}
                keyExtractor={(_, index) => index.toString()}
                renderItem={({ item }) => item}
                contentContainerStyle={{
                  ...styles.container,
                  ...{
                    gap: sizes.mobileGap,
                  },
                }}
                keyboardShouldPersistTaps='handled'
                enableKeyboardAware={true}
                scrollEnabled={!focusStates.some(Boolean)}
              />
            )}
          </>
        ) : (
          <CustomFlatList
            data={formContent}
            keyExtractor={(_, index) => index.toString()}
            renderItem={({ item }) => item}
            contentContainerStyle={{
              ...styles.container,
              ...{
                gap: sizes.mobileGap,
              },
            }}
            keyboardShouldPersistTaps='handled'
            enableKeyboardAware={true}
            scrollEnabled={!focusStates.some(Boolean)}
          />
        )}

        {!isWebLandscape && (
          <View
            style={[
              styles.bottomButtonWrapper,
              {
                width: width,
                backgroundColor: themeController.current?.backgroundColor,
                paddingHorizontal: sizes.containerPaddingHorizontal,
                paddingVertical: sizes.mobileBottomContainerPaddingVertical,
                shadowColor: '#000',
                shadowOffset: { width: 0, height: -6 },
                shadowOpacity: 0.12,
                shadowRadius: 8,
                elevation: 16,
              },
            ]}
          >
            <TouchableOpacity
              style={[
                styles.createButton,
                {
                  backgroundColor:
                    themeController.current?.buttonColorPrimaryDefault,
                  paddingVertical: sizes.padding * 1.2,
                  borderRadius: sizes.borderRadius,
                  height: sizes.saveBtnHeight,
                  width: sizes.saveBtnWidth,
                },
              ]}
              onPress={
                editMode
                  ? () => handleCreate()
                  : () => setStatusModalVisible(true)
              }
              accessibilityRole="button"
              accessibilityLabel={editMode ? (t('common.save') || 'Save') : (t('common.create') || 'Create')}
            >
              <Text
                style={{
                  color: themeController.current?.buttonTextColorPrimary,
                  textAlign: 'center',
                  fontSize: sizes.saveBtnFont,
                }}
              >
                {editMode
                  ? t('common.save', { defaultValue: 'Save' })
                  : t('common.create', { defaultValue: 'Create' })}
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
      {/* <Modal visible={statusModalVisible} animationType='fade' transparent >
        <View style={{width: 500, height: 500, backgroundColor: themeController.current?.backgroundColor}}>
          <Text>Test</Text>
          <TouchableOpacity onPress={() => {
            handleCreate()
            setStatusModalVisible(false);
          }}>
            <Text>OK</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => {
            setStatusModalVisible(false);
          }}>
            <Text>Close</Text>
          </TouchableOpacity>
        </View>
      </Modal> */}
      <ConfirmModal
        visible={pendingPublishChanges !== null}
        title={t('newJob.willBePublished')}
        onCancel={() => setPendingPublishChanges(null)}
        onConfirm={confirmPublishChanges}
      />
      {/* jobType PICKER MODAL */}
      <PublishStatusModal
        visible={statusModalVisible}
        onClose={() => {
          setStatusModalVisible(false);
          setPublishStep(1);
        }}
        jobType={jobType}
        setJobType={setJobType}
        step={publishStep}
        setStep={setPublishStep}
        onSubmit={(paymentOptions) => {
          if (paymentOptions?.viewPlans) {
            setStatusModalVisible(false);
            setPlansModalVisible(true);
          } else {
            setStatusModalVisible(false);
            setPublishStep(1);
            handleCreate(paymentOptions);
          }
        }}
      />


      {/* PLANS MODAL (простая заглушка, такой же фон/центрирование) */}
      <SubscriptionsModal
        visible={plansModalVisible}
        main={false}
        closeModal={() => {
          setPlansModalVisible(false);
          setStatusModalVisible(true);
        }}
      />

      <ImageViewerModal
        visible={imagePreviewVisible}
        images={images}
        initialIndex={imagePreviewIndex}
        onClose={() => setImagePreviewVisible(false)}
      />
      {/* <Modal visible={plansModalVisible} animationType='fade' transparent>
        <TouchableOpacity
          activeOpacity={1}
          onPress={() => setPlansModalVisible(false)}
          style={styles.backdrop}
        >
          <TouchableOpacity
            activeOpacity={1}
            onPress={(e) => e.stopPropagation()}
            style={[
              styles.modalCard,
              {
                backgroundColor: themeController.current?.backgroundColor,
                borderRadius: sizes.modalRadius,
                padding: sizes.modalPadding,
                width: sizes.modalCardW,
                alignSelf: 'center',
              },
            ]}
          >
            <Text
              style={{
                fontSize: sizes.modalTitle,
                fontWeight: '700',
                color: themeController.current?.textColor,
                textAlign: 'center',
                marginBottom: sizes.modalPadding,
              }}
            >
              {t('newJob.statusModal.plansTitle', {
                defaultValue: 'Pricing plans',
              })}
            </Text>
            <TouchableOpacity
              onPress={() => setPlansModalVisible(false)}
              style={{
                marginTop: sizes.modalPadding,
                height: sizes.btnH,
                borderRadius: sizes.modalRadius,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor:
                  themeController.current?.buttonColorPrimaryDefault,
              }}
            >
              <Text
                style={{
                  fontSize: sizes.modalSub,
                  fontWeight: '700',
                  color: themeController.current?.buttonTextColorPrimary,
                }}
              >
                {t('common.close', { defaultValue: 'Close' })}
              </Text>
            </TouchableOpacity>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal> */}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
  },
  logo: {
    fontFamily: 'Rubik-Bold',
  },
  inputBlock: {
    ...Platform.select({
      web: {
        zIndex: 1,
      },
    }),
  },
  imageInputBlock: {
    ...Platform.select({
      web: {
        zIndex: 1,
      },
    }),
  },
  label: {
    // fontWeight: 'bold',
    // marginBottom: RFValue(4),
  },
  input: {
    width: '100%',
    fontFamily: 'Rubik-Medium',
  },
  addImageButton: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  imageRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },

  imageScrollContainer: {
    flexDirection: 'row',
  },
  imageThumbnail: {},
  imageWrapper: {
    position: 'relative',
  },
  removeIcon: {
    position: 'absolute',
    backgroundColor: 'rgba(255,255,255,0.7)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
  },
  bottomButtonWrapper: {
    position: 'absolute',
    bottom: 0,
    left: 0,
  },
  createButton: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  errorOutline: {
    shadowColor: 'red',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 1,
    shadowRadius: 0,
    elevation: 4,
  },
  errorBorder: { borderColor: 'red', borderWidth: 1 },
  gridContainer: {
    width: '100%',
    display: 'grid',
  },
  gridHalf: {
    width: '100%',
  },
  gridFull: {
    width: '100%',
  },
  backdrop: {
    flex: 1,
    alignItems: 'stretch',
    justifyContent: 'center',
  },
  centerArea: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  modalCard: {
    // цвета/радиусы/паддинги задаём из sizes в JSX
    shadowColor: '#000',
    shadowOpacity: 0.15,
    elevation: 8,
  },
  chip: {
    // базовые параметры, динамика — в JSX
    boxSizing: 'border-box',
  },
});

