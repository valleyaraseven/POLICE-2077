import express from 'express';
import Database from 'better-sqlite3';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { documentExpiryStatus } from '../utils/documentExpiry.js';
import { calculateCompleteYears, calculatePublicServiceYears } from '../utils/dateDuration.js';

const router = express.Router();
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const getDb = () => new Database(path.join(rootDir, 'data', 'oficiales.db'));

router.get('/:id', (req, res) => {
  const db = getDb();
  try {
    const professionalColumns = new Set(db.pragma('table_info(datos_profesionales)').map(({ name }) => name));
    for (const column of [
      'proviene_otra_institucion',
      'institucion_anterior',
      'antecedentes_institucion',
      'antecedentes_institucion_archivo',
      'antecedentes_institucion_nombre',
      'antecedentes_institucion_tipo',
      'formacion_militar_archivo',
      'formacion_militar_nombre',
      'formacion_militar_tipo',
      'anos_funcion_policial',
      'anos_curso_formacion',
      'anos_formacion_academica',
      'fecha_egreso_funcion_policial',
      'fecha_ingreso_dicipol',
      'comunicado_dicipol_archivo',
      'comunicado_dicipol_nombre',
      'comunicado_dicipol_tipo',
      'comunicado_dicipol_fecha_documento',
      'comunicado_dicipol_fecha_vencimiento',
      'fecha_ingreso_curso_formacion',
      'fecha_egreso_curso_formacion',
      'tiempo_curso_formacion_archivo',
      'tiempo_curso_formacion_nombre',
      'tiempo_curso_formacion_tipo',
      'tiempo_funcion_policial_archivo',
      'tiempo_funcion_policial_nombre',
      'tiempo_funcion_policial_tipo',
      'fecha_ingreso_academico',
      'fecha_egreso_academico',
      'titulo_formacion_archivo',
      'titulo_formacion_nombre',
      'titulo_formacion_tipo'
    ]) {
      if (!professionalColumns.has(column)) {
        db.exec(`ALTER TABLE datos_profesionales ADD COLUMN ${column} TEXT`);
      }
    }
    db.exec(`
      CREATE TABLE IF NOT EXISTS documentos_expediente (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        oficial_id INTEGER NOT NULL,
        nombre TEXT NOT NULL,
        fecha_documento TEXT NOT NULL,
        fecha_vencimiento TEXT NOT NULL,
        archivo TEXT NOT NULL UNIQUE,
        archivo_nombre TEXT NOT NULL,
        archivo_tipo TEXT NOT NULL,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (oficial_id) REFERENCES oficiales(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_documentos_expediente_oficial
        ON documentos_expediente(oficial_id);
      CREATE INDEX IF NOT EXISTS idx_documentos_expediente_vencimiento
        ON documentos_expediente(fecha_vencimiento);
      CREATE TABLE IF NOT EXISTS cursos_formacion_adicionales (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        oficial_id INTEGER NOT NULL,
        nombre TEXT NOT NULL,
        fecha_ingreso TEXT NOT NULL,
        fecha_egreso TEXT NOT NULL,
        archivo TEXT NOT NULL UNIQUE,
        archivo_nombre TEXT NOT NULL,
        archivo_tipo TEXT NOT NULL,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (oficial_id) REFERENCES oficiales(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_cursos_formacion_adicionales_oficial
        ON cursos_formacion_adicionales(oficial_id);
      CREATE TABLE IF NOT EXISTS contactos_emergencia_adicionales (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        oficial_id INTEGER NOT NULL,
        nombres_apellidos_familiar TEXT NOT NULL,
        direccion_estado TEXT,
        direccion_municipio TEXT,
        direccion_parroquia TEXT,
        direccion_descripcion TEXT NOT NULL,
        telefono TEXT NOT NULL,
        parentesco TEXT NOT NULL,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (oficial_id) REFERENCES oficiales(id) ON DELETE CASCADE
      );
    `);
    const oficial = db.prepare('SELECT * FROM oficiales WHERE id=?').get(req.params.id);
    if (!oficial) return res.redirect('/expedientes');
    const profesional = db.prepare(`
      SELECT id, oficial_id, rango, CASE estatus_actual
        WHEN 'Licencia' THEN 'Reposo'
        WHEN 'Comisión' THEN 'Comisiones'
        WHEN 'Comision' THEN 'Comisiones'
        ELSE estatus_actual
      END AS estatus_actual, desarrollo_carrera, credencial_unica, fecha_ingreso,
      proviene_otra_institucion, institucion_anterior, antecedentes_institucion,
      antecedentes_institucion_archivo, antecedentes_institucion_nombre, antecedentes_institucion_tipo,
      fecha_egreso_funcion_policial,
      fecha_ingreso_dicipol, comunicado_dicipol_archivo,
      comunicado_dicipol_nombre, comunicado_dicipol_tipo,
      comunicado_dicipol_fecha_documento, comunicado_dicipol_fecha_vencimiento,
      curso_formacion, fecha_ingreso_administracion, anos_servicio_publico,
      anos_funcion_policial, anos_curso_formacion, anos_formacion_academica,
      formacion_militar, formacion_militar_archivo, formacion_militar_nombre,
      formacion_militar_tipo,
      documentacion_ingreso, tiempo_curso_formacion,
      fecha_ingreso_curso_formacion, fecha_egreso_curso_formacion,
      tiempo_curso_formacion_archivo, tiempo_curso_formacion_nombre,
      tiempo_curso_formacion_tipo,
      tiempo_funcion_policial, tiempo_funcion_policial_archivo,
      tiempo_funcion_policial_nombre, tiempo_funcion_policial_tipo,
      nivel_academico, grado_academico, lugar_estudio,
      especialidades, estatus_estudio, segunda_carrera, centro_formacion,
      titulo_formacion, institucion, fecha_ingreso_academico, fecha_egreso_academico,
      titulo_formacion_archivo, titulo_formacion_nombre, titulo_formacion_tipo
      FROM datos_profesionales WHERE oficial_id=?
    `).get(req.params.id) || {};
    profesional.anos_servicio_publico = calculatePublicServiceYears(profesional.fecha_ingreso_administracion);
    if (profesional.anos_funcion_policial === null || profesional.anos_funcion_policial === undefined) {
      const active = String(profesional.estatus_actual || '').trim().toLocaleUpperCase('es') === 'ACTIVO';
      const today = new Date();
      const todayValue = `${today.getUTCFullYear()}-${String(today.getUTCMonth() + 1).padStart(2, '0')}-${String(today.getUTCDate()).padStart(2, '0')}`;
      profesional.anos_funcion_policial = calculateCompleteYears(
        profesional.fecha_ingreso,
        active ? todayValue : profesional.fecha_egreso_funcion_policial
      );
    }
    if (profesional.anos_curso_formacion === null || profesional.anos_curso_formacion === undefined) {
      profesional.anos_curso_formacion = calculateCompleteYears(
        profesional.fecha_ingreso_curso_formacion,
        profesional.fecha_egreso_curso_formacion,
        true
      );
    }
    if (profesional.anos_formacion_academica === null || profesional.anos_formacion_academica === undefined) {
      profesional.anos_formacion_academica = calculateCompleteYears(
        profesional.fecha_ingreso_academico,
        profesional.fecha_egreso_academico,
        true
      );
    }
    const vulnerable = db.prepare('SELECT * FROM condicion_vulnerable WHERE oficial_id=?').get(req.params.id) || {};
    const medica = db.prepare('SELECT * FROM condicion_medica WHERE oficial_id=?').get(req.params.id) || {};
    const emergencia = db.prepare('SELECT * FROM contacto_emergencia WHERE oficial_id=?').get(req.params.id) || {};
    const contactosAdicionales = db.prepare(`
      SELECT nombres_apellidos_familiar, direccion_estado, direccion_municipio,
        direccion_parroquia, direccion_descripcion, telefono, parentesco
      FROM contactos_emergencia_adicionales WHERE oficial_id=? ORDER BY id
    `).all(req.params.id);
    const cursosAdicionales = db.prepare(`
      SELECT id, oficial_id, nombre, fecha_ingreso, fecha_egreso, archivo_nombre, archivo_tipo
      FROM cursos_formacion_adicionales WHERE oficial_id=? ORDER BY fecha_ingreso, id
    `).all(req.params.id);
    const documentos = db.prepare(`
      SELECT id, oficial_id, nombre, fecha_documento, fecha_vencimiento,
        archivo, archivo_nombre, archivo_tipo
      FROM documentos_expediente WHERE oficial_id=?
      ORDER BY fecha_vencimiento, id DESC
    `).all(req.params.id).map((documento) => ({
      ...documento,
      ...documentExpiryStatus(documento.fecha_vencimiento),
      previewUrl: `/expedientes/${req.params.id}/documentos/${documento.id}`
    }));
    const comunicadoDicipol = profesional.comunicado_dicipol_archivo
      ? {
          nombre: 'Comunicado de ingreso VISIPOL',
          fecha_documento: profesional.comunicado_dicipol_fecha_documento,
          fecha_vencimiento: profesional.comunicado_dicipol_fecha_vencimiento,
          archivo_nombre: profesional.comunicado_dicipol_nombre,
          ...documentExpiryStatus(profesional.comunicado_dicipol_fecha_vencimiento),
          previewUrl: `/expedientes/${req.params.id}/comunicado-dicipol`
        }
      : null;
    const documentosConAlertas = comunicadoDicipol
      ? [comunicadoDicipol, ...documentos]
      : documentos;
    res.render('expediente-detalle-full', {
      title: 'Detalle de Oficial', oficial, profesional, vulnerable, medica, emergencia, contactosAdicionales,
      documentos, documentosConAlertas, cursosAdicionales
    });
  } finally { db.close(); }
});

export default router;
