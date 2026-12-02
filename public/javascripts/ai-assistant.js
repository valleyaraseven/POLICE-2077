(() => {
  const widget = document.querySelector('[data-ai-assistant]');
  if (!widget) return;

  const toggle = widget.querySelector('[data-ai-assistant-toggle]');
  const card = widget.querySelector('[data-ai-assistant-card]');
  const closeButton = widget.querySelector('[data-ai-assistant-close]');
  const dragHandle = widget.querySelector('[data-ai-assistant-drag-handle]');
  const form = widget.querySelector('[data-assistant-form]');
  const input = widget.querySelector('[data-assistant-input]');
  const submit = widget.querySelector('[data-assistant-submit]');
  const messages = widget.querySelector('[data-assistant-messages]');
  const statusLabel = widget.querySelector('[data-assistant-status-label]');
  const statusIndicator = widget.querySelector('[data-assistant-status-indicator]');
  const statusMessage = widget.querySelector('[data-assistant-status]');
  if (!toggle || !card || !closeButton || !dragHandle || !form || !input || !submit
    || !messages || !statusLabel || !statusIndicator || !statusMessage) return;

  let dragState = null;
  let busy = false;
  const history = [];
  const maxHistoryMessages = 20;

  const setAssistantStatus = (state, label, message) => {
    statusLabel.textContent = label;
    statusMessage.textContent = message;
    statusIndicator.classList.toggle('is-ready', state === 'ready');
    statusIndicator.classList.toggle('is-offline', state !== 'ready');
    statusMessage.classList.toggle('is-error', state === 'offline');
    input.disabled = state !== 'ready';
    submit.disabled = state !== 'ready' || busy;
    input.placeholder = state === 'ready'
      ? 'Escribe tu consulta...'
      : 'Chat no disponible';
  };

  const addMessage = (role, text, state = '') => {
    const message = document.createElement('div');
    message.className = `ai-assistant-message ai-assistant-message-${role}`;
    if (state) message.dataset.state = state;

    if (role !== 'user') {
      const avatar = document.createElement('span');
      avatar.className = 'ai-assistant-message-avatar';
      avatar.setAttribute('aria-hidden', 'true');
      const image = document.createElement('img');
      image.src = '/images/assistant-avatar.jpg';
      image.alt = '';
      avatar.append(image);
      message.append(avatar);
    }

    const content = document.createElement('p');
    content.textContent = text;
    message.append(content);
    messages.append(message);
    messages.scrollTop = messages.scrollHeight;
    return message;
  };

  const checkAssistantStatus = async () => {
    try {
      const response = await fetch('/api/assistant/status', {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' }
      });
      const result = await response.json();

      if (response.status === 401) {
        setAssistantStatus('offline', 'Inicia sesión para continuar', result.error);
        return;
      }
      if (!response.ok) throw new Error(result.error || 'No se pudo verificar Gemini.');
      if (!result.configured) {
        setAssistantStatus(
          'offline',
          'API Gemini pendiente de configurar',
          'Configura GEMINI_API_KEY en el servidor para habilitar el chat.'
        );
        return;
      }

      setAssistantStatus(
        'ready',
        'Aquí para ayudarte',
        '¡Cuando quieras, cuéntame en qué puedo ayudarte! La conexión se verifica al enviar.'
      );
    } catch (error) {
      setAssistantStatus(
        'offline',
        'Conexión no disponible',
        error.message || 'No se pudo verificar la conexión con Gemini.'
      );
    }
  };

  const moveCardWithinViewport = (left, top) => {
    const maxLeft = Math.max(8, window.innerWidth - card.offsetWidth - 8);
    const maxTop = Math.max(8, window.innerHeight - card.offsetHeight - 8);
    card.style.left = `${Math.min(Math.max(8, left), maxLeft)}px`;
    card.style.top = `${Math.min(Math.max(8, top), maxTop)}px`;
  };

  const setOpen = (open, restoreFocus = true) => {
    card.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    if (open && !input.disabled) input.focus();
    else if (open) closeButton.focus();
    else if (restoreFocus) toggle.focus();
  };

  toggle.addEventListener('click', () => setOpen(card.hidden));
  closeButton.addEventListener('click', () => setOpen(false));

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const message = input.value.trim();
    if (!message || input.disabled || busy) return;

    addMessage('user', message);
    input.value = '';
    busy = true;
    submit.disabled = true;
    const loading = addMessage('model', 'Escribiendo...', 'loading');

    try {
      const response = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ message, history: history.slice() })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || `Error ${response.status}`);
      if (typeof result.reply !== 'string' || !result.reply.trim()) {
        throw new Error('Gemini devolvió una respuesta inválida.');
      }

      loading.remove();
      addMessage('model', result.reply);
      history.push({ role: 'user', parts: [{ text: message }] });
      history.push({ role: 'model', parts: [{ text: result.reply }] });
      if (history.length > maxHistoryMessages) {
        history.splice(0, history.length - maxHistoryMessages);
        if (history[0]?.role === 'model') history.shift();
      }
    } catch (error) {
      loading.remove();
      addMessage('error', error.message || 'No se pudo contactar con Gemini.', 'error');
    } finally {
      busy = false;
      submit.disabled = input.disabled;
      if (!input.disabled) input.focus();
    }
  });

  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      form.requestSubmit();
    }
  });

  dragHandle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || event.target.closest('[data-ai-assistant-close]')) return;

    const bounds = card.getBoundingClientRect();
    dragState = {
      pointerId: event.pointerId,
      offsetX: event.clientX - bounds.left,
      offsetY: event.clientY - bounds.top
    };
    card.style.position = 'fixed';
    card.style.right = 'auto';
    card.style.bottom = 'auto';
    moveCardWithinViewport(bounds.left, bounds.top);
    dragHandle.classList.add('is-dragging');
    dragHandle.setPointerCapture(event.pointerId);
    event.preventDefault();
  });

  dragHandle.addEventListener('pointermove', (event) => {
    if (!dragState || event.pointerId !== dragState.pointerId) return;
    moveCardWithinViewport(event.clientX - dragState.offsetX, event.clientY - dragState.offsetY);
  });

  const finishDragging = (event) => {
    if (!dragState || event.pointerId !== dragState.pointerId) return;
    dragState = null;
    dragHandle.classList.remove('is-dragging');
    if (dragHandle.hasPointerCapture(event.pointerId)) dragHandle.releasePointerCapture(event.pointerId);
  };

  dragHandle.addEventListener('pointerup', finishDragging);
  dragHandle.addEventListener('pointercancel', finishDragging);

  dragHandle.addEventListener('keydown', (event) => {
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    const bounds = card.getBoundingClientRect();
    const step = event.shiftKey ? 40 : 16;
    const left = bounds.left + (event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0);
    const top = bounds.top + (event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0);
    card.style.position = 'fixed';
    card.style.right = 'auto';
    card.style.bottom = 'auto';
    moveCardWithinViewport(left, top);
    event.preventDefault();
  });

  window.addEventListener('resize', () => {
    if (card.hidden || card.style.position !== 'fixed') return;
    const bounds = card.getBoundingClientRect();
    moveCardWithinViewport(bounds.left, bounds.top);
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !card.hidden) setOpen(false);
  });

  document.addEventListener('click', (event) => {
    if (!card.hidden && !widget.contains(event.target)) setOpen(false, false);
  });

  checkAssistantStatus();
})();
