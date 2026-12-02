(() => {
  const form = document.querySelector('[data-official-form]');
  if (!form) return;

  const toggle = form.querySelector('[data-additional-emergency-toggle]');
  const fields = form.querySelector('[data-additional-emergency-fields]');
  const list = form.querySelector('[data-additional-emergency-list]');
  const template = form.querySelector('template[data-additional-emergency-template]');
  const addButton = form.querySelector('[data-additional-emergency-add]');
  if (!toggle || !fields || !list || !template || !addButton) return;

  const updateContactFields = (contactCard, enabled) => {
    contactCard.querySelectorAll('[data-emergency-contact-field-container]').forEach((container) => {
      container.inert = !enabled;
    });
    contactCard.querySelectorAll('[data-emergency-contact-field]').forEach((field) => {
      field.disabled = !enabled;
      field.required = enabled && field.hasAttribute('data-emergency-contact-required');
    });
    contactCard.querySelectorAll('[data-emergency-contact-field-container] input, [data-emergency-contact-field-container] select')
      .forEach((field) => {
        if (!field.hasAttribute('data-emergency-contact-original-disabled')) {
          field.dataset.emergencyContactOriginalDisabled = String(field.disabled);
        }
        field.disabled = !enabled || field.dataset.emergencyContactOriginalDisabled === 'true';
      });
  };

  const addContactCard = () => {
    const card = template.content.firstElementChild?.cloneNode(true);
    if (!card) return;
    updateContactFields(card, true);
    list.append(card);
    const geographySelector = card.querySelector('[data-geography-selector]');
    if (geographySelector) {
      window.initializeGeographySelector?.(geographySelector);
    }
    card.querySelectorAll('[data-operator-selector]').forEach((operatorSelector) => {
      window.initializeOperatorSelector?.(operatorSelector);
    });
  };

  const updateContacts = () => {
    const enabled = toggle.value === 'si';
    fields.hidden = !enabled;
    list.querySelectorAll('[data-emergency-contact-card]').forEach((card) => {
      updateContactFields(card, enabled);
    });
    if (enabled && !list.children.length) addContactCard();
  };

  toggle.addEventListener('change', updateContacts);
  list.addEventListener('click', (event) => {
    const removeButton = event.target instanceof Element
      ? event.target.closest('[data-emergency-contact-remove]')
      : null;
    removeButton?.closest('[data-emergency-contact-card]')?.remove();
  });
  addButton.addEventListener('click', () => {
    if (toggle.value !== 'si') {
      toggle.value = 'si';
      updateContacts();
      return;
    }
    addContactCard();
  });
  form.addEventListener('reset', () => {
    window.setTimeout(updateContacts);
  });
  updateContacts();
})();
