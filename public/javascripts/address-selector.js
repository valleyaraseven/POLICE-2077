(() => {
  const initializeGeographySelector = (group) => {
  if (!group || group.dataset.geographyInitialized === 'true') return;
  group.dataset.geographyInitialized = 'true';
  if (group.dataset.geographySelector && group.dataset.geographySelector.includes('nuevo')) {
    const uniquePrefix = `contacto-adicional-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    group.dataset.geographySelector = uniquePrefix;
    group.querySelectorAll('[id]').forEach((element) => {
      element.id = element.id.replace(/contacto-adicional-nuevo/g, uniquePrefix);
    });
    group.querySelectorAll('[aria-controls]').forEach((element) => {
      element.setAttribute(
        'aria-controls',
        element.getAttribute('aria-controls').replace(/contacto-adicional-nuevo/g, uniquePrefix)
      );
    });
  }

  const stateSelect = group.querySelector('[data-geography-state]');
  const municipalitySelect = group.querySelector('[data-geography-municipality]');
  const parishSelect = group.querySelector('[data-geography-parish]');
  const stateSearch = group.querySelector('[data-geography-search="state"]');
  const municipalitySearch = group.querySelector('[data-geography-search="municipality"]');
  const parishSearch = group.querySelector('[data-geography-search="parish"]');
  const status = group.querySelector('[data-geography-status]');
  if (!stateSelect || !municipalitySelect || !parishSelect
    || !stateSearch || !municipalitySearch || !parishSearch || !status) return;

  let municipalityRequest = 0;
  let parishRequest = 0;

  const normalize = (value) => value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('es')
    .trim();

  const setStatus = (message = '') => {
    status.textContent = message;
    status.hidden = !message;
  };

  const setPlaceholder = (select, text) => {
    select.replaceChildren(new Option(text, ''));
  };

  const closeSuggestions = (input) => {
    const list = group.querySelector(`#${input.getAttribute('aria-controls')}`);
    if (!list) return;
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
  };

  const updateSuggestions = (input, select) => {
    const list = group.querySelector(`#${input.getAttribute('aria-controls')}`);
    if (!list) return [];

    list.replaceChildren();
    const search = normalize(input.value);
    const matches = [...select.options]
      .filter((option) => option.value && normalize(option.value).includes(search))
      .slice(0, 40);

    if (!matches.length && search) {
      const empty = document.createElement('div');
      empty.className = 'geography-suggestions-empty';
      empty.textContent = 'No se encontraron coincidencias.';
      empty.setAttribute('role', 'option');
      empty.setAttribute('aria-disabled', 'true');
      list.append(empty);
    } else {
      for (const option of matches) {
        const suggestion = document.createElement('button');
        suggestion.type = 'button';
        suggestion.className = 'geography-suggestion';
        suggestion.textContent = option.value;
        suggestion.setAttribute('role', 'option');
        suggestion.addEventListener('mousedown', (event) => event.preventDefault());
        suggestion.addEventListener('click', () => {
          input.value = option.value;
          select.value = option.value;
          closeSuggestions(input);
          select.dispatchEvent(new Event('change', { bubbles: true }));
        });
        list.append(suggestion);
      }
    }

    const shouldShow = Boolean(search) && !input.disabled;
    list.hidden = !shouldShow;
    input.setAttribute('aria-expanded', String(shouldShow));
    return matches;
  };

  const connectSearch = (input, select) => {
    input.addEventListener('input', () => {
      updateSuggestions(input, select);
      const selectedOption = [...select.options].find((option) => option.value
        && normalize(option.value) === normalize(input.value));
      if (selectedOption) {
        if (select.value !== selectedOption.value) {
          select.value = selectedOption.value;
          closeSuggestions(input);
          select.dispatchEvent(new Event('change', { bubbles: true }));
        }
      } else if (select.value) {
        select.value = '';
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
      if (!input.value.trim()) closeSuggestions(input);
    });

    input.addEventListener('focus', () => {
      if (input.value.trim()) updateSuggestions(input, select);
    });

    input.addEventListener('blur', () => {
      window.setTimeout(() => closeSuggestions(input), 120);
    });

    input.addEventListener('keydown', (event) => {
      const list = group.querySelector(`#${input.getAttribute('aria-controls')}`);
      const suggestions = list ? [...list.querySelectorAll('.geography-suggestion')] : [];
      if (event.key === 'ArrowDown' && suggestions.length) {
        event.preventDefault();
        suggestions[0].focus();
      } else if (event.key === 'Enter' && !select.value && suggestions.length === 1) {
        event.preventDefault();
        suggestions[0].click();
      } else if (event.key === 'Escape') {
        closeSuggestions(input);
      }
    });
  };

  connectSearch(stateSearch, stateSelect);
  connectSearch(municipalitySearch, municipalitySelect);
  connectSearch(parishSearch, parishSelect);

  const loadOptions = async (select, input, url, placeholder, selectedValue, requestNumber, currentRequest) => {
    setPlaceholder(select, 'Cargando opciones...');
    input.disabled = true;
    input.placeholder = 'Cargando opciones...';
    const response = await fetch(url);
    const result = await response.json();
    if (!response.ok || !result.success) {
      throw new Error(result.message || 'No se pudieron cargar las opciones geográficas.');
    }
    if (requestNumber !== currentRequest()) return;

    setPlaceholder(select, placeholder);
    for (const item of result.data) {
      const option = new Option(item.nombre, item.nombre);
      option.dataset.id = item.id;
      select.add(option);
    }
    if (selectedValue) {
      const option = [...select.options].find((item) => normalize(item.value) === normalize(selectedValue));
      if (option) select.value = option.value;
    }
    input.value = select.value;
    select.disabled = false;
    input.disabled = false;
    input.placeholder = placeholder.replace('Seleccionar', 'Escribe para buscar');
  };

  const loadParishes = async (selectedValue = '') => {
    parishRequest += 1;
    const requestNumber = parishRequest;
    const municipalityId = municipalitySelect.selectedOptions[0]?.dataset.id;
    setPlaceholder(parishSelect, 'Seleccionar parroquia');
    parishSelect.disabled = true;
    parishSearch.value = '';
    parishSearch.disabled = true;
    parishSearch.placeholder = 'Primero selecciona un municipio';
    if (!municipalityId) return;

    try {
      await loadOptions(
        parishSelect,
        parishSearch,
        `/api/geografia/parroquias?${new URLSearchParams({ municipioId: municipalityId })}`,
        'Seleccionar parroquia',
        selectedValue,
        requestNumber,
        () => parishRequest
      );
      if (requestNumber === parishRequest) setStatus();
    } catch (error) {
      if (requestNumber === parishRequest) setStatus(error.message);
    }
  };

  const loadMunicipalities = async (selectedMunicipality = '', selectedParish = '') => {
    municipalityRequest += 1;
    const requestNumber = municipalityRequest;
    parishRequest += 1;
    setPlaceholder(parishSelect, 'Seleccionar parroquia');
    parishSelect.disabled = true;
    parishSearch.value = '';
    parishSearch.disabled = true;
    parishSearch.placeholder = 'Primero selecciona un municipio';
    const stateId = stateSelect.selectedOptions[0]?.dataset.id;
    setPlaceholder(municipalitySelect, 'Seleccionar municipio');
    municipalitySelect.disabled = true;
    municipalitySearch.value = '';
    municipalitySearch.disabled = true;
    municipalitySearch.placeholder = 'Primero selecciona un estado';
    if (!stateId) return;

    try {
      await loadOptions(
        municipalitySelect,
        municipalitySearch,
        `/api/geografia/municipios?${new URLSearchParams({ estadoId: stateId })}`,
        'Seleccionar municipio',
        selectedMunicipality,
        requestNumber,
        () => municipalityRequest
      );
      if (requestNumber !== municipalityRequest) return;
      setStatus();
      if (municipalitySelect.value) await loadParishes(selectedParish);
    } catch (error) {
      if (requestNumber === municipalityRequest) setStatus(error.message);
    }
  };

  stateSelect.addEventListener('change', () => {
    stateSearch.value = stateSelect.value;
    municipalitySearch.dataset.selected = '';
    parishSearch.dataset.selected = '';
    loadMunicipalities();
  });

  municipalitySelect.addEventListener('change', () => {
    municipalitySearch.value = municipalitySelect.value;
    parishSearch.dataset.selected = '';
    loadParishes();
  });

  parishSelect.addEventListener('change', () => {
    parishSearch.value = parishSelect.value;
  });

  if (stateSelect.value) {
    stateSearch.value = stateSelect.value;
  }
  if (stateSelect.value) {
    loadMunicipalities(municipalitySearch.dataset.selected, parishSearch.dataset.selected);
  }
  };
  document.querySelectorAll('[data-geography-selector]').forEach(initializeGeographySelector);
  window.initializeGeographySelector = initializeGeographySelector;
})();
