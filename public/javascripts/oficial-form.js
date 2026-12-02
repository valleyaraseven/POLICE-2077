(() => {
  const setDateMaximum = (scope) => {
    const dateFields = scope.matches?.('input[type="date"]')
      ? [scope]
      : [...scope.querySelectorAll('input[type="date"]')];
    dateFields.forEach((field) => {
      field.max = '2050-12-31';
    });
  };

  setDateMaximum(document);

  const form = document.querySelector('[data-official-form]');
  if (!form) return;

  const progressValue = document.querySelector('[data-registration-progress-value]');
  const progressTrack = document.querySelector('[data-registration-progress] [role="progressbar"]');
  const progressBar = document.querySelector('[data-registration-progress-bar]');
  const moduleTabs = [...document.querySelectorAll('.module-tab')];
  const moduleAssistantToggle = document.querySelector('[data-module-assistant-toggle]');
  const moduleAssistantPanel = document.querySelector('[data-module-assistant-panel]');
  const readonlyView = () => document.body.classList.contains('readonly-view');
  const isExcludedFromCompletion = (field) => {
    if (field.name !== 'fecha_egreso_funcion_policial') return false;
    const professionalModule = field.closest('.form-module[data-module="profesional"]');
    const status = professionalModule?.querySelector('[name="estatus_actual"]')?.value
      .trim().toLocaleUpperCase('es');
    return status === 'ACTIVO';
  };
  const isAvailableForProgress = (field) => !field.closest('[hidden]')
    && !isExcludedFromCompletion(field)
    && (!field.disabled || (readonlyView() && field.dataset.originallyDisabled !== 'true'));
  const getProgressFields = (scope) => [...scope.querySelectorAll('input[name], select[name], textarea[name]')]
    .filter((field) => !field.hasAttribute('data-progress-exclude')
      && !['file', 'hidden', 'button', 'submit', 'reset'].includes(field.type)
      && !field.readOnly
      && isAvailableForProgress(field));
  const getRequiredFields = (scope) => getProgressFields(scope).filter((field) => field.required);
  const getRequiredFiles = (scope) => [...scope.querySelectorAll('input[type="file"][name][required]')]
    .filter(isAvailableForProgress);
  const isFieldComplete = (field) => field.type === 'file'
    ? field.files.length > 0 && field.checkValidity()
    : String(field.value || '').trim() !== '' && field.checkValidity();
  const getIncompleteFields = (scope) => [
    ...getRequiredFields(scope),
    ...getRequiredFiles(scope)
  ].filter((field) => !isFieldComplete(field));

  const getModuleStatus = (tab) => {
    const module = form.querySelector(`.form-module[data-module="${tab.dataset.module}"]`);
    const missingFields = module ? getIncompleteFields(module) : [];
    const isDocuments = tab.dataset.module === 'documentos';
    const requiredFields = module
      ? [...getRequiredFields(module), ...getRequiredFiles(module)]
      : [];
    const isComplete = isDocuments
      ? tab.dataset.moduleComplete === 'true'
      : Boolean(requiredFields.length && missingFields.length === 0);
    return { module, missingFields, isComplete, isDocuments };
  };

  const updateModuleAssistant = () => {
    if (!moduleAssistantPanel || moduleAssistantPanel.hidden) return;
    moduleAssistantPanel.replaceChildren();

    const heading = document.createElement('strong');
    heading.className = 'module-assistant-heading';
    heading.textContent = 'Ayuda por módulo';
    const instructions = document.createElement('p');
    instructions.className = 'module-assistant-instructions';
    instructions.textContent = 'Selecciona un módulo para ver lo que falta o ir directamente a esa sección.';
    moduleAssistantPanel.append(heading, instructions);

    const list = document.createElement('div');
    list.className = 'module-assistant-list';
    moduleTabs.forEach((tab) => {
      const { missingFields, isComplete, isDocuments } = getModuleStatus(tab);
      const entry = document.createElement('article');
      entry.className = `module-assistant-entry${isComplete ? ' is-complete' : ''}`;

      const navigate = document.createElement('button');
      navigate.type = 'button';
      navigate.className = 'module-assistant-navigate';
      const label = tab.querySelector('strong')?.textContent?.trim() || tab.dataset.module;
      navigate.setAttribute('aria-label', `Ir a ${label}`);

      const number = document.createElement('span');
      number.className = 'module-assistant-number';
      number.textContent = tab.querySelector('.module-number')?.textContent?.trim() || '';
      const title = document.createElement('span');
      title.className = 'module-assistant-title';
      title.textContent = label;
      const status = document.createElement('span');
      status.className = 'module-assistant-status';
      if (isComplete) {
        status.textContent = 'Completo';
      } else if (isDocuments) {
        status.textContent = 'Agrega al menos un documento oficial';
      } else {
        status.textContent = `${missingFields.length} ${missingFields.length === 1 ? 'campo pendiente' : 'campos pendientes'}`;
      }
      navigate.append(number, title, status);
      navigate.addEventListener('click', () => {
        moduleAssistantPanel.hidden = true;
        moduleAssistantToggle.setAttribute('aria-expanded', 'false');
        tab.click();
      });
      entry.append(navigate);

      if (missingFields.length) {
        const missingList = document.createElement('ul');
        missingList.className = 'module-assistant-missing';
        missingFields.forEach((field) => {
          const item = document.createElement('li');
          const fieldLabel = field.labels?.[0]?.textContent?.replace(/\s+/g, ' ').trim() || field.name;
          item.textContent = `${fieldLabel} (${field.required ? 'obligatorio' : 'opcional'})`;
          missingList.append(item);
        });
        entry.append(missingList);
      }
      list.append(entry);
    });
    moduleAssistantPanel.append(list);
  };

  const updateRegistrationProgress = () => {
    moduleTabs.forEach((tab) => {
      const { isComplete } = getModuleStatus(tab);
      tab.classList.toggle('is-complete', isComplete);
      tab.dataset.complete = String(isComplete);
    });

    if (progressValue && progressTrack && progressBar) {
      const fields = [...getProgressFields(form), ...getRequiredFiles(form)];
      const completedFields = fields.filter(isFieldComplete).length;
      const percentage = fields.length ? Math.round((completedFields / fields.length) * 100) : 0;
      progressValue.textContent = `${percentage}%`;
      progressTrack.setAttribute('aria-valuenow', String(percentage));
      progressBar.style.width = `${percentage}%`;
    }
    updateModuleAssistant();
  };

  moduleAssistantToggle?.addEventListener('click', () => {
    if (!moduleAssistantPanel) return;
    moduleAssistantPanel.hidden = !moduleAssistantPanel.hidden;
    moduleAssistantToggle.setAttribute('aria-expanded', String(!moduleAssistantPanel.hidden));
    updateModuleAssistant();
  });

  document.addEventListener('click', (event) => {
    if (!(event.target instanceof Element) || event.target.closest('[data-registration-progress]')) return;
    if (moduleAssistantPanel && !moduleAssistantPanel.hidden) {
      moduleAssistantPanel.hidden = true;
      moduleAssistantToggle?.setAttribute('aria-expanded', 'false');
    }
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !moduleAssistantPanel || moduleAssistantPanel.hidden) return;
    moduleAssistantPanel.hidden = true;
    moduleAssistantToggle?.setAttribute('aria-expanded', 'false');
    moduleAssistantToggle?.focus();
  });

  form.addEventListener('input', updateRegistrationProgress);
  form.addEventListener('change', updateRegistrationProgress);
  new MutationObserver(updateRegistrationProgress)
    .observe(form, {
      attributes: true,
      attributeFilter: ['disabled', 'hidden', 'required'],
      childList: true,
      subtree: true
    });
  requestAnimationFrame(updateRegistrationProgress);

  const cedula = form.querySelector('[name="cedula"]');
  const rif = form.querySelector('[name="rif"]');
  const birthDate = form.querySelector('[data-birth-date]');
  const age = form.querySelector('[name="edad"]');
  const credentialInput = form.querySelector('[data-credential-input]');
  const fixedPhoneToggle = form.querySelector('[data-fixed-phone-toggle]');
  const fixedPhoneContainer = form.querySelector('[data-fixed-phone-container]');
  const fixedPhoneFields = fixedPhoneContainer
    ? [...fixedPhoneContainer.querySelectorAll('[data-phone-prefix], [data-phone-number], [data-operator-search]')]
    : [];
  const submitButton = form.querySelector('.button-save');
  const lettersPattern = /[^\p{L}\s'-]/gu;
  let rifCheckDigit = rif?.value.match(/-(\d)$/)?.[1] || '';

  const submitStatus = document.createElement('p');
  submitStatus.className = 'form-submit-status';
  submitStatus.setAttribute('role', 'status');
  submitStatus.setAttribute('aria-live', 'polite');
  submitStatus.hidden = true;
  const actions = form.querySelector('.form-actions');
  if (actions) actions.prepend(submitStatus);

  const setRequiredMarker = (field, required) => {
    const label = field.closest('label');
    if (!label) return;
    const existingMarker = label.querySelector('.required-marker');
    if (!required) {
      existingMarker?.remove();
      return;
    }
    if (existingMarker) return;
    const marker = document.createElement('span');
    marker.className = 'required-marker';
    marker.textContent = '*';
    marker.setAttribute('aria-hidden', 'true');
    const fieldLabel = [...label.childNodes].find((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
    if (fieldLabel) fieldLabel.textContent = `${fieldLabel.textContent.trim()} `;
    if (field.parentElement === label) {
      label.insertBefore(marker, field);
    } else {
      const firstDirectElement = [...label.children].find((element) =>
        element !== marker && element.contains(field));
      if (firstDirectElement) {
        label.insertBefore(marker, firstDirectElement);
      } else {
        label.insertBefore(marker, label.firstChild);
      }
    }
  };

  const requiredFields = [...form.querySelectorAll('[required]')];
  requiredFields.forEach((field) => setRequiredMarker(field, true));

  const showSubmitStatus = (message) => {
    submitStatus.textContent = message;
    submitStatus.hidden = false;
  };

  const updateAge = () => {
    if (!birthDate || !age) return true;
    const value = birthDate.value;
    if (!value) {
      age.value = '';
      return true;
    }

    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) {
      age.value = '';
      return true;
    }

    const [, yearText, monthText, dayText] = match;
    const year = Number(yearText);
    const month = Number(monthText);
    const day = Number(dayText);
    const today = new Date();
    const date = new Date(year, month - 1, day);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1
      || date.getDate() !== day || date > new Date(today.getFullYear(), today.getMonth(), today.getDate())) {
      age.value = '';
      return false;
    }

    age.value = String(today.getFullYear() - year
      - (today.getMonth() + 1 < month
        || (today.getMonth() + 1 === month && today.getDate() < day) ? 1 : 0));
    return true;
  };

  const updateCredential = () => {
    if (!credentialInput) return true;
    const digits = credentialInput.value.replace(/[^0-9]/g, '').slice(0, 12);
    credentialInput.value = digits ? `PMZ-${digits}` : '';
    return true;
  };

  const getCedulaDigits = () => (cedula?.value || '').replace(/\D/g, '').slice(0, 8);

  const formatCedula = () => {
    if (!cedula) return;
    const digits = getCedulaDigits();
    cedula.value = digits ? `V-${digits}` : '';
    updateRif();
  };

  const updateRif = () => {
    if (!rif) return;
    const digits = getCedulaDigits();
    rif.value = digits ? `V-${digits}-${rifCheckDigit}` : '';
  };

  const updateFixedPhoneField = () => {
    if (!fixedPhoneToggle || !fixedPhoneFields.length) return;
    const hasFixedPhone = fixedPhoneToggle.value === 'si';
    if (fixedPhoneContainer) fixedPhoneContainer.hidden = !hasFixedPhone;
    fixedPhoneFields.forEach((field) => {
      field.disabled = !hasFixedPhone;
      field.required = hasFixedPhone;
    });
    if (!hasFixedPhone) {
      fixedPhoneFields.forEach((field) => {
        field.value = '';
        field.closest('label')?.classList.remove('field-invalid');
      });
    } else {
      fixedPhoneFields.forEach((field) => {
        if (field.matches('[data-operator-search]') && field.value
          && field.value !== field.closest('[data-operator-selector]')
            ?.querySelector('[data-phone-prefix]')?.value) {
          field.value = '';
        }
      });
    }
  };

  const initializeOperatorSelector = (group) => {
    if (!group || group.dataset.operatorInitialized === 'true') return;
    group.dataset.operatorInitialized = 'true';

    const search = group.querySelector('[data-operator-search]');
    const select = group.querySelector('[data-phone-prefix]');
    const list = group.querySelector('.geography-suggestions');
    if (!search || !select || !list) return;

    const uniqueListId = `operator-options-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    list.id = uniqueListId;
    search.setAttribute('aria-controls', uniqueListId);

    const operatorPrefixes = [...select.options]
      .map((option) => option.value)
      .filter(Boolean);

    if (search.value && !operatorPrefixes.includes(search.value)) {
      select.value = '';
    }

    const closeSuggestions = () => {
      list.hidden = true;
      list.style.display = '';
      search.setAttribute('aria-expanded', 'false');
    };

    const clearSelection = () => {
      select.value = '';
      list.replaceChildren();
      closeSuggestions();
    };

    const updateSuggestions = (typedValue) => {
      list.replaceChildren();
      const matches = operatorPrefixes.filter((prefix) => prefix.startsWith(typedValue));

      if (!typedValue) {
        closeSuggestions();
        return;
      }

      if (!matches.length) {
        select.value = '';
        const empty = document.createElement('div');
        empty.className = 'geography-suggestions-empty';
        empty.textContent = 'No se encontraron coincidencias.';
        empty.setAttribute('role', 'option');
        empty.setAttribute('aria-disabled', 'true');
        list.append(empty);
        list.hidden = false;
        search.setAttribute('aria-expanded', 'true');
        return;
      }

      matches.forEach((prefix) => {
        const suggestion = document.createElement('button');
        suggestion.type = 'button';
        suggestion.className = 'geography-suggestion';
        suggestion.textContent = prefix;
        suggestion.setAttribute('role', 'option');
        suggestion.addEventListener('mousedown', (event) => event.preventDefault());
        suggestion.addEventListener('click', () => {
          search.value = prefix;
          select.value = prefix;
          closeSuggestions();
          updatePhoneGroup(group);
        });
        list.append(suggestion);
      });
      list.hidden = false;
      list.style.display = 'block';
      search.setAttribute('aria-expanded', 'true');
    };

    search.addEventListener('input', () => {
      const digits = search.value.replace(/\D/g, '').slice(0, 4);
      search.value = digits;

      if (!digits) {
        clearSelection();
        updatePhoneGroup(group);
        return;
      }

      select.value = operatorPrefixes.includes(digits) ? digits : '';
      if (!operatorPrefixes.some((prefix) => prefix.startsWith(digits))) {
        select.value = '';
      }
      updateSuggestions(digits);
      list.hidden = false;
      list.style.display = 'block';
      search.setAttribute('aria-expanded', 'true');
      updatePhoneGroup(group);
    });

    search.addEventListener('focus', () => {
      list.hidden = false;
      updateSuggestions(search.value);
      if (!search.value) {
        list.replaceChildren();
        operatorPrefixes.forEach((prefix) => {
          const suggestion = document.createElement('button');
          suggestion.type = 'button';
          suggestion.className = 'geography-suggestion';
          suggestion.textContent = prefix;
          suggestion.setAttribute('role', 'option');
          suggestion.addEventListener('mousedown', (event) => event.preventDefault());
          suggestion.addEventListener('click', () => {
            search.value = prefix;
            select.value = prefix;
            closeSuggestions();
            updatePhoneGroup(group);
          });
          list.append(suggestion);
        });
        list.hidden = false;
        search.setAttribute('aria-expanded', 'true');
      }
    });

    search.addEventListener('blur', () => {
      window.setTimeout(() => closeSuggestions(), 120);
    });

    search.addEventListener('keydown', (event) => {
      const suggestions = [...list.querySelectorAll('.geography-suggestion')];
      if (event.key === 'ArrowDown' && suggestions.length) {
        event.preventDefault();
        suggestions[0].focus();
      } else if (event.key === 'Enter') {
        if (operatorPrefixes.includes(search.value)) {
          event.preventDefault();
          select.value = search.value;
          closeSuggestions();
        } else if (suggestions.length === 1) {
          event.preventDefault();
          suggestions[0].click();
        } else if (search.value) {
          event.preventDefault();
        }
      } else if (event.key === 'Escape') {
        closeSuggestions();
      }
    });

    if (search.value && operatorPrefixes.includes(search.value)) {
      select.value = search.value;
    } else {
      select.value = '';
    }
  };

  window.initializeOperatorSelector = initializeOperatorSelector;

  const updatePhoneGroup = (group) => {
    const prefix = group.querySelector('[data-phone-prefix]');
    const search = group.querySelector('[data-operator-search]');
    const number = group.querySelector('[data-phone-number]');
    if (!prefix || !number) return;
    const fixedPhoneEnabled = Boolean(group.closest('[data-fixed-phone-container]')
      && fixedPhoneToggle?.value === 'si');
    const required = fixedPhoneEnabled || Boolean(prefix.value || number.value);
    prefix.required = required;
    number.required = required;
    if (search) search.required = required;
  };

  form.querySelectorAll('[data-operator-selector]').forEach(initializeOperatorSelector);

  form.querySelectorAll('.phone-input-group').forEach((group) => {
    updatePhoneGroup(group);
    group.querySelector('[data-phone-prefix]')?.addEventListener('input', () => updatePhoneGroup(group));
    group.querySelector('[data-phone-prefix]')?.addEventListener('change', () => updatePhoneGroup(group));
    group.querySelector('[data-phone-number]')?.addEventListener('input', () => updatePhoneGroup(group));
  });

  fixedPhoneToggle?.addEventListener('change', updateFixedPhoneField);
  updateFixedPhoneField();
  credentialInput?.addEventListener('input', updateCredential);
  credentialInput?.addEventListener('change', updateCredential);
  updateCredential();

  const updateConditionDetails = (toggle) => {
    const type = toggle.dataset.conditionToggle;
    const details = form.querySelectorAll(`[data-condition-details="${type}"]`);
    if (!details.length) return;
    const hasCondition = toggle.value === 'si';
    details.forEach((detail) => {
      detail.hidden = !hasCondition;
      detail.querySelectorAll('[data-condition-detail]').forEach((field) => {
        field.disabled = !hasCondition;
        const isRequired = hasCondition && !field.hasAttribute('data-condition-optional');
        field.required = isRequired;
        setRequiredMarker(field, isRequired);
        if (!hasCondition) field.value = '';
      });
      if (!hasCondition) detail.classList.remove('field-invalid');
    });
  };

  form.querySelectorAll('[data-condition-toggle]').forEach((toggle) => {
    toggle.addEventListener('change', () => updateConditionDetails(toggle));
    updateConditionDetails(toggle);
  });

  const updateCountDetails = (toggle) => {
    const key = toggle.dataset.countToggle;
    const details = form.querySelector(`[data-count-details="${key}"]`);
    if (!details) return;
    const enabled = toggle.value === 'si';
    details.hidden = !enabled;
    details.querySelectorAll('[data-count-field]').forEach((field) => {
      field.disabled = !enabled;
      field.required = enabled;
      setRequiredMarker(field, enabled);
      if (!enabled) field.value = '';
    });
  };
  form.querySelectorAll('[data-count-toggle]').forEach((toggle) => {
    toggle.addEventListener('change', () => updateCountDetails(toggle));
    updateCountDetails(toggle);
  });

  const academicLevelToggle = form.querySelector('[data-academic-level-toggle]');
  const academicAdditionalToggle = form.querySelector('[data-academic-additional-toggle]');
  const academicAdditionalToggleContainer = form.querySelector('[data-academic-additional-toggle-container]');
  const academicLevelDetails = form.querySelector('[data-academic-level-details]');
  const updateAcademicDetails = () => {
    if (!academicLevelToggle || !academicLevelDetails) return;
    const level = academicLevelToggle.value.toLocaleUpperCase('es');
    const isBachiller = level.includes('BACHILLER');
    const hasAcademicDetails = isBachiller
      ? academicAdditionalToggle?.value === 'si'
      : Boolean(level) || academicLevelDetails.dataset.existingAcademicDetails === 'true';
    if (academicAdditionalToggleContainer) academicAdditionalToggleContainer.hidden = !isBachiller;
    if (academicAdditionalToggle) {
      academicAdditionalToggle.disabled = !isBachiller;
      academicAdditionalToggle.required = isBachiller;
      setRequiredMarker(academicAdditionalToggle, isBachiller);
    }
    academicLevelDetails.hidden = !hasAcademicDetails;
    academicLevelDetails.querySelectorAll('[data-academic-detail]').forEach((field) => {
      field.disabled = !hasAcademicDetails;
    });
    const secondCareerToggle = academicLevelDetails.querySelector('[data-condition-toggle="segunda-carrera"]');
    if (secondCareerToggle) {
      secondCareerToggle.required = hasAcademicDetails;
      setRequiredMarker(secondCareerToggle, hasAcademicDetails);
      updateConditionDetails(secondCareerToggle);
    }
    if (!hasAcademicDetails) {
      academicLevelDetails.querySelectorAll('[data-condition-details="segunda-carrera"] [data-condition-detail]')
        .forEach((field) => {
          field.disabled = true;
          field.required = false;
          setRequiredMarker(field, false);
        });
    }
  };
  academicLevelToggle?.addEventListener('change', updateAcademicDetails);
  academicAdditionalToggle?.addEventListener('change', updateAcademicDetails);
  updateAcademicDetails();

  const additionalCoursesToggle = form.querySelector('[data-additional-courses-toggle]');
  const additionalCoursesFields = form.querySelector('[data-additional-courses-fields]');
  const additionalCourseList = form.querySelector('[data-additional-course-list]');
  const additionalCourseTemplate = form.querySelector('template[data-additional-course-template]');
  const addAdditionalCourseButton = form.querySelector('[data-additional-course-add]');
  const maxAdditionalCoursesPerSubmission = 10;

  const updateAdditionalCourses = () => {
    if (!additionalCoursesToggle || !additionalCoursesFields || !additionalCourseList) return;
    const enabled = additionalCoursesToggle.value === 'si';
    additionalCoursesFields.hidden = !enabled;
    additionalCourseList.querySelectorAll('[data-additional-course-field], [data-additional-course-file]')
      .forEach((field) => {
        field.disabled = !enabled;
        field.required = enabled;
        setRequiredMarker(field, enabled);
      });
    if (addAdditionalCourseButton) {
      addAdditionalCourseButton.disabled = !enabled
        || additionalCourseList.children.length >= maxAdditionalCoursesPerSubmission;
    }
  };

  const addAdditionalCourse = () => {
    if (!additionalCourseTemplate?.content || !additionalCourseList) return;
    if (additionalCourseList.children.length >= maxAdditionalCoursesPerSubmission) return;
    const card = additionalCourseTemplate.content.firstElementChild.cloneNode(true);
    setDateMaximum(card);
    card.querySelectorAll('[data-additional-course-field], [data-additional-course-file]')
      .forEach((field) => {
        field.required = additionalCoursesToggle?.value === 'si';
        field.disabled = additionalCoursesToggle?.value !== 'si';
        setRequiredMarker(field, field.required);
      });
    card.querySelector('[data-additional-course-remove]')?.addEventListener('click', () => {
      card.remove();
      updateAdditionalCourses();
    });
    additionalCourseList.append(card);
    updateAdditionalCourses();
  };

  additionalCoursesToggle?.addEventListener('change', updateAdditionalCourses);
  addAdditionalCourseButton?.addEventListener('click', addAdditionalCourse);
  updateAdditionalCourses();

  form.addEventListener('input', (event) => {
    const field = event.target;
    if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return;
    if (submitStatus.textContent.startsWith('Revisa los campos')) submitStatus.hidden = true;
    const label = field.closest('label');
    if (label?.classList.contains('field-invalid') && field.checkValidity()) {
      label.classList.remove('field-invalid');
    }

    if (field === cedula) {
      formatCedula();
      return;
    }

    if (field === rif) {
      const cedulaDigits = getCedulaDigits();
      const rifDigits = field.value.replace(/\D/g, '');
      rifCheckDigit = rifDigits.startsWith(cedulaDigits)
        ? rifDigits.slice(cedulaDigits.length).slice(-1)
        : rifDigits.slice(-1);
      updateRif();
      return;
    }

    if (field === birthDate) {
      updateAge();
      return;
    }
    if (field.hasAttribute('data-service-date-display')) return;
    if (field.hasAttribute('data-geography-search')) return;
    if (field.type === 'number' || field.type === 'date'
      || field.type === 'file' || field.hasAttribute('data-digits-only')) return;
    if (field.type === 'email' || field.name === 'correo'
      || String(field.name || '').toLocaleLowerCase('es').includes('correo')) return;

    const previousValue = field.value;
    let value = previousValue.toLocaleUpperCase('es');
    if (field.hasAttribute('data-letters-only')) {
      value = value.replace(lettersPattern, '').replace(/\s{2,}/g, ' ');
    } else if (field.hasAttribute('data-digits-only')) {
      value = value.replace(/\D/g, '');
    }
    field.value = value;
    const phoneGroup = field.closest('.phone-input-group');
    if (phoneGroup) updatePhoneGroup(phoneGroup);
  });

  form.addEventListener('invalid', (event) => {
    const field = event.target;
    if (field instanceof HTMLInputElement && field.type === 'date') {
      event.preventDefault();
      return;
    }
    if (field instanceof HTMLElement) field.closest('label')?.classList.add('field-invalid');
  }, true);

  form.addEventListener('submit', (event) => {
    event.preventDefault();
  });

  form.addEventListener('reset', () => {
    submitStatus.hidden = true;
    requiredFields.forEach((field) => field.closest('label')?.classList.remove('field-invalid'));
    window.setTimeout(() => {
      updateFixedPhoneField();
      form.querySelectorAll('[data-condition-toggle]').forEach(updateConditionDetails);
      form.querySelectorAll('[data-count-toggle]').forEach(updateCountDetails);
      updateAcademicDetails();
      form.querySelectorAll('.phone-input-group').forEach(updatePhoneGroup);
      additionalCourseList?.replaceChildren();
      updateAdditionalCourses();
    });
    if (submitButton) {
      submitButton.disabled = false;
      submitButton.textContent = 'Guardar oficial';
    }
  });

  if (cedula) {
    cedula.addEventListener('blur', formatCedula);
    formatCedula();
  }

  if (birthDate) {
    const today = new Date();
    birthDate.max = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    birthDate.addEventListener('input', updateAge);
    birthDate.addEventListener('change', updateAge);
    updateAge();
  }

  const parseDateField = (value) => {
    const match = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(value || '');
    if (!match) return null;
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    if (date.getFullYear() !== Number(match[1])
      || date.getMonth() !== Number(match[2]) - 1
      || date.getDate() !== Number(match[3])) return null;
    return date;
  };

  const calculateCompleteYears = (startValue, endValue, allowCurrentDate = true, inclusiveEnd = false) => {
    const start = parseDateField(startValue);
    if (!start) return '';
    const end = endValue ? parseDateField(endValue) : (allowCurrentDate ? new Date() : null);
    if (!end || end < start) return '';
    if (inclusiveEnd && endValue) end.setDate(end.getDate() + 1);
    let years = end.getFullYear() - start.getFullYear();
    if (end.getMonth() < start.getMonth()
      || (end.getMonth() === start.getMonth() && end.getDate() < start.getDate())) years -= 1;
    return String(Math.max(0, years));
  };

  const serviceDateDisplay = document.querySelector('[data-service-date-display]');
  const serviceDatePicker = document.querySelector('[data-service-date-picker]');
  const serviceDateStart = document.querySelector('[data-service-start]');
  const serviceDateToIso = (value) => {
    const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
    if (!match) return null;
    const [, dayText, monthText, yearText] = match;
    const day = Number(dayText);
    const month = Number(monthText);
    const year = Number(yearText);
    const date = new Date(year, month - 1, day);
    const today = new Date();
    if (date.getFullYear() !== year || date.getMonth() !== month - 1
      || date.getDate() !== day || year > 2050
      || date > new Date(today.getFullYear(), today.getMonth(), today.getDate())) return null;
    return `${yearText}-${monthText}-${dayText}`;
  };
  const formatServiceDateDisplay = (value) => {
    if (!serviceDateDisplay) return;
    const digits = value.replace(/\D/g, '').slice(0, 8);
    const cursorDigits = serviceDateDisplay.value
      .slice(0, serviceDateDisplay.selectionStart ?? serviceDateDisplay.value.length)
      .replace(/\D/g, '').length;
    let formatted = digits;
    if (digits.length > 4) formatted = `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
    else if (digits.length > 2) formatted = `${digits.slice(0, 2)}/${digits.slice(2)}`;
    serviceDateDisplay.value = formatted;
    const digitPositions = [...formatted]
      .map((character, index) => (/\d/.test(character) ? index : -1))
      .filter((index) => index >= 0);
    const cursor = cursorDigits ? digitPositions[Math.min(cursorDigits, digitPositions.length) - 1] + 1 : 0;
    serviceDateDisplay.setSelectionRange(cursor, cursor);
  };
  const synchronizeServiceDate = () => {
    if (!serviceDateDisplay || !serviceDateStart) return;
    const value = serviceDateDisplay.value.trim();
    const isoDate = value ? serviceDateToIso(value) : '';
    serviceDateStart.value = isoDate || '';
    serviceDateDisplay.setCustomValidity(value && !isoDate
      ? 'Ingresa una fecha válida en formato DD/MM/AAAA, no futura y hasta el año 2050.'
      : '');
    if (serviceDatePicker) serviceDatePicker.value = isoDate || '';
    updateDateCalculations();
    updateRegistrationProgress();
  };

  serviceDateDisplay?.addEventListener('input', () => {
    formatServiceDateDisplay(serviceDateDisplay.value);
    synchronizeServiceDate();
  });
  serviceDateDisplay?.addEventListener('change', synchronizeServiceDate);
  serviceDatePicker?.addEventListener('change', () => {
    if (!serviceDateDisplay || !serviceDateStart) return;
    const [year, month, day] = serviceDatePicker.value.split('-');
    serviceDateDisplay.value = year ? `${day}/${month}/${year}` : '';
    serviceDateDisplay.setCustomValidity('');
    serviceDateStart.value = serviceDatePicker.value;
    updateDateCalculations();
    updateRegistrationProgress();
  });

  const validateDatePair = (startField, endField) => {
    if (!startField?.value || !endField?.value) return true;
    const start = parseDateField(startField.value);
    const end = parseDateField(endField.value);
    if (!start || !end) return true;
    return end >= start;
  };

  const updateDateCalculations = () => {
    const today = new Date();
    const todayValue = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

    document.querySelectorAll('[data-start-date]').forEach((startField) => {
      const key = startField.dataset.startDate;
      const endField = document.querySelector(`[data-end-date="${key}"]`);
      const output = document.querySelector(`[data-years-output="${key}"]`);
      if (endField) {
        endField.removeAttribute('data-future-invalid');
      }
      validateDatePair(startField, endField);
      if (output) {
        output.value = calculateCompleteYears(
          startField.value,
          endField?.value || '',
          true,
          key === 'curso-formacion'
        );
      }
    });

    const serviceStart = document.querySelector('[data-service-start]');
    const serviceOutput = document.querySelector('[data-service-years]');
    if (serviceStart) {
      if (serviceOutput) serviceOutput.value = calculateCompleteYears(serviceStart.value, todayValue, true);
    }

    document.querySelectorAll('[data-additional-start]').forEach((startField) => {
      const card = startField.closest('.additional-course-card');
      const endField = card?.querySelector('[data-additional-end]');
      validateDatePair(startField, endField);
    });
  };

  document.querySelectorAll('[data-start-date], [data-service-start], [data-additional-start]').forEach((field) => {
    field.addEventListener('change', updateDateCalculations);
  });
  document.querySelectorAll('[data-end-date], [data-additional-end]').forEach((field) => {
    field.addEventListener('change', updateDateCalculations);
  });
  updateDateCalculations();

  form.addEventListener('reset', () => {
    window.setTimeout(() => {
      serviceDateDisplay?.setCustomValidity('');
      updateDateCalculations();
      updateRegistrationProgress();
    });
  });

  const moduleOrder = moduleTabs.map((tab) => tab.dataset.module)
    .filter((name) => form.querySelector(`.form-module[data-module="${name}"]`));
  const moduleSaveButtons = [];

  moduleOrder.forEach((name, index) => {
    const module = form.querySelector(`.form-module[data-module="${name}"]`);
    if (!module) return;
    const actions = document.createElement('div');
    actions.className = 'form-actions module-save-actions';
    actions.dataset.moduleSaveActions = '';
    actions.hidden = form.dataset.readonlyMode === 'true';

    const status = document.createElement('p');
    status.className = 'form-submit-status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    status.hidden = true;

    const button = document.createElement('button');
    button.className = 'button-save';
    button.type = 'button';
    const getButtonText = () => name === 'personal'
      ? 'Guardar datos personales y continuar'
      : index === moduleOrder.length - 1 ? 'Guardar y finalizar' : 'Guardar y continuar';
    button.textContent = getButtonText();
    button.dataset.moduleSave = name;
    moduleSaveButtons.push(button);
    actions.append(status, button);
    module.append(actions);

    button.addEventListener('click', async () => {
      updateDateCalculations();
      const serviceDateField = module.querySelector('[data-service-date-display]');
      if (serviceDateField?.value.trim() && !serviceDateField.checkValidity()) {
        serviceDateField.reportValidity();
        serviceDateField.closest('label')?.classList.add('field-invalid');
        status.textContent = 'Corrige la fecha de ingreso a la administración pública.';
        status.classList.add('form-notice-error');
        status.hidden = false;
        return;
      }
      const invalidField = [...module.querySelectorAll('input, select, textarea')]
        .find((field) => field.required && !field.disabled && !field.checkValidity());
      if (invalidField) {
        invalidField.reportValidity();
        invalidField.closest('label')?.classList.add('field-invalid');
        status.textContent = 'Corrige los campos obligatorios de este módulo.';
        status.classList.add('form-notice-error');
        status.hidden = false;
        return;
      }
      if (name === 'personal' && !updateAge()) {
        status.textContent = 'Corrige la fecha de nacimiento antes de guardar.';
        status.classList.add('form-notice-error');
        status.hidden = false;
        birthDate?.focus();
        return;
      }
      if (name === 'profesional' && credentialInput && !updateCredential()) {
        status.textContent = 'La credencial única debe contener PMZ- seguido de números.';
        status.classList.add('form-notice-error');
        status.hidden = false;
        credentialInput.focus();
        return;
      }

      const payload = new FormData();
      module.querySelectorAll('input[name], select[name], textarea[name]').forEach((field) => {
        if (field.disabled) return;
        if (field.type === 'file') {
          [...field.files].forEach((file) => payload.append(field.name, file));
        } else {
          payload.append(field.name, field.value);
        }
      });
      button.disabled = true;
      button.textContent = 'Guardando...';
      status.classList.remove('form-notice-error');
      status.textContent = 'Guardando este módulo...';
      status.hidden = false;
      const officialId = form.dataset.officialId;
      const url = officialId
        ? `/administrar/${encodeURIComponent(officialId)}/modulo/${encodeURIComponent(name)}`
        : `/registrar/modulo/${encodeURIComponent(name)}`;

      try {
        const response = await fetch(url, { method: 'POST', body: payload });
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.message || 'No se pudo guardar el módulo.');
        status.textContent = result.message;
        if (result.nextUrl) {
          window.location.assign(result.nextUrl);
          return;
        }
        if (result.nextModule) {
          const nextTab = document.querySelector(`.module-tab[data-module="${result.nextModule}"]`);
          nextTab?.click();
          const nextModule = form.querySelector(`.form-module[data-module="${result.nextModule}"]`);
          const nextStatus = nextModule?.querySelector('[data-module-save-actions] .form-submit-status');
          if (nextStatus) {
            nextStatus.textContent = result.message;
            nextStatus.classList.remove('form-notice-error');
            nextStatus.hidden = false;
          }
          const query = new URLSearchParams(window.location.search);
          query.set('module', result.nextModule);
          query.delete('moduleSaved');
          history.replaceState(null, '', `${window.location.pathname}?${query}`);
        }
      } catch (error) {
        status.textContent = error.message;
        status.classList.add('form-notice-error');
      } finally {
        button.disabled = false;
        button.textContent = getButtonText();
      }
    });
  });

  document.querySelector('[data-enable-editing]')?.addEventListener('click', () => {
    moduleSaveButtons.forEach((button) => { button.closest('[data-module-save-actions]').hidden = false; });
  });
})();
