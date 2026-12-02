(() => {
  const styleId = 'product-tour-styles';
  if (!document.getElementById(styleId)) {
    const style = document.createElement('style');
    style.id = styleId;
    style.textContent = `
      .tour-overlay { position:fixed; inset:0; z-index:1000; background:rgba(4,17,47,.34); }
      .tour-overlay[hidden] { display:none; }
      .tour-highlight { position:fixed; z-index:1001; border:3px solid #96c6a4; border-radius:12px; box-shadow:0 0 0 9999px rgba(4,17,47,.34),0 12px 30px rgba(4,17,47,.20); pointer-events:none; }
      .tour-highlight[hidden] { display:none; }
      .tour-card { position:fixed; z-index:1002; width:min(360px,calc(100vw - 32px)); overflow:hidden; border:1px solid #dfe5ec; border-radius:12px; background:#fff; box-shadow:0 18px 42px rgba(4,17,47,.28); transition:left .24s ease,top .24s ease; }
      .tour-progress { height:4px; background:#edf0f3; }
      .tour-progress span { display:block; height:100%; width:20%; background:#527b6a; transition:width .24s ease; }
      .tour-content { padding:18px 18px 12px; }
      .tour-step { display:block; margin-bottom:7px; color:#527b6a; font-size:11px; font-weight:800; text-transform:uppercase; letter-spacing:.08em; }
      .tour-content h2 { margin:0 0 7px; color:#071a43; font-size:18px; }
      .tour-content p { margin:0; color:#68758a; font-size:13px; line-height:1.55; }
      .tour-actions { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:12px 18px 18px; }
      .tour-actions > div { display:flex; gap:8px; }
      .tour-button { min-height:38px; padding:0 13px; border-radius:8px; border:1px solid #d5dde6; background:#fff; color:#344054; font:inherit; font-size:12px; font-weight:800; cursor:pointer; }
      .tour-button-primary { border-color:#527b6a; background:#96c6a4; color:#071a43; }
      .tour-button:disabled { opacity:.45; cursor:not-allowed; }
      body.tour-active { overflow:hidden; }
      .tour-guide-button { width:44px; height:44px; display:grid; place-items:center; border:1px solid #d5dde6; border-radius:50%; background:#fff; color:#0b2571; cursor:pointer; box-shadow:0 5px 14px rgba(7,26,67,.08); }
      .tour-guide-button img { width:26px; height:26px; filter:brightness(0) saturate(100%) invert(12%) sepia(35%) saturate(1850%) hue-rotate(193deg); }
      .tour-guide-button:hover { background:#edf7f0; border-color:#527b6a; }
      .tour-guide-button:focus-visible { outline:3px solid rgba(150,198,164,.35); outline-offset:2px; }
    `;
    document.head.append(style);
  }

  const existingOverlay = document.querySelector('[data-tour-overlay]');
  const existingHighlight = document.querySelector('[data-tour-highlight]');
  const existingCard = document.querySelector('[data-tour-card]');

  let overlay = existingOverlay;
  let highlight = existingHighlight;
  let card = existingCard;

  if (!overlay) {
    overlay = document.createElement('div');
    overlay.className = 'tour-overlay';
    overlay.dataset.tourOverlay = '';
    overlay.hidden = true;
    overlay.innerHTML = `
      <div class="tour-highlight" data-tour-highlight hidden></div>
      <aside class="tour-card" data-tour-card role="dialog" aria-modal="true" aria-labelledby="tour-title">
        <div class="tour-progress"><span data-tour-progress></span></div>
        <div class="tour-content">
          <span class="tour-step" data-tour-step>1 de 1</span>
          <h2 id="tour-title" data-tour-title>Guía del sistema</h2>
          <p data-tour-description>Conoce las funciones principales.</p>
        </div>
        <div class="tour-actions">
          <button type="button" class="tour-button" data-tour-skip>Salir</button>
          <div>
            <button type="button" class="tour-button" data-tour-prev>Anterior</button>
            <button type="button" class="tour-button tour-button-primary" data-tour-next>Siguiente</button>
          </div>
        </div>
      </aside>`;
    document.body.append(overlay);
    highlight = overlay.querySelector('[data-tour-highlight]');
    card = overlay.querySelector('[data-tour-card]');
  }

  const paths = {
    dashboard: [
      { selector: '.welcome-panel', title: 'Resumen principal', description: 'Aquí aparece el resumen institucional y el estado general del sistema.' },
      { selector: '.stats-grid', title: 'Indicadores', description: 'Consulta oficiales registrados, activos y fuera de activo.' },
      { selector: '.topbar-actions .btn-primary', title: 'Registrar oficial', description: 'Inicia un nuevo expediente desde los módulos del formulario.' },
      { selector: '.notification-widget', title: 'Notificaciones', description: 'Abre los registros incompletos que requieren atención.' },
      { selector: '.quick-panel', title: 'Acciones rápidas', description: 'Accede de forma directa a registrar, consultar y administrar.' }
    ],
    registrar: [
      { selector: '.module-tabs', title: 'Módulos del registro', description: 'Navega entre datos personales, profesionales, académicos, vulnerables, médicos y emergencia.' },
      { selector: '[data-module="personal"]', title: 'Datos personales', description: 'Completa identificación, ubicación, contacto y características del funcionario.' },
      { selector: '[data-module="profesional"]', title: 'Datos profesionales', description: 'Registra rango, estatus, ingreso y trayectoria policial.' },
      { selector: '[data-module="academico"]', title: 'Datos académicos', description: 'Incluye formación, títulos, instituciones y carreras adicionales.' },
      { selector: '[data-module="emergencia"]', title: 'Contacto de emergencia', description: 'Define una persona principal y contactos adicionales si los necesitas.' },
      { selector: '.form-actions', title: 'Guardar expediente', description: 'Revisa todos los módulos y guarda el registro desde aquí.' }
    ],
    administrar: [
      { selector: '.data-heading h1', title: 'Administrar datos', description: 'Aquí consultas y administras los expedientes de oficiales.' },
      { selector: '.inactive-filter-list', title: 'Filtros de estado', description: 'Filtra oficiales por todos, activos, reposo, vacaciones o comisiones.' },
      { selector: '[data-admin-results], .officer-grid', title: 'Lista de oficiales', description: 'Cada tarjeta permite entrar a la información completa del oficial.' },
      { selector: '.pending-register-action', title: 'Registros incompletos', description: 'Abre una vista separada con los expedientes que necesitan terminarse.' }
    ],
    editar: [
      { selector: '.module-tabs', title: 'Módulos editables', description: 'Cambia entre las secciones sin perder la misma estructura del registro.' },
      { selector: '[data-enable-editing], [data-save-changes]', title: 'Modo lectura y edición', description: 'Consulta los datos primero; al habilitar edición puedes modificar y guardar.' }
    ],
    expediente: [
      { selector: '.profile-header', title: 'Datos del oficial', description: 'Identifica al funcionario y accede al botón de edición.' },
      { selector: '.expediente-card', title: 'Expedientes', description: 'Revisa documentos adjuntos y estados de vencimiento.' },
      { selector: '.detail-grid', title: 'Información completa', description: 'Los datos se presentan en tarjetas separadas por módulo.' }
    ],
    expedientes: [
      { selector: '.data-heading', title: 'Consulta de expedientes', description: 'Aquí puedes crear un nuevo oficial o revisar el listado general.' },
      { selector: '.search-panel', title: 'Buscar oficiales', description: 'Introduce cédula, nombre o apellido para encontrar un expediente.' },
      { selector: '.officer-table-wrap', title: 'Resultados', description: 'Cada fila muestra oficial, rango, estado y alertas de documentos.' },
      { selector: '.row-action', title: 'Abrir expediente', description: 'Presiona la flecha para ver toda la información del oficial.' }
    ],
    activos: [
      { selector: '.data-heading', title: 'Oficiales activos', description: 'Esta vista muestra únicamente funcionarios disponibles para el servicio.' },
      { selector: '.officer-table-wrap', title: 'Listado activo', description: 'Consulta rango, estado y accede al expediente de cada oficial.' }
    ],
    inactivos: [
      { selector: '.data-heading', title: 'Oficiales fuera de activo', description: 'Consulta funcionarios en reposo, vacaciones o comisiones.' },
      { selector: '.inactive-filter-list', title: 'Filtros por estado', description: 'Cambia rápidamente entre todos, reposo, vacaciones y comisiones.' },
      { selector: '.officer-table-wrap', title: 'Listado filtrado', description: 'Los resultados muestran solo el estado seleccionado.' }
    ],
    pendientes: [
      { selector: '.data-heading', title: 'Registros incompletos', description: 'Esta vista reúne expedientes que todavía necesitan información.' },
      { selector: '.officer-grid', title: 'Tarjetas pendientes', description: 'Cada tarjeta indica los módulos que faltan completar.' },
      { selector: '.pending-modules', title: 'Módulos faltantes', description: 'Usa Completar registro para continuar el expediente desde su edición.' }
    ]
  };

  const pathname = window.location.pathname;
  let steps;
  if (pathname === '/' || pathname === '/dashboard') steps = paths.dashboard;
  else if (pathname === '/registrar') steps = paths.registrar;
  else if (pathname === '/administrar/pendientes') steps = paths.pendientes;
  else if (pathname === '/expedientes/activos') steps = paths.activos;
  else if (pathname === '/expedientes/inactivos') steps = paths.inactivos;
  else if (pathname === '/expedientes') steps = paths.expedientes;
  else if (pathname.startsWith('/administrar/')) steps = paths.editar;
  else if (pathname === '/administrar') steps = paths.administrar;
  else if (pathname.startsWith('/expedientes/')) steps = paths.expediente;
  else steps = paths.dashboard;

  let current = 0;
  const stepLabel = overlay.querySelector('[data-tour-step]');
  const title = overlay.querySelector('[data-tour-title]');
  const description = overlay.querySelector('[data-tour-description]');
  const progress = overlay.querySelector('[data-tour-progress]');
  const prev = overlay.querySelector('[data-tour-prev]');
  const next = overlay.querySelector('[data-tour-next]');
  let positionFrame;

  const closeTour = () => {
    cancelAnimationFrame(positionFrame);
    overlay.hidden = true;
    highlight.hidden = true;
    document.body.classList.remove('tour-active');
  };

  const positionCard = (rect) => {
    const cardRect = card.getBoundingClientRect();
    const margin = 16;
    let left = rect.left;
    left = Math.max(margin, Math.min(left, window.innerWidth - cardRect.width - margin));
    let top = rect.bottom + 14;
    if (top + cardRect.height > window.innerHeight - margin) {
      top = rect.top - cardRect.height - 14;
    }
    top = Math.max(margin, Math.min(top, window.innerHeight - cardRect.height - margin));
    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
  };

  const showStep = () => {
    cancelAnimationFrame(positionFrame);
    const step = steps[current];
    const target = [...document.querySelectorAll(step.selector)]
      .find((element) => !element.hidden && element.getClientRects().length)
      || document.querySelector(step.selector);
    if (!target || target.hidden || !target.getClientRects().length) {
      if (current < steps.length - 1) current += 1;
      else closeTour();
      showStep();
      return;
    }

    target.scrollIntoView({ behavior: 'instant', block: 'center' });
    const moduleName = target.closest('.form-module')?.dataset.module || target.dataset?.module;
    if (pathname === '/registrar' && moduleName) {
      document.querySelectorAll('.module-tab').forEach((tab) => {
        tab.classList.toggle('active', tab.dataset.module === moduleName);
      });
      document.querySelectorAll('.form-module').forEach((module) => {
        module.classList.toggle('active', module.dataset.module === moduleName);
      });
    }

    positionFrame = window.requestAnimationFrame(() => {
      if (overlay.hidden || steps[current] !== step) return;
      const rect = target.getBoundingClientRect();
      highlight.hidden = false;
      highlight.style.left = `${rect.left - 8}px`;
      highlight.style.top = `${rect.top - 8}px`;
      highlight.style.width = `${rect.width + 16}px`;
      highlight.style.height = `${rect.height + 16}px`;
      positionCard(rect);
    });

    stepLabel.textContent = `${current + 1} de ${steps.length}`;
    title.textContent = step.title;
    description.textContent = step.description;
    progress.style.width = `${((current + 1) / steps.length) * 100}%`;
    prev.disabled = current === 0;
    next.textContent = current === steps.length - 1 ? 'Finalizar' : 'Siguiente';
  };

  const openTour = () => {
    current = 0;
    overlay.hidden = false;
    document.body.classList.add('tour-active');
    showStep();
  };

  document.querySelectorAll('[data-open-guide], .guide-button').forEach((button) => {
    button.addEventListener('click', openTour);
  });
  overlay.querySelector('[data-tour-skip]')?.addEventListener('click', closeTour);
  prev?.addEventListener('click', () => {
    if (current > 0) { current -= 1; showStep(); }
  });
  next?.addEventListener('click', () => {
    if (current < steps.length - 1) {
      current += 1;
      showStep();
    }
    else closeTour();
  });
  window.addEventListener('resize', () => {
    if (!overlay.hidden) showStep();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !overlay.hidden) closeTour();
  });
})();
