import Database from 'better-sqlite3';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { documentExpiryStatus } from './documentExpiry.js';

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const databasePath = path.resolve(currentDirectory, '../../data/oficiales.db');

const completionQuery = `
  SELECT o.nombres, o.apellidos,
    p.rango AS cargo,
    p.estatus_actual,
    p.fecha_ingreso,
    p.fecha_egreso_funcion_policial,
    p.fecha_ingreso_administracion,
    p.anos_servicio_publico,
    p.anos_funcion_policial,
    p.curso_formacion,
    p.fecha_ingreso_curso_formacion,
    p.fecha_egreso_curso_formacion,
    p.tiempo_curso_formacion,
    p.anos_curso_formacion,
    p.tiempo_funcion_policial,
    CASE WHEN
      TRIM(COALESCE(o.cedula, '')) <> ''
      AND TRIM(COALESCE(o.nombres, '')) <> ''
      AND TRIM(COALESCE(o.apellidos, '')) <> ''
      AND TRIM(COALESCE(o.sexo, '')) <> ''
      AND TRIM(COALESCE(o.fecha_nacimiento, '')) <> ''
      AND TRIM(COALESCE(o.grupo_sanguineo, '')) <> ''
      AND TRIM(COALESCE(o.estado_civil, '')) <> ''
      AND TRIM(COALESCE(o.rif, '')) <> ''
      AND COALESCE(NULLIF(TRIM(o.direccion_estado), ''), NULLIF(TRIM(o.direccion), '')) IS NOT NULL
      AND COALESCE(NULLIF(TRIM(o.direccion_descripcion), ''), NULLIF(TRIM(o.direccion), '')) IS NOT NULL
      AND TRIM(COALESCE(o.correo, '')) <> ''
      AND TRIM(COALESCE(o.telefono_movil, '')) <> ''
    THEN 1 ELSE 0 END AS personal_completo,
    CASE WHEN
      TRIM(COALESCE(p.rango, '')) <> ''
      AND TRIM(COALESCE(p.estatus_actual, '')) <> ''
      AND TRIM(COALESCE(p.credencial_unica, '')) <> ''
      AND TRIM(COALESCE(p.fecha_ingreso, '')) <> ''
      AND TRIM(COALESCE(p.fecha_ingreso_administracion, '')) <> ''
    THEN 1 ELSE 0 END AS profesional_completo,
    CASE WHEN
      TRIM(COALESCE(p.nivel_academico, '')) <> ''
      AND (
        UPPER(TRIM(COALESCE(p.nivel_academico, ''))) LIKE '%BACHILLER%'
        OR (
          TRIM(COALESCE(p.grado_academico, '')) <> ''
          AND TRIM(COALESCE(p.lugar_estudio, '')) <> ''
          AND TRIM(COALESCE(p.especialidades, '')) <> ''
          AND TRIM(COALESCE(p.estatus_estudio, '')) <> ''
          AND TRIM(COALESCE(p.institucion, '')) <> ''
        )
      )
    THEN 1 ELSE 0 END AS academico_completo,
    CASE WHEN
      (SELECT COUNT(*) FROM condicion_vulnerable v WHERE v.oficial_id = o.id) > 0
      AND TRIM(COALESCE((SELECT v.area FROM condicion_vulnerable v WHERE v.oficial_id = o.id LIMIT 1), '')) <> ''
      AND TRIM(COALESCE((SELECT v.tipo_vivienda FROM condicion_vulnerable v WHERE v.oficial_id = o.id LIMIT 1), '')) <> ''
      AND TRIM(COALESCE((SELECT v.gravedad_inmueble FROM condicion_vulnerable v WHERE v.oficial_id = o.id LIMIT 1), '')) <> ''
    THEN 1 ELSE 0 END AS vulnerable_completo,
    CASE WHEN
      (SELECT COUNT(*) FROM condicion_medica m WHERE m.oficial_id = o.id) > 0
      AND (
        TRIM(COALESCE((SELECT m.patologia_medica FROM condicion_medica m WHERE m.oficial_id = o.id LIMIT 1), '')) <> ''
        OR TRIM(COALESCE((SELECT m.alergias FROM condicion_medica m WHERE m.oficial_id = o.id LIMIT 1), '')) <> ''
      )
    THEN 1 ELSE 0 END AS medico_completo,
    CASE WHEN
      (SELECT COUNT(*) FROM contacto_emergencia e WHERE e.oficial_id = o.id) > 0
      AND TRIM(COALESCE((SELECT e.nombres_apellidos_familiar FROM contacto_emergencia e WHERE e.oficial_id = o.id LIMIT 1), '')) <> ''
      AND TRIM(COALESCE((SELECT e.telefono FROM contacto_emergencia e WHERE e.oficial_id = o.id LIMIT 1), '')) <> ''
      AND TRIM(COALESCE((SELECT e.parentesco FROM contacto_emergencia e WHERE e.oficial_id = o.id LIMIT 1), '')) <> ''
    THEN 1 ELSE 0 END AS emergencia_completa
  FROM oficiales o
  LEFT JOIN datos_profesionales p ON p.oficial_id = o.id
  ORDER BY o.id
`;
const documentAlertsQuery = `
  SELECT o.id AS official_id, o.nombres, o.apellidos, p.rango AS cargo, p.estatus_actual,
    d.fecha_vencimiento
  FROM documentos_expediente d
  JOIN oficiales o ON o.id = d.oficial_id
  LEFT JOIN datos_profesionales p ON p.oficial_id = o.id
  WHERE d.fecha_vencimiento <= date('now', '+30 days')
  UNION ALL
  SELECT o.id AS official_id, o.nombres, o.apellidos, p.rango AS cargo, p.estatus_actual,
    p.comunicado_dicipol_fecha_vencimiento AS fecha_vencimiento
  FROM datos_profesionales p
  JOIN oficiales o ON o.id = p.oficial_id
  WHERE p.comunicado_dicipol_archivo IS NOT NULL
    AND (
      p.comunicado_dicipol_fecha_vencimiento IS NULL
      OR p.comunicado_dicipol_fecha_vencimiento <= date('now', '+30 days')
    )
`;
const pendingModuleLabels = [
  'Datos personales',
  'Datos profesionales',
  'Datos académicos',
  'Condición vulnerable',
  'Condición médica',
  'Contacto de emergencia'
];
const moduleCompletionColumns = [
  ['personal_completo', 'Datos personales'],
  ['profesional_completo', 'Datos profesionales'],
  ['academico_completo', 'Datos académicos'],
  ['vulnerable_completo', 'Condición vulnerable'],
  ['medico_completo', 'Condición médica'],
  ['emergencia_completa', 'Contacto de emergencia']
];
const employmentFields = [
  ['estatus_actual', 'estatus laboral'],
  ['fecha_ingreso', 'fecha de ingreso a la función policial'],
  ['fecha_egreso_funcion_policial', 'fecha de egreso de la función policial'],
  ['fecha_ingreso_administracion', 'fecha de ingreso a la administración pública'],
  ['anos_servicio_publico', 'años de servicio público'],
  ['anos_funcion_policial', 'años de función policial'],
  ['curso_formacion', 'curso de formación'],
  ['fecha_ingreso_curso_formacion', 'fecha de ingreso al curso de formación'],
  ['fecha_egreso_curso_formacion', 'fecha de egreso del curso de formación'],
  ['tiempo_curso_formacion', 'duración del curso de formación'],
  ['anos_curso_formacion', 'años del curso de formación'],
  ['tiempo_funcion_policial', 'trayectoria de función policial']
];
const alertStatuses = ['Vencido', 'Vence hoy', 'Vence pronto', 'Fecha pendiente'];

