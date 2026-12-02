(() => {
  const dialog = document.querySelector('[data-document-preview-dialog]');
  if (!dialog) return;

  const title = dialog.querySelector('[data-preview-title]');
  const stage = dialog.querySelector('[data-preview-stage]');
  const zoomControls = dialog.querySelector('[data-preview-zoom-controls]');
  const zoomValue = dialog.querySelector('[data-preview-zoom-value]');
  const previewTypesByExtension = {
    pdf: 'application/pdf',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    gif: 'image/gif',
    webp: 'image/webp',
    bmp: 'image/bmp',
    avif: 'image/avif',
    mp3: 'audio/mpeg',
    m4a: 'audio/mp4',
    aac: 'audio/aac',
    wav: 'audio/wav',
    flac: 'audio/flac',
    ogg: 'audio/ogg',
    oga: 'audio/ogg',
    mp4: 'video/mp4',
    m4v: 'video/mp4',
    mov: 'video/quicktime',
    webm: 'video/webm',
    ogv: 'video/ogg',
    avi: 'video/x-msvideo',
    mkv: 'video/x-matroska',
    mpg: 'video/mpeg',
    mpeg: 'video/mpeg',
    '3gp': 'video/3gpp'
  };
  let zoom = 1;
  let zoomTarget = null;

  const setZoom = (value) => {
    zoom = Math.min(4, Math.max(0.5, value));
    zoomValue.textContent = `${Math.round(zoom * 100)}%`;
    if (!zoomTarget) return;

    if (zoomTarget instanceof HTMLIFrameElement) {
      zoomTarget.style.transform = `scale(${zoom})`;
      zoomTarget.style.transformOrigin = 'top left';
    } else {
      zoomTarget.style.transform = `scale(${zoom})`;
    }
  };

  const showError = (message) => {
    const notice = document.createElement('p');
    notice.className = 'document-preview-error';
    notice.textContent = message;
    stage.replaceChildren(notice);
    zoomControls.hidden = true;
  };

  document.addEventListener('click', (event) => {
    const link = event.target.closest('a[data-document-preview]');
    if (!link || event.defaultPrevented || event.button !== 0
      || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

    event.preventDefault();
    title.textContent = link.dataset.previewName || link.textContent.trim() || 'Vista previa del archivo';
    stage.replaceChildren();
    stage.classList.remove('document-preview-stage-pdf');
    zoomTarget = null;
    zoom = 1;
    zoomControls.hidden = true;
    dialog.showModal();

    const storedMimeType = String(link.dataset.previewType || '').split(';')[0].toLowerCase();
    const extension = title.textContent.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase();
    const mimeType = /^(application\/pdf|image\/|audio\/|video\/)/.test(storedMimeType)
      ? storedMimeType
      : previewTypesByExtension[extension] || '';
    let viewer;
    if (mimeType.startsWith('image/')) {
      viewer = document.createElement('img');
      viewer.alt = title.textContent;
      viewer.className = 'document-preview-image';
      viewer.addEventListener('error', () => showError('No se pudo cargar esta imagen desde el expediente.'));
    } else if (mimeType === 'application/pdf') {
      viewer = document.createElement('iframe');
      viewer.title = `Vista previa: ${title.textContent}`;
      viewer.className = 'document-preview-frame';
      viewer.setAttribute('referrerpolicy', 'no-referrer');
      viewer.addEventListener('load', () => {
        if (viewer.contentWindow.location.pathname === '/login') {
          showError('No se pudo abrir el archivo. Verifica que tu sesión siga activa.');
        }
      });
    } else if (mimeType.startsWith('video/')) {
      viewer = document.createElement('video');
      viewer.controls = true;
      viewer.preload = 'metadata';
      viewer.setAttribute('controlslist', 'nodownload');
      viewer.setAttribute('disablepictureinpicture', '');
      viewer.className = 'document-preview-media';
      viewer.addEventListener('error', () => showError('No se pudo reproducir este video en el navegador.'));
    } else if (mimeType.startsWith('audio/')) {
      viewer = document.createElement('audio');
      viewer.controls = true;
      viewer.preload = 'metadata';
      viewer.setAttribute('controlslist', 'nodownload');
      viewer.className = 'document-preview-audio';
      viewer.addEventListener('error', () => showError('No se pudo reproducir este audio en el navegador.'));
    } else {
      showError('No se reconoce el tipo del archivo. Vuelve a cargar la página e inténtalo de nuevo.');
      return;
    }

    viewer.src = link.href;
    zoomTarget = (viewer instanceof HTMLImageElement || viewer instanceof HTMLIFrameElement)
      ? viewer : null;
    stage.classList.toggle('document-preview-stage-pdf', viewer instanceof HTMLIFrameElement);
    zoomControls.hidden = !zoomTarget;
    stage.replaceChildren(viewer);
    setZoom(1);
  });

  dialog.querySelector('[data-preview-close]').addEventListener('click', () => dialog.close());
  dialog.querySelector('[data-preview-zoom-in]').addEventListener('click', () => setZoom(zoom + 0.25));
  dialog.querySelector('[data-preview-zoom-out]').addEventListener('click', () => setZoom(zoom - 0.25));
  dialog.querySelector('[data-preview-zoom-reset]').addEventListener('click', () => setZoom(1));
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => {
    stage.replaceChildren();
    stage.classList.remove('document-preview-stage-pdf');
    zoomTarget = null;
  });
})();