const normalizeQuery = (value) => String(value || '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLocaleLowerCase('es');

export const getAssistantOfficialContext = (message) => {
  const db = new Database(databasePath, { readonly: true, fileMustExist: true });

  try {
    const records = db.prepare(completionQuery).all().map((record) => ({
      nombre: [record.nombres, record.apellidos].filter(Boolean).join(' ').trim(),
      cargo: record.cargo || null,
      datosLaborales: Object.fromEntries(
        employmentFields
          .filter(([column]) => record[column] !== null && record[column] !== '')
          .map(([column, label]) => [label, record[column]])
      ),
      pendingModules: moduleCompletionColumns
        .filter(([column]) => !record[column])
        .map(([, label]) => label)
    }));
    const pending = records.filter((record) => record.pendingModules.length > 0);
    const pendingByModule = Object.fromEntries(
      pendingModuleLabels.map((label) => [
        label,
        pending.filter((record) => record.pendingModules.includes(label)).length
      ])
    );
    const alertRecords = db.prepare(documentAlertsQuery).all();
    const documentAlertsByOfficial = new Map();
    const documentAlertCounts = Object.fromEntries(alertStatuses.map((status) => [status, 0]));

    for (const record of alertRecords) {
      const { status } = documentExpiryStatus(record.fecha_vencimiento);
      if (!Object.hasOwn(documentAlertCounts, status)) continue;
      documentAlertCounts[status] += 1;
      const official = documentAlertsByOfficial.get(record.official_id) || {
        nombre: [record.nombres, record.apellidos].filter(Boolean).join(' ').trim(),
        cargo: record.cargo || null,
        estatusLaboral: record.estatus_actual || null,
        alertas: Object.fromEntries(alertStatuses.map((item) => [item, 0]))
      };
      official.alertas[status] += 1;
      documentAlertsByOfficial.set(record.official_id, official);
    }

    const query = normalizeQuery(message);
    const asksForNames = /\b(nombres?|quienes?|lista|listado|listar)\b/.test(query);
    const asksForPendingDetails = /\b(pendientes?|incompletos?|incompletas?|faltan|falta|faltantes?)\b/.test(query)
      || /\bquienes?\s+(?:son\s+los\s+)?(?:que\s+)?faltan\b/.test(query);
    const asksForAlerts = /\b(alertas?|vencidos?|vencidas?|vence|vencen|vencimiento|vencimientos|caducidad|documentos?)\b/.test(query);

    const context = {
      totalOficiales: records.length,
      totalExpedientesPendientes: pending.length,
      pendientesPorModulo: pendingByModule,
      alertas: {
        expedientesIncompletos: pending.length,
        totalDocumentosConAlerta: alertRecords.length,
        oficialesConAlertasDocumentales: documentAlertsByOfficial.size,
        documentosPorEstado: documentAlertCounts
      }
    };

    if (asksForAlerts) {
      context.oficialesConAlertasDocumentales = [...documentAlertsByOfficial.values()];
    }

    if (asksForPendingDetails) {
      context.expedientesPendientes = pending.map(({ nombre, cargo, datosLaborales, pendingModules }) => ({
        nombre,
        cargo,
        datosLaborales,
        modulosPendientes: pendingModules
      }));
    } else if (asksForNames) {
      context.oficiales = records.map(({ nombre, cargo, datosLaborales }) => ({
        nombre,
        cargo,
        datosLaborales
      }));
    }

    return context;
  } finally {
    db.close();
  }
};
