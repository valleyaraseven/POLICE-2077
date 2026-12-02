// ============================================================
// app.js — Configuración de Express
// Solo configura middlewares y rutas. NO arranca el servidor.
// El servidor se inicia en server.js para facilitar testing.
// ============================================================

import express from 'express';
import morgan from 'morgan';
import { existsSync } from 'node:fs';
import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'path';
import crypto from 'node:crypto';
import session from 'express-session';
import multer from 'multer';
import { fileURLToPath } from 'url';
import router from './routes/index.js';
import oficialDetalleRoutes from './routes/oficialDetalleRoutes.js';
import assistantRoutes from './routes/assistantRoutes.js';
import { notFound } from './middlewares/notFound.js';
import { errorHandler } from './middlewares/errorHandler.js';
import { documentExpiryStatus } from './utils/documentExpiry.js';
import { calculateCompleteYears, calculatePublicServiceYears } from './utils/dateDuration.js';
import { getPendingModuleLabels } from './utils/officialCompletion.js';
import Database from 'better-sqlite3';
import { NODE_ENV, SESSION_SECRET } from './config/env.js';

const app = express();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const sqlitePath = path.join(rootDir, 'data', 'oficiales.db');
const geographyPath = path.join(rootDir, 'data', 'geografia.db');
const dicipolUploadDirectory = path.join(rootDir, 'data', 'private', 'dicipol');
const documentUploadDirectory = path.join(rootDir, 'data', 'private', 'expedientes');
const carnetUploadDirectory = path.join(rootDir, 'data', 'private', 'carnet-patria');
const birthCertificateUploadDirectory = path.join(rootDir, 'data', 'private', 'partidas-nacimiento');
const militaryTrainingUploadDirectory = path.join(rootDir, 'data', 'private', 'formacion-militar');
const careerHistoryUploadDirectory = path.join(rootDir, 'data', 'private', 'trayectoria-policial');
const academicUploadDirectory = path.join(rootDir, 'data', 'private', 'formacion-academica');
let officialSchemaReady = false;
const allowedDicipolFiles = new Map([
  ['application/pdf', ['.pdf']],
  ['image/jpeg', ['.jpg', '.jpeg']],
  ['image/png', ['.png']],
  ['image/gif', ['.gif']],
  ['image/webp', ['.webp']],
  ['image/bmp', ['.bmp']],
  ['image/avif', ['.avif']],
  ['audio/mpeg', ['.mp3']],
  ['audio/mp4', ['.m4a']],
  ['audio/aac', ['.aac']],
  ['audio/wav', ['.wav']],
  ['audio/flac', ['.flac']],
  ['audio/ogg', ['.ogg', '.oga']],
  ['audio/webm', ['.webm']],
  ['video/mp4', ['.mp4', '.m4v']],
  ['video/webm', ['.webm']],
  ['video/ogg', ['.ogv']],
  ['video/x-msvideo', ['.avi']],
  ['video/x-matroska', ['.mkv']],
  ['video/mpeg', ['.mpeg', '.mpg']],
  ['video/3gpp', ['.3gp']],
  ['video/quicktime', ['.mov']]
]);
const allowedPrivateFileExtensions = new Set(
  [...allowedDicipolFiles.values()].flat()
);
const isAllowedPrivateFilename = (filename) => typeof filename === 'string'
  && /^[0-9a-f-]+\.[a-z0-9]+$/i.test(filename)
  && allowedPrivateFileExtensions.has(path.extname(filename).toLowerCase());
const getPrivateFileMimeType = (filename, storedMimeType) => {
  const extension = path.extname(filename || '').toLowerCase();
  if (allowedDicipolFiles.get(storedMimeType)?.includes(extension)) return storedMimeType;
  for (const [mimeType, extensions] of allowedDicipolFiles) {
    if (extensions.includes(extension)) return mimeType;
  }
  return null;
};
const sendPrivateFileInline = (res, next, filePath, filename, storedMimeType) => {
  const mimeType = getPrivateFileMimeType(filename, storedMimeType);
  if (!mimeType) return res.status(415).send('El formato del archivo no permite vista previa.');
  res.set({
    'Cache-Control': 'private, no-store',
    'Content-Disposition': 'inline',
    'Content-Type': mimeType,
    'X-Content-Type-Options': 'nosniff'
  });
  res.sendFile(filePath, (error) => {
    if (error && !res.headersSent) next(error);
  });
};
const dicipolUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 19 },
  fileFilter: (req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    const isDicipolFile = file.fieldname === 'comunicado_dicipol'
      && allowedDicipolFiles.get(file.mimetype)?.includes(extension);
    const isCarnetImage = ['carnet_patria_frente', 'carnet_patria_reverso'].includes(file.fieldname)
      && ['image/jpeg', 'image/png'].includes(file.mimetype)
      && (file.mimetype === 'image/jpeg' ? ['.jpg', '.jpeg'] : ['.png']).includes(extension);
    const isBirthCertificateFile = file.fieldname === 'partida_nacimiento_archivo'
      && allowedDicipolFiles.get(file.mimetype)?.includes(extension);
    const isMilitaryTrainingFile = file.fieldname === 'formacion_militar_archivo'
      && allowedDicipolFiles.get(file.mimetype)?.includes(extension);
    const isCareerHistoryPdf = [
      'tiempo_funcion_policial_archivo',
      'tiempo_curso_formacion_archivo'
    ].includes(file.fieldname) && file.mimetype === 'application/pdf' && extension === '.pdf';
    const isPreviousInstitutionEvidence = file.fieldname === 'antecedentes_institucion_archivo'
      && ['application/pdf', 'image/jpeg', 'image/png'].includes(file.mimetype)
      && (file.mimetype === 'application/pdf' ? extension === '.pdf'
        : file.mimetype === 'image/jpeg' ? ['.jpg', '.jpeg'].includes(extension) : extension === '.png');
    const isAdditionalTrainingPdf = file.fieldname === 'curso_adicional_archivo'
      && file.mimetype === 'application/pdf' && extension === '.pdf';
    const isAcademicTitlePdf = file.fieldname === 'titulo_formacion_archivo'
      && file.mimetype === 'application/pdf' && extension === '.pdf';
    if ([
      'tiempo_funcion_policial_archivo',
      'tiempo_curso_formacion_archivo'
    ].includes(file.fieldname) && !isCareerHistoryPdf) {
      return callback(createFormError('Los respaldos de trayectoria y curso de formación deben ser archivos PDF.'));
    }
    if (['curso_adicional_archivo', 'titulo_formacion_archivo'].includes(file.fieldname)
      && !isAdditionalTrainingPdf && !isAcademicTitlePdf) {
      return callback(createFormError('Los documentos de cursos y títulos de formación deben ser archivos PDF.'));
    }
    if (file.fieldname === 'antecedentes_institucion_archivo' && !isPreviousInstitutionEvidence) {
      return callback(createFormError('El respaldo de antecedentes debe ser PDF, JPG o PNG.'));
    }
    if (!isDicipolFile && !isCarnetImage && !isBirthCertificateFile
      && !isMilitaryTrainingFile && !isCareerHistoryPdf
      && !isAdditionalTrainingPdf && !isAcademicTitlePdf && !isPreviousInstitutionEvidence) {
      return callback(createFormError('Adjunta un PDF o archivo multimedia compatible; las fotos del carnet deben ser JPG o PNG.'));
    }
    callback(null, true);
  }
});
const documentUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    if (!allowedDicipolFiles.get(file.mimetype)?.includes(extension)) {
      return callback(createFormError('Adjunta un PDF o archivo multimedia compatible.'));
    }
    callback(null, true);
  }
});

const parseDicipolUpload = (req, res, next) => {
  dicipolUpload.fields([
    { name: 'comunicado_dicipol', maxCount: 1 },
    { name: 'carnet_patria_frente', maxCount: 1 },
    { name: 'carnet_patria_reverso', maxCount: 1 },
    { name: 'partida_nacimiento_archivo', maxCount: 1 },
    { name: 'formacion_militar_archivo', maxCount: 1 },
    { name: 'tiempo_funcion_policial_archivo', maxCount: 1 },
    { name: 'tiempo_curso_formacion_archivo', maxCount: 1 },
    { name: 'antecedentes_institucion_archivo', maxCount: 1 },
    { name: 'titulo_formacion_archivo', maxCount: 1 },
    { name: 'curso_adicional_archivo', maxCount: 10 }
  ])(req, res, (error) => {
    if (!error) return next();
    if (error instanceof multer.MulterError) {
      req.dicipolUploadError = createFormError(
        error.code === 'LIMIT_FILE_SIZE'
          ? 'Cada archivo adjunto no puede superar los 10 MB.'
          : 'No se pudieron procesar los archivos adjuntos.'
      );
      return next();
    }
    if (error.status === 400) {
      req.dicipolUploadError = error;
      return next();
    }
    next(error);
  });
};

const parseDocumentUpload = (req, res, next) => {
  documentUpload.single('documento_expediente')(req, res, (error) => {
    if (!error) return next();
    if (error instanceof multer.MulterError) {
      req.documentUploadError = createFormError(
        error.code === 'LIMIT_FILE_SIZE'
          ? 'El documento no puede superar los 10 MB.'
          : 'No se pudo procesar el archivo del documento.'
      );
      return next();
    }
    if (error.status === 400) {
      req.documentUploadError = error;
      return next();
    }
    next(error);
  });
};

const validateUploadFile = (file, label) => {
  if (!file) return null;
  const extension = path.extname(file.originalname).toLowerCase();
  const startsWith = (...bytes) => file.buffer.subarray(0, bytes.length).equals(Buffer.from(bytes));
  const isIsoMedia = file.buffer.length >= 12 && file.buffer.toString('ascii', 4, 8) === 'ftyp';
  const isRiff = startsWith(0x52, 0x49, 0x46, 0x46);
  const isWebmContainer = startsWith(0x1a, 0x45, 0xdf, 0xa3);
  const signatureValidators = new Map([
    ['application/pdf', () => file.buffer.subarray(0, 5).toString() === '%PDF-'],
    ['image/png', () => startsWith(137, 80, 78, 71, 13, 10, 26, 10)],
    ['image/jpeg', () => startsWith(0xff, 0xd8, 0xff)],
    ['image/gif', () => ['GIF87a', 'GIF89a'].includes(file.buffer.toString('ascii', 0, 6))],
    ['image/webp', () => isRiff && file.buffer.toString('ascii', 8, 12) === 'WEBP'],
    ['image/bmp', () => startsWith(0x42, 0x4d)],
    ['image/avif', () => isIsoMedia && ['avif', 'avis'].includes(file.buffer.toString('ascii', 8, 12))],
    ['audio/wav', () => isRiff && file.buffer.toString('ascii', 8, 12) === 'WAVE'],
    ['audio/flac', () => file.buffer.toString('ascii', 0, 4) === 'fLaC'],
    ['audio/ogg', () => file.buffer.toString('ascii', 0, 4) === 'OggS'],
    ['video/ogg', () => file.buffer.toString('ascii', 0, 4) === 'OggS'],
    ['audio/webm', () => isWebmContainer],
    ['video/webm', () => isWebmContainer],
    ['video/x-matroska', () => isWebmContainer],
    ['video/x-msvideo', () => isRiff && file.buffer.toString('ascii', 8, 12) === 'AVI '],
    ['video/mpeg', () => startsWith(0, 0, 1)],
    ['video/3gpp', () => isIsoMedia],
    ['audio/aac', () => file.buffer.length > 1 && file.buffer[0] === 0xff && (file.buffer[1] & 0xf6) === 0xf0],
    ['audio/mpeg', () => file.buffer.toString('ascii', 0, 3) === 'ID3'
      || (file.buffer.length > 1 && file.buffer[0] === 0xff && (file.buffer[1] & 0xe0) === 0xe0)],
    ['audio/mp4', () => isIsoMedia],
    ['video/mp4', () => isIsoMedia],
    ['video/quicktime', () => isIsoMedia]
  ]);
  const validSignature = signatureValidators.get(file.mimetype)?.() || false;
  if (!validSignature) throw createFormError(`El archivo ${label} no coincide con su formato.`);
  return {
    filename: `${crypto.randomUUID()}${extension}`,
    originalName: (file.originalname.split(/[\\/]/).pop() || '')
      .replace(/[\u0000-\u001f\u007f/:*?"<>|]/g, '_').slice(0, 180) || `documento${extension}`,
    mimetype: file.mimetype,
    buffer: file.buffer
  };
};

const validateDicipolFile = (file) => validateUploadFile(file, 'del comunicado');
const validateExpedienteFile = (file) => validateUploadFile(file, 'del documento');
const validateBirthCertificateFile = (file) => validateUploadFile(file, 'de la partida de nacimiento');
const validateMilitaryTrainingFile = (file) => validateUploadFile(file, 'de formación militar');
const validateCareerHistoryPdf = (file, label) => {
  const document = validateUploadFile(file, label);
  if (document && document.mimetype !== 'application/pdf') {
    throw createFormError(`El archivo ${label} debe ser PDF.`);
  }
  return document;
};
const validatePreviousInstitutionEvidence = (file) => {
  const document = validateUploadFile(file, 'de antecedentes de la institución anterior');
  if (document && !['application/pdf', 'image/jpeg', 'image/png'].includes(document.mimetype)) {
    throw createFormError('El respaldo de antecedentes debe ser PDF, JPG o PNG.');
  }
  return document;
};
const validateCarnetImage = (file, side) => {
  if (!file) return null;
  const image = validateUploadFile(file, `del ${side} del Carnet de la Patria`);
  if (!['image/jpeg', 'image/png'].includes(image.mimetype)) {
    throw createFormError(`La foto del ${side} del Carnet de la Patria debe ser JPG o PNG.`);
  }
  return image;
};

const savePrivateFile = (directory, file) => {
  mkdirSync(directory, { recursive: true });
  const destination = path.join(directory, file.filename);
  writeFileSync(destination, file.buffer, { flag: 'wx' });
  return destination;
};

const saveDicipolFile = (file) => savePrivateFile(dicipolUploadDirectory, file);
const saveExpedienteFile = (file) => savePrivateFile(documentUploadDirectory, file);
const saveCarnetFile = (file) => savePrivateFile(carnetUploadDirectory, file);
const saveBirthCertificateFile = (file) => savePrivateFile(birthCertificateUploadDirectory, file);
const saveMilitaryTrainingFile = (file) => savePrivateFile(militaryTrainingUploadDirectory, file);
const saveCareerHistoryFile = (file) => savePrivateFile(careerHistoryUploadDirectory, file);
const saveAcademicFile = (file) => savePrivateFile(academicUploadDirectory, file);

const removePrivateFile = (directory, filename) => {
  if (!isAllowedPrivateFilename(filename)) return;
  const filePath = path.join(directory, filename);
  if (!existsSync(filePath)) return;
  try {
    unlinkSync(filePath);
  } catch (error) {
    console.error('No se pudo limpiar el archivo reemplazado:', error);
  }
};
const removeDicipolFile = (filename) => removePrivateFile(dicipolUploadDirectory, filename);
const removeExpedienteFile = (filename) => removePrivateFile(documentUploadDirectory, filename);
const removeCarnetFile = (filename) => removePrivateFile(carnetUploadDirectory, filename);
const removeBirthCertificateFile = (filename) => removePrivateFile(birthCertificateUploadDirectory, filename);
const removeMilitaryTrainingFile = (filename) => removePrivateFile(militaryTrainingUploadDirectory, filename);
const removeCareerHistoryFile = (filename) => removePrivateFile(careerHistoryUploadDirectory, filename);
const removeAcademicFile = (filename) => removePrivateFile(academicUploadDirectory, filename);
const removePrivateFileForModule = (save, filename) => {
  const removeBySaver = new Map([
    [saveDicipolFile, removeDicipolFile],
    [saveCarnetFile, removeCarnetFile],
    [saveBirthCertificateFile, removeBirthCertificateFile],
    [saveMilitaryTrainingFile, removeMilitaryTrainingFile],
    [saveCareerHistoryFile, removeCareerHistoryFile],
    [saveAcademicFile, removeAcademicFile]
  ]);
  removeBySaver.get(save)?.(filename);
};

const getDocumentsForOfficer = (db, officialId) => {
  const documents = db.prepare(`
    SELECT id, nombre, fecha_documento, fecha_vencimiento,
      archivo_nombre, archivo_tipo
    FROM documentos_expediente
    WHERE oficial_id=?
    ORDER BY fecha_vencimiento, id DESC
  `).all(officialId).map((document) => ({
    ...document,
    ...documentExpiryStatus(document.fecha_vencimiento),
    previewUrl: `/expedientes/${officialId}/documentos/${document.id}`
  }));
  const dicipol = db.prepare(`
    SELECT comunicado_dicipol_archivo, comunicado_dicipol_nombre, comunicado_dicipol_tipo,
      comunicado_dicipol_fecha_documento, comunicado_dicipol_fecha_vencimiento
    FROM datos_profesionales WHERE oficial_id=?
  `).get(officialId);
  if (dicipol?.comunicado_dicipol_archivo) {
    documents.unshift({
      nombre: 'Comunicado de ingreso DICIPOL',
      fecha_documento: dicipol.comunicado_dicipol_fecha_documento,
      fecha_vencimiento: dicipol.comunicado_dicipol_fecha_vencimiento,
      archivo_nombre: dicipol.comunicado_dicipol_nombre,
      archivo_tipo: dicipol.comunicado_dicipol_tipo,
      ...documentExpiryStatus(dicipol.comunicado_dicipol_fecha_vencimiento),
      previewUrl: `/expedientes/${officialId}/comunicado-dicipol`
    });
  }
  return documents;
};

const getGeographyDatabase = () => {
  if (!existsSync(geographyPath)) {
    throw new Error('No existe el catálogo geográfico. Ejecuta npm run db:geo para inicializarlo.');
  }
  const db = new Database(geographyPath, { readonly: true });
  db.pragma('foreign_keys = ON');
  return db;
};

const getGeographyStates = () => {
  const db = getGeographyDatabase();
  try {
    return db.prepare('SELECT id, nombre FROM estados ORDER BY nombre COLLATE NOCASE').all();
  } finally {
    db.close();
  }
};

const geographyFields = [
  { prefix: 'direccion', label: 'La dirección de residencia' },
  { prefix: 'nacimiento', label: 'El lugar de nacimiento' },
  { prefix: 'centro_votacion', label: 'La dirección del centro de votación' },
  { prefix: 'contacto', label: 'La dirección del contacto de emergencia' }
];

const validateGeographySelection = (data, { prefix, label }) => {
  const stateName = String(data[`${prefix}_estado`] || '').trim();
  const municipalityName = String(data[`${prefix}_municipio`] || '').trim();
  const parishName = String(data[`${prefix}_parroquia`] || '').trim();
  if (!stateName && !municipalityName && !parishName) return;
  const db = getGeographyDatabase();
  try {
    const state = stateName
      ? db.prepare('SELECT id, nombre FROM estados').all()
        .find((item) => item.nombre.toLocaleUpperCase('es') === stateName.toLocaleUpperCase('es'))
      : null;
    if (!state) throw createFormError(`${label}: selecciona un estado válido de la lista.`);
    if (!municipalityName && parishName) {
      throw createFormError(`${label}: selecciona un municipio antes de la parroquia.`);
    }

    const municipality = municipalityName
      ? db.prepare('SELECT id, nombre FROM municipios WHERE estado_id = ?').all(state.id)
        .find((item) => item.nombre.toLocaleUpperCase('es') === municipalityName.toLocaleUpperCase('es'))
      : null;
    if (municipalityName && !municipality) {
      throw createFormError(`${label}: el municipio no corresponde al estado seleccionado.`);
    }
    if (parishName) {
      const parish = db.prepare('SELECT nombre FROM parroquias WHERE municipio_id = ?').all(municipality.id)
        .find((item) => item.nombre.toLocaleUpperCase('es') === parishName.toLocaleUpperCase('es'));
      if (!parish) throw createFormError(`${label}: la parroquia no corresponde al municipio seleccionado.`);
    }
  } finally {
    db.close();
  }
};

const getDatabase = () => {
  const db = new Database(sqlitePath);
  db.pragma('foreign_keys = ON');
  if (!officialSchemaReady) {
    try {
      const columns = new Set(db.pragma('table_info(oficiales)').map(({ name }) => name));
      const officialColumns = [
        ['direccion_estado', 'TEXT'],
        ['direccion_municipio', 'TEXT'],
        ['direccion_parroquia', 'TEXT'],
        ['direccion_descripcion', 'TEXT'],
        ['carnet_patria_codigo', 'TEXT'],
        ['carnet_patria_serial', 'TEXT'],
        ['carnet_patria_frente_archivo', 'TEXT'],
        ['carnet_patria_frente_nombre', 'TEXT'],
        ['carnet_patria_frente_tipo', 'TEXT'],
        ['carnet_patria_reverso_archivo', 'TEXT'],
        ['carnet_patria_reverso_nombre', 'TEXT'],
        ['carnet_patria_reverso_tipo', 'TEXT'],
        ['partida_nacimiento_archivo', 'TEXT'],
        ['partida_nacimiento_nombre', 'TEXT'],
        ['partida_nacimiento_tipo', 'TEXT'],
        ['nacimiento_estado', 'TEXT'],
        ['nacimiento_municipio', 'TEXT'],
        ['nacimiento_parroquia', 'TEXT'],
        ['centro_votacion_estado', 'TEXT'],
        ['centro_votacion_municipio', 'TEXT'],
        ['centro_votacion_parroquia', 'TEXT'],
        ['centro_votacion_direccion', 'TEXT'],
        ['talla_zapato_sistema', 'TEXT']
      ];
      for (const [name, type] of officialColumns) {
        if (!columns.has(name)) db.exec(`ALTER TABLE oficiales ADD COLUMN ${name} ${type}`);
      }
      if (!columns.has('direccion_descripcion')) {
        db.exec(`
          UPDATE oficiales
          SET direccion_descripcion = direccion
          WHERE direccion_descripcion IS NULL AND direccion IS NOT NULL
        `);
      }
      const emergencyColumns = new Set(db.pragma('table_info(contacto_emergencia)').map(({ name }) => name));
      const emergencyAddressColumns = [
        ['direccion_estado', 'TEXT'],
        ['direccion_municipio', 'TEXT'],
        ['direccion_parroquia', 'TEXT'],
        ['direccion_descripcion', 'TEXT']
      ];
      for (const [name, type] of emergencyAddressColumns) {
        if (!emergencyColumns.has(name)) db.exec(`ALTER TABLE contacto_emergencia ADD COLUMN ${name} ${type}`);
      }
      if (!emergencyColumns.has('direccion_descripcion')) {
        db.exec(`
          UPDATE contacto_emergencia
          SET direccion_descripcion = direccion
          WHERE direccion_descripcion IS NULL AND direccion IS NOT NULL
        `);
      }
      const professionalColumns = new Set(db.pragma('table_info(datos_profesionales)').map(({ name }) => name));
      const careerColumns = [
        ['proviene_otra_institucion', 'TEXT'],
        ['institucion_anterior', 'TEXT'],
        ['antecedentes_institucion', 'TEXT'],
        ['antecedentes_institucion_archivo', 'TEXT'],
        ['antecedentes_institucion_nombre', 'TEXT'],
        ['antecedentes_institucion_tipo', 'TEXT'],
        ['formacion_militar_archivo', 'TEXT'],
        ['formacion_militar_nombre', 'TEXT'],
        ['formacion_militar_tipo', 'TEXT'],
        ['fecha_egreso_funcion_policial', 'TEXT'],
        ['fecha_ingreso_dicipol', 'TEXT'],
        ['comunicado_dicipol_archivo', 'TEXT'],
        ['comunicado_dicipol_nombre', 'TEXT'],
        ['comunicado_dicipol_tipo', 'TEXT'],
        ['comunicado_dicipol_fecha_documento', 'TEXT'],
        ['comunicado_dicipol_fecha_vencimiento', 'TEXT'],
        ['fecha_ingreso_curso_formacion', 'TEXT'],
        ['fecha_egreso_curso_formacion', 'TEXT'],
        ['anos_funcion_policial', 'TEXT'],
        ['anos_curso_formacion', 'TEXT'],
        ['anos_formacion_academica', 'TEXT'],
        ['anos_servicio_publico', 'TEXT'],
        ['tiempo_curso_formacion_archivo', 'TEXT'],
        ['tiempo_curso_formacion_nombre', 'TEXT'],
        ['tiempo_curso_formacion_tipo', 'TEXT'],
        ['tiempo_funcion_policial_archivo', 'TEXT'],
        ['tiempo_funcion_policial_nombre', 'TEXT'],
        ['tiempo_funcion_policial_tipo', 'TEXT'],
        ['fecha_ingreso_academico', 'TEXT'],
        ['fecha_egreso_academico', 'TEXT'],
        ['titulo_formacion_archivo', 'TEXT'],
        ['titulo_formacion_nombre', 'TEXT'],
        ['titulo_formacion_tipo', 'TEXT']
      ];
      for (const [name, type] of careerColumns) {
        if (!professionalColumns.has(name)) db.exec(`ALTER TABLE datos_profesionales ADD COLUMN ${name} ${type}`);
      }
      const vulnerableColumns = new Set(db.pragma('table_info(condicion_vulnerable)').map(({ name }) => name));
      if (vulnerableColumns.size && !vulnerableColumns.has('descripcion_condiciones_medicas_cargo')) {
        db.exec('ALTER TABLE condicion_vulnerable ADD COLUMN descripcion_condiciones_medicas_cargo TEXT');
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
        CREATE INDEX IF NOT EXISTS idx_contactos_emergencia_adicionales_oficial
          ON contactos_emergencia_adicionales(oficial_id);
      `);
      officialSchemaReady = true;
    } catch (error) {
      db.close();
      throw error;
    }
  }
  return db;
};

const hashPassword = (password) => crypto.createHash('sha256').update(password).digest('hex');
const textFields = [
  'apellidos', 'nombres', 'lugar_nacimiento', 'partida_nacimiento', 'rif',
  'carnet_patria', 'carnet_patria_codigo', 'carnet_patria_serial',
  'direccion', 'direccion_descripcion', 'telefono_movil', 'telefono_fijo',
  'centro_votacion', 'centro_votacion_direccion', 'talla_zapato', 'talla_camisa', 'talla_pantalon',
  'talla_cinturon', 'talla_gorra', 'contextura_corporal', 'contextura',
  'tipo_piel', 'color_ojos', 'tatuajes', 'cicatriz', 'rango',
  'desarrollo_carrera', 'credencial_unica', 'curso_formacion',
  'anos_servicio_publico', 'formacion_militar', 'documentacion_ingreso',
  'tiempo_curso_formacion', 'institucion_anterior', 'nivel_academico',
  'grado_academico', 'lugar_estudio', 'especialidades', 'estatus_estudio',
  'segunda_carrera', 'centro_formacion', 'titulo_formacion', 'institucion',
  'tipo_vivienda', 'gravedad_inmueble', 'resena_amenaza', 'patologia_medica',
  'alergias', 'contacto_nombre', 'contacto_direccion', 'contacto_telefono',
  'contacto_parentesco', 'tiempo_funcion_policial', 'antecedentes_institucion',
  'descripcion_condiciones_medicas_cargo', 'curso_adicional_nombre',
  'nombre_documento'
];
const letterOnlyFields = ['apellidos', 'nombres', 'contacto_nombre'];
const numericFields = [
  'edad', 'estatura', 'peso', 'talla_pantalon', 'talla_cinturon',
  'nucleos_familiares', 'personas_vivienda',
  'cantidad_hijos', 'mayores_cargo', 'personas_condicion_medica'
];
const integerFields = [
  'nucleos_familiares', 'personas_vivienda', 'cantidad_hijos',
  'mayores_cargo', 'personas_condicion_medica'
];
const housingTypes = ['PROPIA', 'ALQUILADA', 'FAMILIAR', 'CEDIDA', 'PRESTADA', 'ASIGNADA', 'OTRA'];
const mobilePhonePrefixes = ['0412', '0422', '0414', '0424', '0416', '0426'];
const officialStatuses = {
  ACTIVO: 'Activo',
  REPOSO: 'Reposo',
  VACACIONES: 'Vacaciones',
  COMISIONES: 'Comisiones',
  LICENCIA: 'Reposo',
  COMISION: 'Comisiones',
  'COMISIÓN': 'Comisiones',
  'BAJA ADMINISTRATIVA': 'Baja administrativa'
};
const fixedPhoneAreaCodes = [
  '0212', '0241', '0243', '0244', '0245', '0246', '0247', '0248', '0249',
  '0251', '0252', '0253', '0254', '0255', '0256', '0257', '0258', '0259',
  '0261', '0262', '0263', '0264', '0265', '0266', '0267', '0268',
  '0271', '0272', '0273', '0274', '0275', '0276', '0277', '0278',
  '0281', '0282', '0283', '0284', '0285', '0286', '0287', '0288', '0289'
];

const createFormError = (message) => Object.assign(new Error(message), { status: 400 });

const normalizeShoeSize = (data, existing = null) => {
  const size = String(data.talla_zapato || '').trim();
  const system = String(data.talla_zapato_sistema || '').trim().toLocaleUpperCase('es');
  if (!size && !system) {
    return { talla_zapato: null, talla_zapato_sistema: null };
  }
  if (size && !system && existing
    && size === String(existing.talla_zapato || '')
    && !existing.talla_zapato_sistema) {
    return { talla_zapato: existing.talla_zapato, talla_zapato_sistema: null };
  }
  if (!size || !['EU', 'EEUU'].includes(system)
    || !/^\d+(?:\.\d+)?$/.test(size) || Number(size) <= 0) {
    throw createFormError('Indica una talla de zapato numérica y selecciona el sistema EU o EEUU.');
  }
  return { talla_zapato: size, talla_zapato_sistema: system };
};

const normalizeShirtSize = (data, existing = null) => {
  const size = String(data.talla_camisa || '').trim().toLocaleUpperCase('es');
  const allowedSizes = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL'];
  const existingSize = String(existing?.talla_camisa || '').trim().toLocaleUpperCase('es');
  if (!size || allowedSizes.includes(size) || size === existingSize) {
    return { talla_camisa: size || null };
  }
  throw createFormError('Selecciona una talla de camisa válida: XS, S, M, L, XL, XXL o XXXL.');
};

const normalizePantsSize = (data) => {
  const size = String(data.talla_pantalon || '').trim();
  if (!size) return { talla_pantalon: null };
  if (!/^\d+(?:\.\d+)?$/.test(size) || Number(size) <= 0) {
    throw createFormError('Ingresa una talla de pantalón numérica mayor que cero.');
  }
  return { talla_pantalon: size };
};

const normalizeBeltSize = (data) => {
  const size = String(data.talla_cinturon || '').trim();
  if (!size) return { talla_cinturon: null };
  if (!/^\d+(?:\.\d+)?$/.test(size) || Number(size) <= 0) {
    throw createFormError('Ingresa una talla de cinturón numérica mayor que cero.');
  }
  return { talla_cinturon: size };
};

const normalizeHousingType = (value, existing = null) => {
  const housingType = String(value || '').trim().toLocaleUpperCase('es');
  if (!housingType) return null;
  if (housingTypes.includes(housingType)
    || housingType === String(existing || '').trim().toLocaleUpperCase('es')) {
    return housingType;
  }
  throw createFormError('Selecciona un tipo de vivienda válido.');
};

const normalizePropertySeverity = (value, existing = null) => {
  const severity = String(value || '').trim().toLocaleUpperCase('es');
  if (!severity) return null;
  if (['DETERIORADO', 'ALTO RIESGO'].includes(severity)
    || severity === String(existing || '').trim().toLocaleUpperCase('es')) {
    return severity;
  }
  throw createFormError('Selecciona una condición válida para el inmueble.');
};

const normalizeVulnerableCounts = (data) => {
  for (const [toggle, field, label] of [
    ['tiene_hijos', 'cantidad_hijos', 'hijos'],
    ['tiene_mayores_cargo', 'mayores_cargo', 'personas mayores a su cargo'],
    ['tiene_personas_condicion_medica', 'personas_condicion_medica', 'personas con condiciones médicas']
  ]) {
    if (data[toggle] === 'no') {
      data[field] = '0';
    } else if (data[toggle] === 'si') {
      if (!/^[1-9]\d*$/.test(String(data[field] || ''))) {
        throw createFormError(`Indica una cantidad válida de ${label}.`);
      }
    } else {
      throw createFormError(`Indica si tienes ${label}.`);
    }
  }
  const medicalDescription = String(data.descripcion_condiciones_medicas_cargo || '').trim();
  if (data.tiene_personas_condicion_medica === 'si' && !medicalDescription) {
    throw createFormError('Describe la condición médica de las personas a tu cargo.');
  }
  if (medicalDescription.length > 1000) {
    throw createFormError('La descripción de las condiciones médicas no puede superar los 1000 caracteres.');
  }
  data.descripcion_condiciones_medicas_cargo =
    data.tiene_personas_condicion_medica === 'si' ? medicalDescription : null;
  return data;
};

const extractAdditionalEmergencyContacts = (input) => {
  const fieldNames = [
    'contacto_adicional_nombre',
    'contacto_adicional_estado',
    'contacto_adicional_municipio',
    'contacto_adicional_parroquia',
    'contacto_adicional_direccion',
    'contacto_adicional_operadora',
    'contacto_adicional_telefono',
    'contacto_adicional_parentesco'
  ];
  const fields = Object.fromEntries(fieldNames.map((name) => {
    const value = input[`${name}[]`] ?? input[name];
    return [name, (Array.isArray(value) ? value : value === undefined ? [] : [value])
      .map((item) => String(item || '').trim())];
  }));
  const count = Math.max(0, ...Object.values(fields).map((values) => values.length));
  return Array.from({ length: count }, (_, index) => ({
    nombre: fields.contacto_adicional_nombre[index] || '',
    estado: fields.contacto_adicional_estado[index] || '',
    municipio: fields.contacto_adicional_municipio[index] || '',
    parroquia: fields.contacto_adicional_parroquia[index] || '',
    direccion: fields.contacto_adicional_direccion[index] || '',
    operadora: fields.contacto_adicional_operadora[index] || '',
    telefono: fields.contacto_adicional_telefono[index] || '',
    parentesco: fields.contacto_adicional_parentesco[index] || ''
  })).filter((contact) => Object.values(contact).some(Boolean));
};

const normalizeAdditionalEmergencyContacts = (data, contacts) => {
  if (!['si', 'no'].includes(data.contactos_adicionales_tiene)) {
    throw createFormError('Indica si deseas agregar otros contactos de emergencia.');
  }
  if (data.contactos_adicionales_tiene === 'no') return [];
  if (!contacts.length) {
    throw createFormError('Agrega al menos un contacto adicional o selecciona No.');
  }
  return contacts.map((contact, index) => {
    const number = String(contact.telefono || '').replace(/\D/g, '');
    const operator = String(contact.operadora || '').trim();
    const label = `El contacto adicional ${index + 1}`;
    if (!contact.nombre || contact.nombre.length > 120) {
      throw createFormError(`${label} debe tener nombres y apellidos (máximo 120 caracteres).`);
    }
    if ([contact.estado, contact.municipio, contact.parroquia].some((value) => value.length > 120)
      || contact.direccion.length > 300) {
      throw createFormError(`${label} tiene un dato de ubicación demasiado largo.`);
    }
    if (!contact.direccion && !contact.estado && !contact.municipio && !contact.parroquia) {
      throw createFormError(`${label} debe tener una dirección o ubicación.`);
    }
    validateGeographySelection({
      contacto_adicional_estado: contact.estado,
      contacto_adicional_municipio: contact.municipio,
      contacto_adicional_parroquia: contact.parroquia
    }, {
      prefix: 'contacto_adicional',
      label: `${label}: ubicación`
    });
    if (!mobilePhonePrefixes.includes(operator) || number.length !== 7) {
      throw createFormError(`${label} debe tener una operadora válida y un teléfono de 7 dígitos.`);
    }
    if (!contact.parentesco || contact.parentesco.length > 80) {
      throw createFormError(`${label} debe indicar el parentesco (máximo 80 caracteres).`);
    }
    return {
      ...contact,
      nombre: contact.nombre.toLocaleUpperCase('es'),
      estado: contact.estado.toLocaleUpperCase('es') || null,
      municipio: contact.municipio.toLocaleUpperCase('es') || null,
      parroquia: contact.parroquia.toLocaleUpperCase('es') || null,
      direccion: contact.direccion.toLocaleUpperCase('es'),
      telefono: `${operator}-${number}`,
      parentesco: contact.parentesco.toLocaleUpperCase('es')
    };
  });
};

const calculateAge = (birthDate) => {
  if (!birthDate) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) {
    throw createFormError('La fecha de nacimiento no es válida.');
  }

  const [year, month, day] = birthDate.split('-').map(Number);
  const parsedDate = new Date(Date.UTC(year, month - 1, day));
  if (parsedDate.getUTCFullYear() !== year
    || parsedDate.getUTCMonth() !== month - 1
    || parsedDate.getUTCDate() !== day) {
    throw createFormError('La fecha de nacimiento no es válida.');
  }
  if (year > 2050) {
    throw createFormError('El año de nacimiento no puede ser mayor que 2050.');
  }

  const today = new Date();
  if (parsedDate > new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()))) {
    throw createFormError('La fecha de nacimiento no puede ser futura.');
  }

  return today.getFullYear() - year
    - (today.getMonth() + 1 < month
      || (today.getMonth() + 1 === month && today.getDate() < day) ? 1 : 0);
};

const validateOptionalDate = (value, label, { allowFuture = false } = {}) => {
  const dateValue = String(value || '').trim();
  if (!dateValue) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateValue);
  const date = match && new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (!match || date.getUTCFullYear() !== Number(match[1])
    || date.getUTCMonth() !== Number(match[2]) - 1
    || date.getUTCDate() !== Number(match[3])) {
    throw createFormError(`La fecha de ${label} no es válida.`);
  }
  if (Number(match[1]) > 2050) {
    throw createFormError(`El año de ${label} no puede ser mayor que 2050.`);
  }
  const today = new Date();
  if (!allowFuture
    && date > new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()))) {
    throw createFormError(`La fecha de ${label} no puede ser futura.`);
  }
  return dateValue;
};

const normalizeOfficialData = (input) => {
  const data = { ...input };
  data.fecha_nacimiento = String(data.fecha_nacimiento || '').trim() || null;
  data.edad = calculateAge(data.fecha_nacimiento);
  textFields.forEach((field) => {
    if (typeof data[field] === 'string') {
      data[field] = data[field].trim().toLocaleUpperCase('es');
    }
  });
  if (typeof data.correo === 'string') {
    data.correo = data.correo.trim();
  }
  for (const field of ['apellidos', 'nombres']) {
    if (typeof data[field] === 'string') data[field] = data[field].replace(/\s+/g, ' ');
  }
  if (!data.apellidos || !data.nombres) {
    throw createFormError('Ingresa los nombres y apellidos completos del funcionario.');
  }
  for (const field of ['tiempo_funcion_policial', 'antecedentes_institucion']) {
    if (typeof data[field] === 'string') data[field] = data[field].trim() || null;
  }
  data.fecha_ingreso = validateOptionalDate(data.fecha_ingreso, 'ingreso policial');
  data.fecha_egreso_funcion_policial = validateOptionalDate(
    data.fecha_egreso_funcion_policial,
    'egreso de la función policial'
  );
  data.fecha_ingreso_curso_formacion = validateOptionalDate(
    data.fecha_ingreso_curso_formacion,
    'ingreso al curso de formación'
  );
  data.fecha_egreso_curso_formacion = validateOptionalDate(
    data.fecha_egreso_curso_formacion,
    'egreso del curso de formación'
  );
  data.fecha_ingreso_publica = validateOptionalDate(
    data.fecha_ingreso_publica,
    'ingreso a la administración pública'
  );
  data.anos_servicio_publico = calculatePublicServiceYears(data.fecha_ingreso_publica);
  data.fecha_ingreso_dicipol = validateOptionalDate(
    data.fecha_ingreso_dicipol,
    'ingreso indicado en el comunicado DICIPOL'
  );
  data.fecha_ingreso_academico = validateOptionalDate(
    data.fecha_ingreso_academico,
    'ingreso a la institución académica'
  );
  data.fecha_egreso_academico = validateOptionalDate(
    data.fecha_egreso_academico,
    'egreso de la institución académica'
  );
  data.comunicado_dicipol_fecha_documento = validateOptionalDate(
    data.comunicado_dicipol_fecha_documento,
    'emisión del comunicado DICIPOL'
  );
  data.comunicado_dicipol_fecha_vencimiento = validateOptionalDate(
    data.comunicado_dicipol_fecha_vencimiento,
    'vencimiento del comunicado DICIPOL',
    { allowFuture: true }
  );
  if (data.comunicado_dicipol_fecha_documento && data.comunicado_dicipol_fecha_vencimiento
    && data.comunicado_dicipol_fecha_vencimiento < data.comunicado_dicipol_fecha_documento) {
    throw createFormError('El vencimiento del comunicado DICIPOL no puede ser anterior a su fecha de emisión.');
  }
  if (data.fecha_ingreso && data.fecha_egreso_funcion_policial
    && data.fecha_egreso_funcion_policial < data.fecha_ingreso) {
    throw createFormError('La fecha de egreso no puede ser anterior a la fecha de ingreso policial.');
  }
  if (data.fecha_ingreso_curso_formacion && data.fecha_egreso_curso_formacion
    && data.fecha_egreso_curso_formacion < data.fecha_ingreso_curso_formacion) {
    throw createFormError('La fecha de egreso del curso no puede ser anterior a la fecha de ingreso.');
  }
  if (data.fecha_ingreso_academico && data.fecha_egreso_academico
    && data.fecha_egreso_academico < data.fecha_ingreso_academico) {
    throw createFormError('La fecha de egreso académico no puede ser anterior a la fecha de ingreso.');
  }
  const academicLevel = String(data.nivel_academico || '').trim().toLocaleUpperCase('es');
  const isBachiller = academicLevel.includes('BACHILLER');
  if (isBachiller && !['si', 'no'].includes(data.tiene_estudios_adicionales)) {
    throw createFormError('Indica si tienes estudios adicionales al bachiller.');
  }
  if (!isBachiller) data.tiene_estudios_adicionales = null;
  const hasAcademicDetails = (academicLevel && !isBachiller)
    || (isBachiller && data.tiene_estudios_adicionales === 'si')
    || Boolean(data.tiene_segunda_carrera);
  if (data.tiene_segunda_carrera && !['si', 'no'].includes(data.tiene_segunda_carrera)) {
    throw createFormError('Indica si tienes otra carrera académica.');
  }
  if (hasAcademicDetails && !['si', 'no'].includes(data.tiene_segunda_carrera)) {
    throw createFormError('Indica si tienes otra carrera académica.');
  }
  if (data.tiene_segunda_carrera === 'si') {
    if (!data.segunda_carrera) throw createFormError('Indica el nombre de la carrera adicional.');
  } else if (data.tiene_segunda_carrera === 'no') {
    data.segunda_carrera = null;
  }
  const statusKey = String(data.estatus_actual || 'ACTIVO').trim().toLocaleUpperCase('es');
  if (!officialStatuses[statusKey]) {
    throw createFormError('Selecciona un estatus válido: Activo, Reposo, Vacaciones o Comisiones.');
  }
  data.estatus_actual = officialStatuses[statusKey];
  if (data.proviene_otra_institucion === 'si') {
    data.proviene_otra_institucion = 'SI';
    if (!data.institucion_anterior || !data.antecedentes_institucion) {
      throw createFormError('Indica la institución anterior y sus antecedentes.');
    }
  } else if (data.proviene_otra_institucion === 'no') {
    data.proviene_otra_institucion = 'NO';
    data.institucion_anterior = null;
    data.antecedentes_institucion = null;
  } else {
    throw createFormError('Indica si provienes de otra institución policial.');
  }
  for (const { prefix, label } of geographyFields) {
    for (const suffix of ['estado', 'municipio', 'parroquia']) {
      const field = `${prefix}_${suffix}`;
      if (typeof data[field] === 'string') data[field] = data[field].trim();
    }
    validateGeographySelection(data, { prefix, label });
  }
  for (const [field, toggle, label] of [
    ['tatuajes', 'tatuajes_tiene', 'tatuajes'],
    ['cicatriz', 'cicatriz_tiene', 'cicatrices']
  ]) {
    if (data[toggle] === 'si') {
      data[field] = String(data[field] || '').trim().toLocaleUpperCase('es');
      if (!data[field]) throw createFormError(`Describe la cantidad y ubicación de las ${label}.`);
    } else if (data[toggle] === 'no') {
      data[field] = null;
    } else {
      throw createFormError(`Indica si tienes ${label}.`);
    }
  }
  if (data.correo && !/^[^\s@]+@gmail\.com$/i.test(data.correo)) {
    throw createFormError('El correo debe ser una dirección válida terminada en @gmail.com.');
  }
  data.direccion = [
    data.direccion_estado,
    data.direccion_municipio,
    data.direccion_parroquia,
    data.direccion_descripcion
  ].filter(Boolean).join(', ') || data.direccion || null;
  data.contacto_direccion_completa = [
    data.contacto_estado,
    data.contacto_municipio,
    data.contacto_parroquia,
    data.contacto_direccion
  ].filter(Boolean).join(', ') || data.contacto_direccion || null;

  const cedulaDigits = String(data.cedula || '').replace(/\D/g, '');
  if (!/^\d{6,8}$/.test(cedulaDigits)) {
    throw createFormError('La cédula debe contener entre 6 y 8 números.');
  }
  data.cedula = `V-${cedulaDigits}`;

  for (const field of letterOnlyFields) {
    if (data[field] && !/^[\p{L}\s'-]+$/u.test(data[field])) {
      throw createFormError('Nombres y apellidos solo pueden contener letras, espacios, guiones o apóstrofes.');
    }
  }

  for (const field of numericFields) {
    const value = data[field];
    if (value !== undefined && value !== null && value !== ''
      && !(integerFields.includes(field) ? /^\d+$/.test(String(value)) : /^\d+(?:\.\d+)?$/.test(String(value)))) {
      throw createFormError('Los campos numéricos solo aceptan números.');
    }
  }

  for (const field of ['partida_nacimiento', 'carnet_patria', 'carnet_patria_codigo', 'carnet_patria_serial']) {
    if (data[field]) {
      if (!/^\d+$/.test(data[field])) {
        throw createFormError('El código y serial del Carnet de la Patria solo pueden contener números.');
      }
    }
  }

  if (data.telefono_movil || data.telefono_operadora) {
    let mobileDigits = String(data.telefono_movil).replace(/\D/g, '');
    let operator = String(data.telefono_operadora || '').trim();
    if (!operator && mobileDigits.length === 11) {
      operator = mobileDigits.slice(0, 4);
      mobileDigits = mobileDigits.slice(4);
    }
    if (!mobilePhonePrefixes.includes(operator) || mobileDigits.length !== 7) {
      throw createFormError('Selecciona una operadora válida e ingresa los 7 dígitos del teléfono móvil.');
    }
    data.telefono_movil = `${operator}-${mobileDigits}`;
  } else {
    data.telefono_movil = null;
  }

  if (data.telefono_fijo_tiene === 'si') {
    const landlineDigits = String(data.telefono_fijo || '').replace(/\D/g, '');
    const areaCode = String(data.telefono_fijo_codigo || '').trim();
    if (!fixedPhoneAreaCodes.includes(areaCode) || landlineDigits.length !== 7) {
      throw createFormError('Selecciona un código de área válido e ingresa los 7 dígitos del teléfono fijo.');
    }
    data.telefono_fijo = `${areaCode}-${landlineDigits}`;
  } else if (data.telefono_fijo_tiene === 'no') {
    data.telefono_fijo = null;
  } else {
    throw createFormError('Indica si tienes teléfono fijo.');
  }

  if (data.contacto_telefono || data.contacto_telefono_operadora) {
    const contactDigits = String(data.contacto_telefono || '').replace(/\D/g, '');
    const contactOperator = String(data.contacto_telefono_operadora || '').trim();
    if (!mobilePhonePrefixes.includes(contactOperator) || contactDigits.length !== 7) {
      throw createFormError('Selecciona una operadora válida e ingresa los 7 dígitos del teléfono del contacto.');
    }
    data.contacto_telefono = `${contactOperator}-${contactDigits}`;
  } else {
    data.contacto_telefono = null;
  }

  const rif = String(data.rif || '');
  if (!rif || rif === `V-${cedulaDigits}-`) {
    data.rif = null;
  } else if (!new RegExp(`^V-${cedulaDigits}-[0-9]$`).test(rif)) {
    throw createFormError('El RIF debe usar la cédula registrada y terminar con un dígito.');
  }

  return data;
};

const normalizeAdditionalTrainingCourses = (body, uploadedFiles = []) => {
  const choice = String(body.cursos_adicionales_tiene || '').trim().toLocaleLowerCase('es');
  if (!['si', 'no'].includes(choice)) {
    throw createFormError('Indica si tienes otros cursos de formación.');
  }
  const values = (value) => value === undefined ? [] : Array.isArray(value) ? value : [value];
  const names = values(body.curso_adicional_nombre);
  const entries = values(body.curso_adicional_fecha_ingreso);
  const exits = values(body.curso_adicional_fecha_egreso);
  const hasSubmittedFields = names.length > 0 || entries.length > 0 || exits.length > 0 || uploadedFiles.length > 0;
  if (choice === 'no') {
    if (hasSubmittedFields) {
      throw createFormError('Quita los cursos adicionales o selecciona que sí tienes otros cursos.');
    }
    return [];
  }
  if (names.length !== entries.length || names.length !== exits.length
    || names.length !== uploadedFiles.length) {
    throw createFormError('Completa el nombre, las fechas y el PDF de cada curso adicional.');
  }
  if (!names.length) {
    throw createFormError('Agrega al menos un curso adicional con sus fechas y documento PDF.');
  }
  return names.map((value, index) => {
    const nombre = String(value || '').trim().replace(/\s+/g, ' ').toLocaleUpperCase('es');
    if (nombre.length > 120) {
      throw createFormError('El nombre de cada curso adicional no puede superar los 120 caracteres.');
    }
    const fechaIngreso = validateOptionalDate(entries[index], 'ingreso al curso adicional');
    const fechaEgreso = validateOptionalDate(exits[index], 'egreso del curso adicional');
    const archivo = validateCareerHistoryPdf(uploadedFiles[index], 'del curso adicional');
    if (!nombre || !fechaIngreso || !fechaEgreso || !archivo) {
      throw createFormError('Completa el nombre, las fechas y el PDF de cada curso adicional.');
    }
    if (fechaEgreso < fechaIngreso) {
      throw createFormError('La fecha de egreso del curso adicional no puede ser anterior a la fecha de ingreso.');
    }
    return { nombre, fechaIngreso, fechaEgreso, archivo };
  });
};

const moduleFields = {
  personal: {
    table: 'oficiales',
    columns: {
      cedula: 'cedula', apellidos: 'apellidos', nombres: 'nombres', sexo: 'sexo',
      fecha_nacimiento: 'fecha_nacimiento', lugar_nacimiento: 'lugar_nacimiento',
      nacimiento_estado: 'nacimiento_estado', nacimiento_municipio: 'nacimiento_municipio',
      nacimiento_parroquia: 'nacimiento_parroquia', grupo_sanguineo: 'grupo_sanguineo',
      estado_civil: 'estado_civil', rif: 'rif', carnet_patria_codigo: 'carnet_patria_codigo',
      carnet_patria_serial: 'carnet_patria_serial', direccion_estado: 'direccion_estado',
      direccion_municipio: 'direccion_municipio', direccion_parroquia: 'direccion_parroquia',
      direccion_descripcion: 'direccion_descripcion', correo: 'correo', centro_votacion: 'centro_votacion',
      centro_votacion_estado: 'centro_votacion_estado', centro_votacion_municipio: 'centro_votacion_municipio',
      centro_votacion_parroquia: 'centro_votacion_parroquia', centro_votacion_direccion: 'centro_votacion_direccion',
      talla_zapato: 'talla_zapato', talla_zapato_sistema: 'talla_zapato_sistema',
      talla_camisa: 'talla_camisa', talla_pantalon: 'talla_pantalon', talla_cinturon: 'talla_cinturon',
      estatura: 'estatura', peso: 'peso', contextura: 'contextura', tipo_piel: 'tipo_piel',
      color_ojos: 'color_ojos', tatuajes: 'tatuajes', cicatriz: 'cicatriz'
    }
  },
  profesional: {
    table: 'datos_profesionales',
    columns: {
      rango: 'rango', estatus_actual: 'estatus_actual', desarrollo_carrera: 'desarrollo_carrera',
      credencial_unica: 'credencial_unica', curso_formacion: 'curso_formacion',
      fecha_ingreso: 'fecha_ingreso', fecha_egreso_funcion_policial: 'fecha_egreso_funcion_policial',
      tiempo_funcion_policial: 'tiempo_funcion_policial', proviene_otra_institucion: 'proviene_otra_institucion',
      institucion_anterior: 'institucion_anterior', antecedentes_institucion: 'antecedentes_institucion',
      fecha_ingreso_publica: 'fecha_ingreso_administracion', anos_servicio_publico: 'anos_servicio_publico',
      anos_funcion_policial: 'anos_funcion_policial', anos_curso_formacion: 'anos_curso_formacion',
      documentacion_ingreso: 'documentacion_ingreso', tiempo_curso_formacion: 'tiempo_curso_formacion',
      fecha_ingreso_curso_formacion: 'fecha_ingreso_curso_formacion',
      fecha_egreso_curso_formacion: 'fecha_egreso_curso_formacion',
      fecha_ingreso_dicipol: 'fecha_ingreso_dicipol',
      comunicado_dicipol_fecha_documento: 'comunicado_dicipol_fecha_documento',
      comunicado_dicipol_fecha_vencimiento: 'comunicado_dicipol_fecha_vencimiento'
    }
  },
  academico: {
    table: 'datos_profesionales',
    columns: {
      nivel_academico: 'nivel_academico', grado_academico: 'grado_academico',
      lugar_estudio: 'lugar_estudio', especialidades: 'especialidades', estatus_estudio: 'estatus_estudio',
      segunda_carrera: 'segunda_carrera', centro_formacion: 'centro_formacion',
      titulo_formacion: 'titulo_formacion', institucion: 'institucion',
      fecha_ingreso_academico: 'fecha_ingreso_academico', fecha_egreso_academico: 'fecha_egreso_academico',
      anos_formacion_academica: 'anos_formacion_academica'
    }
  },
  vulnerable: {
    table: 'condicion_vulnerable',
    columns: {
      area: 'area', tipo_vivienda: 'tipo_vivienda', gravedad_inmueble: 'gravedad_inmueble',
      nucleos_familiares: 'cantidad_nucleos_familiares', personas_vivienda: 'cantidad_personas_vivienda',
      cantidad_hijos: 'cantidad_hijos', mayores_cargo: 'personas_tercera_edad',
      personas_condicion_medica: 'personas_condicion_medica',
      descripcion_condiciones_medicas_cargo: 'descripcion_condiciones_medicas_cargo',
      resena_amenaza: 'reseña_amenaza'
    }
  },
  medica: { table: 'condicion_medica', columns: { patologia_medica: 'patologia_medica', alergias: 'alergias' } },
  emergencia: {
    table: 'contacto_emergencia',
    columns: {
      contacto_nombre: 'nombres_apellidos_familiar', contacto_estado: 'direccion_estado',
      contacto_municipio: 'direccion_municipio', contacto_parroquia: 'direccion_parroquia',
      contacto_direccion: 'direccion_descripcion', contacto_parentesco: 'parentesco'
    }
  }
};
const officialModuleOrder = ['personal', 'profesional', 'academico', 'vulnerable', 'medica', 'emergencia'];

const normalizeModuleFields = (body, columns) => Object.fromEntries(
  Object.entries(columns)
    .filter(([field]) => Object.hasOwn(body, field))
    .map(([field, column]) => {
      const value = String(body[field] || '').trim();
      return [column, value ? (field === 'correo' ? value : value.toLocaleUpperCase('es')) : null];
    })
);

const upsertOfficialModuleRow = (db, table, officialId, values) => {
  const columns = Object.keys(values);
  const existing = db.prepare(`SELECT id FROM ${table} WHERE oficial_id=?`).get(officialId);
  if (existing) {
    if (columns.length) {
      db.prepare(`UPDATE ${table} SET ${columns.map((column) => `${column}=?`).join(', ')} WHERE oficial_id=?`)
        .run(...columns.map((column) => values[column]), officialId);
    }
    return;
  }
  db.prepare(`INSERT INTO ${table} (oficial_id${columns.length ? `, ${columns.join(', ')}` : ''})
    VALUES (?${columns.map(() => ', ?').join('')})`)
    .run(officialId, ...columns.map((column) => values[column]));
};

const saveOfficialModule = (db, moduleName, requestedId, body, uploads = {}) => {
  const config = moduleFields[moduleName];
  if (!config) throw createFormError('El módulo solicitado no es válido.');

  const data = { ...body };
  const savedFiles = [];
  const replacedFiles = [];
  const fileValues = {};
  let moduleValuesToWrite = null;
  let additionalCoursesToInsert = [];
  const addUpload = (field, validator, save, columns, previousFilename) => {
    const upload = uploads[field]?.[0];
    if (!upload) return false;
    const file = validator(upload);
    if (!file) return false;
    save(file);
    savedFiles.push({ filename: file.filename, remove: (filename) => removePrivateFileForModule(save, filename) });
    if (previousFilename) replacedFiles.push({ filename: previousFilename, remove: (filename) => removePrivateFileForModule(save, filename) });
    fileValues[columns.filename] = file.filename;
    fileValues[columns.name] = file.originalName;
    fileValues[columns.type] = file.mimetype;
    return true;
  };
  const getExisting = (table, columns) => requestedId
    ? db.prepare(`SELECT ${columns.join(', ')} FROM ${table} WHERE ${table === 'oficiales' ? 'id' : 'oficial_id'}=?`).get(requestedId)
    : null;

  let officialId = Number(requestedId) || null;
  try {
    if (moduleName === 'personal') {
      const cedulaDigits = String(data.cedula || '').replace(/\D/g, '');
      if (!/^\d{6,8}$/.test(cedulaDigits)) throw createFormError('La cédula debe contener entre 6 y 8 números.');
      data.cedula = `V-${cedulaDigits}`;
      for (const field of ['nombres', 'apellidos']) {
        data[field] = String(data[field] || '').trim().replace(/\s+/g, ' ').toLocaleUpperCase('es');
        if (!data[field] || data[field].length > 120 || !/^[\p{L}\s'-]+$/u.test(data[field])) {
          throw createFormError('Ingresa nombres y apellidos válidos.');
        }
      }
      data.fecha_nacimiento = validateOptionalDate(data.fecha_nacimiento, 'nacimiento');
      data.edad = calculateAge(data.fecha_nacimiento);
      if (data.correo && !/^[^\s@]+@gmail\.com$/i.test(data.correo)) {
        throw createFormError('El correo debe ser una dirección válida terminada en @gmail.com.');
      }
      for (const { prefix, label } of geographyFields.filter(({ prefix }) => ['nacimiento', 'direccion', 'centro_votacion'].includes(prefix))) {
        validateGeographySelection(data, { prefix, label });
      }
      if (Boolean(data.carnet_patria_codigo) !== Boolean(data.carnet_patria_serial)) {
        throw createFormError('Completa tanto el código como el serial del Carnet de la Patria.');
      }
      if ([data.carnet_patria_codigo, data.carnet_patria_serial].some((value) => value && !/^\d+$/.test(value))) {
        throw createFormError('El código y serial del Carnet de la Patria solo pueden contener números.');
      }
      if (data.correo) data.correo = data.correo.trim();
      data.direccion = [data.direccion_estado, data.direccion_municipio, data.direccion_parroquia, data.direccion_descripcion]
        .filter(Boolean).join(', ') || null;
      const mobileDigits = String(data.telefono_movil || '').replace(/\D/g, '');
      const mobileOperator = String(data.telefono_operadora || '').trim();
      if (mobileDigits || mobileOperator) {
        if (!mobilePhonePrefixes.includes(mobileOperator) || mobileDigits.length !== 7) {
          throw createFormError('Selecciona una operadora válida e ingresa los 7 dígitos del teléfono móvil.');
        }
        data.telefono_movil = `${mobileOperator}-${mobileDigits}`;
      } else data.telefono_movil = null;
      if (data.telefono_fijo_tiene === 'si') {
        const fixedDigits = String(data.telefono_fijo || '').replace(/\D/g, '');
        if (!fixedPhoneAreaCodes.includes(data.telefono_fijo_codigo) || fixedDigits.length !== 7) {
          throw createFormError('Selecciona un código de área válido e ingresa los 7 dígitos del teléfono fijo.');
        }
        data.telefono_fijo = `${data.telefono_fijo_codigo}-${fixedDigits}`;
      } else if (data.telefono_fijo_tiene === 'no') data.telefono_fijo = null;
      else throw createFormError('Indica si tienes teléfono fijo.');
      for (const field of ['estatura', 'peso']) {
        const value = String(data[field] || '').trim();
        if (value && !/^\d+(?:\.\d+)?$/.test(value)) {
          throw createFormError('Los campos numéricos solo aceptan números.');
        }
      }
      for (const [toggle, field, label] of [['tatuajes_tiene', 'tatuajes', 'tatuajes'], ['cicatriz_tiene', 'cicatriz', 'cicatrices']]) {
        if (!['si', 'no'].includes(data[toggle])) throw createFormError(`Indica si tienes ${label}.`);
        if (data[toggle] === 'si' && !String(data[field] || '').trim()) throw createFormError(`Describe la cantidad y ubicación de las ${label}.`);
        if (data[toggle] === 'no') data[field] = null;
      }
      data.rif = data.rif ? String(data.rif).trim().toLocaleUpperCase('es') : null;
      if (data.rif === `V-${cedulaDigits}-`) data.rif = null;
      if (data.rif && !new RegExp(`^V-${cedulaDigits}-[0-9]$`).test(data.rif)) {
        throw createFormError('El RIF debe usar la cédula registrada y terminar con un dígito.');
      }
      Object.assign(data, normalizeShoeSize(data));
      Object.assign(data, normalizeShirtSize(data));
      Object.assign(data, normalizePantsSize(data));
      Object.assign(data, normalizeBeltSize(data));
      const current = getExisting('oficiales', ['partida_nacimiento_archivo', 'carnet_patria_frente_archivo', 'carnet_patria_reverso_archivo']);
      addUpload('partida_nacimiento_archivo', validateBirthCertificateFile, saveBirthCertificateFile,
        { filename: 'partida_nacimiento_archivo', name: 'partida_nacimiento_nombre', type: 'partida_nacimiento_tipo' }, current?.partida_nacimiento_archivo);
      const frontUploaded = addUpload('carnet_patria_frente', (file) => validateCarnetImage(file, 'frente'), saveCarnetFile,
        { filename: 'carnet_patria_frente_archivo', name: 'carnet_patria_frente_nombre', type: 'carnet_patria_frente_tipo' }, current?.carnet_patria_frente_archivo);
      const backUploaded = addUpload('carnet_patria_reverso', (file) => validateCarnetImage(file, 'reverso'), saveCarnetFile,
        { filename: 'carnet_patria_reverso_archivo', name: 'carnet_patria_reverso_nombre', type: 'carnet_patria_reverso_tipo' }, current?.carnet_patria_reverso_archivo);
      const hasFront = Boolean(fileValues.carnet_patria_frente_archivo || current?.carnet_patria_frente_archivo);
      const hasBack = Boolean(fileValues.carnet_patria_reverso_archivo || current?.carnet_patria_reverso_archivo);
      if (data.carnet_patria_codigo && (!hasFront || !hasBack)) {
        throw createFormError('Para registrar el Carnet de la Patria, indica el código y serial y adjunta ambas fotos.');
      }
      const values = normalizeModuleFields(data, config.columns);
      values.cedula = data.cedula;
      values.edad = data.edad;
      values.direccion = data.direccion;
      values.telefono_movil = data.telefono_movil;
      values.telefono_fijo = data.telefono_fijo;
      values.carnet_patria = data.carnet_patria_serial || null;
      values.talla_gorra = 'Talla Única';
      Object.assign(values, fileValues);
      if (officialId) {
        const duplicate = db.prepare('SELECT id FROM oficiales WHERE cedula=? AND id<>?').get(data.cedula, officialId);
        if (duplicate) throw createFormError('La cédula ya está registrada.');
        db.prepare(`UPDATE oficiales SET ${Object.keys(values).map((column) => `${column}=?`).join(', ')} WHERE id=?`)
          .run(...Object.values(values), officialId);
      } else {
        const duplicate = db.prepare('SELECT id FROM oficiales WHERE cedula=?').get(data.cedula);
        if (duplicate) throw createFormError('La cédula ya está registrada.');
        const columns = Object.keys(values);
        const result = db.prepare(`INSERT INTO oficiales (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`)
          .run(...Object.values(values));
        officialId = Number(result.lastInsertRowid);
      }
    } else {
      if (!officialId || !db.prepare('SELECT id FROM oficiales WHERE id=?').get(officialId)) {
        throw createFormError('No se encontró el expediente que se intenta actualizar.');
      }
      let values = normalizeModuleFields(data, config.columns);
      if (moduleName === 'profesional') {
        const statusKey = String(data.estatus_actual || '').trim().toLocaleUpperCase('es');
        if (!officialStatuses[statusKey]) throw createFormError('Selecciona un estatus válido.');
        data.estatus_actual = officialStatuses[statusKey];
        if (!['si', 'no'].includes(data.proviene_otra_institucion)) throw createFormError('Indica si provienes de otra institución policial.');
        if (data.proviene_otra_institucion === 'no') {
          data.institucion_anterior = null;
          data.antecedentes_institucion = null;
        } else if (!data.institucion_anterior || !data.antecedentes_institucion) {
          throw createFormError('Indica la institución anterior y sus antecedentes.');
        }
        data.fecha_ingreso_dicipol = validateOptionalDate(data.fecha_ingreso_dicipol, 'ingreso a la carrera policial');
        data.comunicado_dicipol_fecha_documento = validateOptionalDate(data.comunicado_dicipol_fecha_documento, 'emisión del comunicado');
        data.comunicado_dicipol_fecha_vencimiento = validateOptionalDate(data.comunicado_dicipol_fecha_vencimiento, 'vencimiento del comunicado', { allowFuture: true });
        if (data.comunicado_dicipol_fecha_documento && data.comunicado_dicipol_fecha_vencimiento
          && data.comunicado_dicipol_fecha_vencimiento < data.comunicado_dicipol_fecha_documento) {
          throw createFormError('El vencimiento del comunicado no puede ser anterior a su fecha de emisión.');
        }
        const current = getExisting('datos_profesionales', [
          'comunicado_dicipol_archivo', 'formacion_militar_archivo',
          'tiempo_funcion_policial_archivo', 'tiempo_curso_formacion_archivo',
          'antecedentes_institucion_archivo'
        ]);
        if (data.proviene_otra_institucion === 'si') {
          addUpload('antecedentes_institucion_archivo', validatePreviousInstitutionEvidence, saveCareerHistoryFile,
            {
              filename: 'antecedentes_institucion_archivo',
              name: 'antecedentes_institucion_nombre',
              type: 'antecedentes_institucion_tipo'
            }, current?.antecedentes_institucion_archivo);
        } else {
          for (const column of [
            'antecedentes_institucion_archivo',
            'antecedentes_institucion_nombre',
            'antecedentes_institucion_tipo'
          ]) fileValues[column] = null;
          if (current?.antecedentes_institucion_archivo) {
            replacedFiles.push({
              filename: current.antecedentes_institucion_archivo,
              remove: removeCareerHistoryFile
            });
          }
        }
        const communicatedUploaded = addUpload('comunicado_dicipol', validateDicipolFile, saveDicipolFile,
          { filename: 'comunicado_dicipol_archivo', name: 'comunicado_dicipol_nombre', type: 'comunicado_dicipol_tipo' }, current?.comunicado_dicipol_archivo);
        if ((data.fecha_ingreso_dicipol || data.comunicado_dicipol_fecha_documento || data.comunicado_dicipol_fecha_vencimiento)
          && !communicatedUploaded && !current?.comunicado_dicipol_archivo) {
          throw createFormError('Adjunta el comunicado de ingreso a la carrera policial.');
        }
        addUpload('formacion_militar_archivo', validateMilitaryTrainingFile, saveMilitaryTrainingFile,
          { filename: 'formacion_militar_archivo', name: 'formacion_militar_nombre', type: 'formacion_militar_tipo' }, current?.formacion_militar_archivo);
        addUpload('tiempo_funcion_policial_archivo', (file) => validateCareerHistoryPdf(file, 'de la función policial'), saveCareerHistoryFile,
          { filename: 'tiempo_funcion_policial_archivo', name: 'tiempo_funcion_policial_nombre', type: 'tiempo_funcion_policial_tipo' }, current?.tiempo_funcion_policial_archivo);
        addUpload('tiempo_curso_formacion_archivo', (file) => validateCareerHistoryPdf(file, 'del curso de formación'), saveCareerHistoryFile,
          { filename: 'tiempo_curso_formacion_archivo', name: 'tiempo_curso_formacion_nombre', type: 'tiempo_curso_formacion_tipo' }, current?.tiempo_curso_formacion_archivo);
        const credentialValue = String(data.credencial_unica || '').trim();
        const credentialDigits = credentialValue.replace(/^PMZ-/i, '').replace(/[^0-9]/g, '');
        if (credentialDigits) {
          data.credencial_unica = `PMZ-${credentialDigits}`;
          if (!/^PMZ-[0-9]+$/.test(data.credencial_unica)) {
            throw createFormError('La credencial única debe contener PMZ- seguido solo de números.');
          }
          const duplicate = db.prepare('SELECT oficial_id FROM datos_profesionales WHERE credencial_unica=? AND oficial_id<>?').get(data.credencial_unica, officialId);
          if (duplicate) throw createFormError('La credencial única ya está registrada.');
        } else if (credentialValue && !/^PMZ-?$/i.test(credentialValue)) {
          throw createFormError('La credencial única debe contener PMZ- seguido solo de números.');
        } else {
          data.credencial_unica = null;
        }
        for (const field of ['fecha_ingreso', 'fecha_egreso_funcion_policial', 'fecha_ingreso_publica', 'fecha_ingreso_curso_formacion', 'fecha_egreso_curso_formacion']) {
          data[field] = validateOptionalDate(data[field], field.replaceAll('_', ' '));
        }
        data.anos_servicio_publico = calculatePublicServiceYears(data.fecha_ingreso_publica);
        for (const [start, end, label] of [
          ['fecha_ingreso', 'fecha_egreso_funcion_policial', 'función policial'],
          ['fecha_ingreso_curso_formacion', 'fecha_egreso_curso_formacion', 'curso de formación']
        ]) {
          if (data[start] && data[end] && data[end] < data[start]) {
            throw createFormError(`La fecha de egreso del ${label} no puede ser anterior a la de ingreso.`);
          }
        }
        if (data.comunicado_dicipol_fecha_vencimiento < data.comunicado_dicipol_fecha_documento) {
          throw createFormError('El vencimiento del comunicado no puede ser anterior a su fecha de emisión.');
        }
        additionalCoursesToInsert = normalizeAdditionalTrainingCourses(body, uploads.curso_adicional_archivo || []);
        values = normalizeModuleFields(data, config.columns);
        values.proviene_otra_institucion = data.proviene_otra_institucion.toLocaleUpperCase('es');
        values.estatus_actual = data.estatus_actual;
        Object.assign(values, fileValues);
        moduleValuesToWrite = values;
      } else if (moduleName === 'academico') {
        const academicLevel = String(data.nivel_academico || '').trim().toLocaleUpperCase('es');
        const isBachiller = academicLevel.includes('BACHILLER');
        if (isBachiller && !['si', 'no'].includes(data.tiene_estudios_adicionales)) {
          throw createFormError('Indica si tienes estudios adicionales al bachiller.');
        }
        const hasAcademicDetails = Boolean(academicLevel && !isBachiller)
          || (isBachiller && data.tiene_estudios_adicionales === 'si');
        if (hasAcademicDetails && !['si', 'no'].includes(data.tiene_segunda_carrera)) {
          throw createFormError('Indica si tienes otra carrera académica.');
        }
        if (data.tiene_segunda_carrera === 'si' && !data.segunda_carrera) {
          throw createFormError('Indica el nombre de la carrera adicional.');
        }
        if (data.tiene_segunda_carrera === 'no' || (isBachiller && data.tiene_estudios_adicionales === 'no')) {
          data.segunda_carrera = null;
        }
        if (isBachiller && data.tiene_estudios_adicionales === 'no') {
          for (const field of ['grado_academico', 'lugar_estudio', 'especialidades', 'estatus_estudio', 'centro_formacion', 'titulo_formacion', 'institucion', 'fecha_ingreso_academico', 'fecha_egreso_academico']) {
            data[field] = null;
          }
        }
        for (const field of ['fecha_ingreso_academico', 'fecha_egreso_academico']) {
          data[field] = validateOptionalDate(data[field], field.replaceAll('_', ' '));
        }
        if (data.fecha_ingreso_academico && data.fecha_egreso_academico && data.fecha_egreso_academico < data.fecha_ingreso_academico) {
          throw createFormError('La fecha de egreso académico no puede ser anterior a la de ingreso.');
        }
        const current = getExisting('datos_profesionales', ['titulo_formacion_archivo']);
        addUpload('titulo_formacion_archivo', (file) => validateCareerHistoryPdf(file, 'del título de formación'), saveAcademicFile,
          { filename: 'titulo_formacion_archivo', name: 'titulo_formacion_nombre', type: 'titulo_formacion_tipo' }, current?.titulo_formacion_archivo);
        values = normalizeModuleFields(data, config.columns);
        Object.assign(values, fileValues);
        moduleValuesToWrite = values;
      } else if (moduleName === 'vulnerable') {
        for (const field of ['nucleos_familiares', 'personas_vivienda']) {
          const value = String(data[field] || '').trim();
          if (value && !/^\d+$/.test(value)) {
            throw createFormError('Las cantidades de vivienda deben ser números enteros.');
          }
        }
        data.tipo_vivienda = normalizeHousingType(data.tipo_vivienda);
        data.gravedad_inmueble = normalizePropertySeverity(data.gravedad_inmueble);
        normalizeVulnerableCounts(data);
        values = normalizeModuleFields(data, config.columns);
        values.cantidad_hijos = Number(data.cantidad_hijos);
        values.personas_tercera_edad = Number(data.mayores_cargo);
        values.personas_condicion_medica = Number(data.personas_condicion_medica);
        values.cantidad_nucleos_familiares = data.nucleos_familiares === '' ? null : Number(data.nucleos_familiares);
        values.cantidad_personas_vivienda = data.personas_vivienda === '' ? null : Number(data.personas_vivienda);
      } else if (moduleName === 'emergencia') {
        const contactName = String(data.contacto_nombre || '').trim().toLocaleUpperCase('es');
        if (contactName && !/^[\p{L}\s'-]+$/u.test(contactName)) {
          throw createFormError('El nombre del contacto solo puede contener letras, espacios, guiones o apóstrofes.');
        }
        data.contacto_nombre = contactName || null;
        const contactNumber = String(data.contacto_telefono || '').replace(/\D/g, '');
        if (contactNumber || data.contacto_telefono_operadora) {
          if (!mobilePhonePrefixes.includes(data.contacto_telefono_operadora) || contactNumber.length !== 7) {
            throw createFormError('Selecciona una operadora válida e ingresa los 7 dígitos del teléfono de emergencia.');
          }
          data.contacto_telefono = `${data.contacto_telefono_operadora}-${contactNumber}`;
        } else data.contacto_telefono = null;
        for (const suffix of ['estado', 'municipio', 'parroquia']) {
          const field = `contacto_${suffix}`;
          data[field] = String(data[field] || '').trim();
        }
        validateGeographySelection(data, { prefix: 'contacto', label: 'La ubicación del contacto de emergencia' });
        const additionalContacts = normalizeAdditionalEmergencyContacts(data, extractAdditionalEmergencyContacts(body));
        values = normalizeModuleFields(data, config.columns);
        values.telefono = data.contacto_telefono;
        values.direccion = [data.contacto_estado, data.contacto_municipio, data.contacto_parroquia, data.contacto_direccion]
          .filter(Boolean).join(', ') || null;
        delete values.contacto_telefono;
        db.transaction(() => {
          upsertOfficialModuleRow(db, config.table, officialId, values);
          db.prepare('DELETE FROM contactos_emergencia_adicionales WHERE oficial_id=?').run(officialId);
          const insertContact = db.prepare(`INSERT INTO contactos_emergencia_adicionales (
            oficial_id, nombres_apellidos_familiar, direccion_estado, direccion_municipio,
            direccion_parroquia, direccion_descripcion, telefono, parentesco
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
          additionalContacts.forEach((contact) => insertContact.run(
            officialId, contact.nombre, contact.estado, contact.municipio,
            contact.parroquia, contact.direccion, contact.telefono, contact.parentesco
          ));
        })();
        return { officialId, nextModule: null };
      }
      if (moduleName !== 'emergencia' && moduleName !== 'profesional' && moduleName !== 'academico') {
        moduleValuesToWrite = { ...values, ...fileValues };
      }
    }

    if (moduleName === 'profesional') {
      const insertCourse = db.prepare(`INSERT INTO cursos_formacion_adicionales (
          oficial_id, nombre, fecha_ingreso, fecha_egreso, archivo, archivo_nombre, archivo_tipo
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`);
      const savedCourseRecords = additionalCoursesToInsert.map((course) => {
          saveCareerHistoryFile(course.archivo);
          savedFiles.push({ filename: course.archivo.filename, remove: removeCareerHistoryFile });
          return course;
      });
      db.transaction(() => {
        upsertOfficialModuleRow(db, config.table, officialId, moduleValuesToWrite);
        savedCourseRecords.forEach((course) => insertCourse.run(officialId, course.nombre,
          course.fechaIngreso, course.fechaEgreso, course.archivo.filename,
          course.archivo.originalName, course.archivo.mimetype));
      })();
    } else if (moduleValuesToWrite) {
      upsertOfficialModuleRow(db, config.table, officialId, moduleValuesToWrite);
    }
    replacedFiles.forEach(({ filename, remove }) => remove(filename));
    return {
      officialId,
      nextModule: officialModuleOrder[officialModuleOrder.indexOf(moduleName) + 1] || null
    };
  } catch (error) {
    savedFiles.forEach(({ filename, remove }) => remove(filename));
    throw error;
  }
};

const officerListQuery = `
  SELECT o.id, o.cedula, o.nombres, o.apellidos, o.sexo, o.fecha_nacimiento,
         o.grupo_sanguineo, o.estado_civil, o.rif, o.direccion, o.direccion_estado,
         o.direccion_descripcion, o.correo, o.telefono_movil,
         p.rango,
         CASE p.estatus_actual
           WHEN 'Licencia' THEN 'Reposo'
           WHEN 'Comisión' THEN 'Comisiones'
           WHEN 'Comision' THEN 'Comisiones'
           ELSE p.estatus_actual
         END AS estatus_actual,
         p.credencial_unica, p.fecha_ingreso, p.fecha_ingreso_administracion,
         (SELECT COUNT(*) FROM documentos_expediente d
          WHERE d.oficial_id=o.id AND d.fecha_vencimiento<=date('now', '+30 days'))
          + CASE WHEN p.comunicado_dicipol_archivo IS NOT NULL
            AND (p.comunicado_dicipol_fecha_vencimiento IS NULL
              OR p.comunicado_dicipol_fecha_vencimiento<=date('now', '+30 days'))
            THEN 1 ELSE 0 END AS documentos_alerta,
         p.nivel_academico, p.grado_academico, p.lugar_estudio,
         p.especialidades, p.estatus_estudio, p.segunda_carrera,
         p.centro_formacion, p.titulo_formacion, p.institucion,
         p.fecha_ingreso_academico, p.fecha_egreso_academico,
         p.titulo_formacion_archivo, p.titulo_formacion_nombre,
         (SELECT COUNT(*) FROM condicion_vulnerable v WHERE v.oficial_id=o.id) AS vulnerable_count,
         (SELECT area FROM condicion_vulnerable v WHERE v.oficial_id=o.id) AS vulnerable_area,
         (SELECT tipo_vivienda FROM condicion_vulnerable v WHERE v.oficial_id=o.id) AS vulnerable_vivienda,
         (SELECT gravedad_inmueble FROM condicion_vulnerable v WHERE v.oficial_id=o.id) AS vulnerable_gravedad,
         (SELECT COUNT(*) FROM condicion_medica m WHERE m.oficial_id=o.id) AS medical_count,
         (SELECT patologia_medica FROM condicion_medica m WHERE m.oficial_id=o.id) AS patologia_medica,
         (SELECT alergias FROM condicion_medica m WHERE m.oficial_id=o.id) AS alergias,
         (SELECT COUNT(*) FROM contacto_emergencia e WHERE e.oficial_id=o.id) AS emergency_count,
         (SELECT nombres_apellidos_familiar FROM contacto_emergencia e WHERE e.oficial_id=o.id) AS emergencia_nombre,
         (SELECT telefono FROM contacto_emergencia e WHERE e.oficial_id=o.id) AS emergencia_telefono,
         (SELECT parentesco FROM contacto_emergencia e WHERE e.oficial_id=o.id) AS emergencia_parentesco
  FROM oficiales o
  LEFT JOIN datos_profesionales p ON p.oficial_id = o.id
  ORDER BY o.id DESC
`;

const requireAuth = (req, res, next) => {
  if (!req.session || !req.session.user) {
    return res.redirect('/login');
  }
  next();
};
// ── Middlewares globales ──────────────────────────────────────
app.use(morgan('dev'));
app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.get('/favicon.ico', (req, res) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.status(204).end();
});
app.use(express.static(path.join(rootDir, 'public')));
app.use(session({
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 1000 * 60 * 60 * 8,
    secure: NODE_ENV === 'production'
  }
}));

// ── Motor de vistas ──────────────────────────────────────────
app.set('views', path.join(rootDir, 'views'));
app.set('view engine', 'ejs');

// ── Rutas ────────────────────────────────────────────────────
app.use('/api', router);
app.use('/api/assistant', assistantRoutes);
app.use('/expedientes-completo', oficialDetalleRoutes);

app.get('/api/geografia/estados', (req, res) => {
  const db = getGeographyDatabase();
  try {
    const estados = db.prepare('SELECT id, nombre FROM estados ORDER BY nombre COLLATE NOCASE').all();
    res.json({ success: true, data: estados });
  } finally {
    db.close();
  }
});

app.get('/api/geografia/municipios', (req, res) => {
  const estadoId = Number(req.query.estadoId);
  if (!Number.isSafeInteger(estadoId) || estadoId < 1) {
    return res.status(400).json({ success: false, message: 'Selecciona un estado válido.' });
  }

  const db = getGeographyDatabase();
  try {
    const municipios = db.prepare(`
      SELECT id, nombre FROM municipios
      WHERE estado_id = ?
      ORDER BY nombre COLLATE NOCASE
    `).all(estadoId);
    res.json({ success: true, data: municipios });
  } finally {
    db.close();
  }
});

app.get('/api/geografia/parroquias', (req, res) => {
  const municipioId = Number(req.query.municipioId);
  if (!Number.isSafeInteger(municipioId) || municipioId < 1) {
    return res.status(400).json({ success: false, message: 'Selecciona un municipio válido.' });
  }

  const db = getGeographyDatabase();
  try {
    const parroquias = db.prepare(`
      SELECT id, nombre FROM parroquias
      WHERE municipio_id = ?
      ORDER BY nombre COLLATE NOCASE
    `).all(municipioId);
    res.json({ success: true, data: parroquias });
  } finally {
    db.close();
  }
});

app.get('/', (req, res) => {
  if (req.session && req.session.user) {
    return res.redirect('/dashboard');
  }
  return res.redirect('/login');
});

app.get('/inicio', (req, res) => {
  res.render('index', {
    title: 'Registro Institucional de Oficiales'
  });
});

app.get('/login', (req, res) => {
  if (req.session && req.session.user) {
    return res.redirect('/dashboard');
  }

  const error = req.query.error || '';
  const success = req.query.registered === '1' ? 'Usuario registrado con éxito. Puede iniciar sesión.' : '';

  res.render('login', {
    title: 'Iniciar sesión',
    error,
    success
  });
});

app.post('/login', (req, res) => {
  const db = getDatabase();
  try {
    const correo = String(req.body.correo || '').trim();
    const password = String(req.body.password || '');

    if (!correo || !password) {
      return res.render('login', {
        title: 'Iniciar sesión',
        error: 'Debe ingresar correo y contraseña.',
        success: ''
      });
    }

    const user = db.prepare('SELECT * FROM usuarios WHERE correo = ?').get(correo);
    if (!user || user.password_hash !== hashPassword(password)) {
      return res.render('login', {
        title: 'Iniciar sesión',
        error: 'Credenciales inválidas.',
        success: ''
      });
    }

    req.session.user = {
      id: user.id,
      nombre: user.nombre,
      correo: user.correo,
      rol: user.rol
    };

    res.redirect('/dashboard');
  } finally {
    db.close();
  }
});

app.get('/registro-usuario', (req, res) => {
  res.render('registro-usuario', {
    title: 'Registrar usuario',
    error: '',
    success: ''
  });
});

app.post('/registro-usuario', (req, res) => {
  const db = getDatabase();
  try {
    const nombre = String(req.body.nombre || '').trim();
    const correo = String(req.body.correo || '').trim();
    const password = String(req.body.password || '');
    const rol = String(req.body.rol || 'admin').trim();

    if (!nombre || !correo || !password) {
      return res.render('registro-usuario', {
        title: 'Registrar usuario',
        error: 'Debe completar nombre, correo y contraseña.',
        success: ''
      });
    }

    const existing = db.prepare('SELECT id FROM usuarios WHERE correo = ?').get(correo);
    if (existing) {
      return res.render('registro-usuario', {
        title: 'Registrar usuario',
        error: 'Ya existe un usuario con ese correo.',
        success: ''
      });
    }

    db.prepare('INSERT INTO usuarios (nombre, correo, password_hash, rol) VALUES (?, ?, ?, ?)').run(
      nombre,
      correo,
      hashPassword(password),
      rol
    );

    res.redirect('/login?registered=1');
  } finally {
    db.close();
  }
});

app.get('/logout', (req, res) => {
  if (req.session) {
    req.session.destroy(() => {
      res.redirect('/login');
    });
    return;
  }
  res.redirect('/login');
});

app.get('/dashboard', requireAuth, (req, res) => {
  const db = getDatabase();
  try {
    const totalOficiales = db.prepare('SELECT COUNT(*) AS total FROM oficiales').get().total;
    const activos = db.prepare("SELECT COUNT(*) AS total FROM datos_profesionales WHERE estatus_actual IN ('Activo', 'ACTIVO')").get().total;
    const pendientes = db.prepare("SELECT COUNT(*) AS total FROM datos_profesionales WHERE estatus_actual IN ('Reposo', 'Vacaciones', 'Comisiones', 'Licencia', 'Comisión', 'Comision', 'Baja administrativa')").get().total;
    const notificationOfficers = db.prepare(officerListQuery).all()
      .map(clasificarOficialPendiente)
      .filter((oficial) => oficial.pendiente);
    const notificationCount = notificationOfficers.length;
    const recientes = db.prepare(`
      SELECT o.id, o.nombres, o.apellidos, o.cedula, p.rango,
             CASE p.estatus_actual
               WHEN 'Licencia' THEN 'Reposo'
               WHEN 'Comisión' THEN 'Comisiones'
               WHEN 'Comision' THEN 'Comisiones'
               ELSE p.estatus_actual
             END AS estatus_actual
      FROM oficiales o
      LEFT JOIN datos_profesionales p ON p.oficial_id = o.id
      ORDER BY o.id DESC
      LIMIT 5
    `).all();

    res.render('dashboard', {
      title: 'Dashboard institucional',
      user: req.session.user,
      totalOficiales,
      activos,
      pendientes,
      notificationCount,
      notificationOfficers,
      recientes
    });
  } finally {
    db.close();
  }
});

app.get('/registrar', (req, res) => {
  res.render('registrar', {
    title: 'Registrar Oficial',
    error: null,
    estados: getGeographyStates(),
    contactosAdicionales: [],
    contactosAdicionalesTiene: ''
  });
});

app.post('/registrar/modulo/:module', parseDicipolUpload, (req, res) => {
  if (req.params.module !== 'personal') {
    return res.status(400).json({ success: false, message: 'El primer módulo que debe guardarse es Datos personales.' });
  }
  const db = getDatabase();
  try {
    if (req.dicipolUploadError) throw req.dicipolUploadError;
    const result = saveOfficialModule(db, 'personal', null, req.body || {}, req.files || {});
    res.json({
      success: true,
      message: 'Datos personales guardados con éxito.',
      officialId: result.officialId,
      nextUrl: `/administrar/${result.officialId}?module=profesional&moduleSaved=personal`
    });
  } catch (error) {
    if (error.status !== 400) console.error('Error al guardar el módulo personal:', error);
    res.status(error.status === 400 ? 400 : 500).json({
      success: false,
      message: error.status === 400 ? error.message : 'No se pudieron guardar los datos personales.'
    });
  } finally {
    db.close();
  }
});

app.post('/registrar', parseDicipolUpload, (req, res) => {
  const db = getDatabase();
  let storedDicipolFilename = null;
  let storedBirthCertificateFilename = null;
  let storedMilitaryTrainingFilename = null;
  let storedAcademicFilename = null;
  let storedPreviousInstitutionFilename = null;
  const storedCareerHistoryFilenames = [];
  const storedCarnetFilenames = [];
  let additionalEmergencyContacts = extractAdditionalEmergencyContacts(req.body || {});
  try {
    if (req.dicipolUploadError) throw req.dicipolUploadError;
    const data = normalizeOfficialData(req.body || {});
    Object.assign(data, normalizeShoeSize(data));
    Object.assign(data, normalizeShirtSize(data));
    Object.assign(data, normalizePantsSize(data));
    Object.assign(data, normalizeBeltSize(data));
    data.tipo_vivienda = normalizeHousingType(data.tipo_vivienda);
    data.gravedad_inmueble = normalizePropertySeverity(data.gravedad_inmueble);
    normalizeVulnerableCounts(data);
    additionalEmergencyContacts = normalizeAdditionalEmergencyContacts(data, additionalEmergencyContacts);
    const additionalCourses = normalizeAdditionalTrainingCourses(
      req.body || {},
      req.files?.curso_adicional_archivo || []
    );
    if (!data.fecha_ingreso_dicipol) {
      throw createFormError('Indica la fecha de ingreso a la carrera policial según el comunicado DICIPOL.');
    }
    if (Boolean(data.carnet_patria_codigo) !== Boolean(data.carnet_patria_serial)) {
      throw createFormError('Completa tanto el código como el serial del Carnet de la Patria.');
    }
    if (!data.comunicado_dicipol_fecha_documento || !data.comunicado_dicipol_fecha_vencimiento) {
      throw createFormError('Indica la fecha del documento y su fecha de vencimiento.');
    }
    const uploads = req.files || {};
    const comunicadoDicipol = validateDicipolFile(uploads.comunicado_dicipol?.[0]);
    const partidaNacimiento = validateBirthCertificateFile(uploads.partida_nacimiento_archivo?.[0]);
    const formacionMilitar = validateMilitaryTrainingFile(uploads.formacion_militar_archivo?.[0]);
    const tiempoFuncionPolicial = validateCareerHistoryPdf(
      uploads.tiempo_funcion_policial_archivo?.[0],
      'del tiempo de función policial'
    );
    const tiempoCursoFormacion = validateCareerHistoryPdf(
      uploads.tiempo_curso_formacion_archivo?.[0],
      'del tiempo del curso de formación'
    );
    const previousInstitutionEvidence = data.proviene_otra_institucion === 'SI'
      ? validatePreviousInstitutionEvidence(uploads.antecedentes_institucion_archivo?.[0])
      : null;
    const tituloFormacion = validateCareerHistoryPdf(
      uploads.titulo_formacion_archivo?.[0],
      'del título de formación'
    );
    if (!comunicadoDicipol) {
      throw createFormError('Adjunta el comunicado DICIPOL de ingreso a la carrera policial.');
    }
    const carnetFrente = validateCarnetImage(uploads.carnet_patria_frente?.[0], 'frente');
    const carnetReverso = validateCarnetImage(uploads.carnet_patria_reverso?.[0], 'reverso');
    if (Boolean(carnetFrente) !== Boolean(carnetReverso)) {
      throw createFormError('Adjunta las fotos del frente y reverso del Carnet de la Patria.');
    }
    if (Boolean(data.carnet_patria_codigo) !== Boolean(carnetFrente)) {
      throw createFormError('Para registrar el Carnet de la Patria, indica el código y serial y adjunta ambas fotos.');
    }
    const carnetFiles = { frente: carnetFrente, reverso: carnetReverso };
    const savedCarnetFiles = {};
    storedDicipolFilename = comunicadoDicipol.filename;
    saveDicipolFile(comunicadoDicipol);
    for (const [side, file] of Object.entries(carnetFiles)) {
      if (!file) continue;
      storedCarnetFilenames.push(file.filename);
      saveCarnetFile(file);
      savedCarnetFiles[side] = file;
    }
    if (partidaNacimiento) {
      storedBirthCertificateFilename = partidaNacimiento.filename;
      saveBirthCertificateFile(partidaNacimiento);
    }
    if (formacionMilitar) {
      storedMilitaryTrainingFilename = formacionMilitar.filename;
      saveMilitaryTrainingFile(formacionMilitar);
    }
    if (tituloFormacion) {
      storedAcademicFilename = tituloFormacion.filename;
      saveAcademicFile(tituloFormacion);
    }
    if (previousInstitutionEvidence) {
      storedPreviousInstitutionFilename = previousInstitutionEvidence.filename;
      saveCareerHistoryFile(previousInstitutionEvidence);
    }
    for (const file of [
      tiempoFuncionPolicial,
      tiempoCursoFormacion,
      ...additionalCourses.map(({ archivo }) => archivo)
    ]) {
      if (!file) continue;
      storedCareerHistoryFilenames.push(file.filename);
      saveCareerHistoryFile(file);
    }
    const exists = db.prepare('SELECT id FROM oficiales WHERE cedula = ?').get(data.cedula);
    if (exists) {
      throw createFormError('La cédula ya está registrada.');
    }

    const oficialId = db.transaction(() => {
    const insertOficial = db.prepare(`
      INSERT INTO oficiales (
        cedula, apellidos, nombres, sexo, edad, fecha_nacimiento, lugar_nacimiento,
        nacimiento_estado, nacimiento_municipio, nacimiento_parroquia,
        partida_nacimiento_archivo, partida_nacimiento_nombre, partida_nacimiento_tipo,
        grupo_sanguineo, estado_civil, rif, carnet_patria,
        carnet_patria_codigo, carnet_patria_serial,
        carnet_patria_frente_archivo, carnet_patria_frente_nombre, carnet_patria_frente_tipo,
        carnet_patria_reverso_archivo, carnet_patria_reverso_nombre, carnet_patria_reverso_tipo,
        direccion,
        direccion_estado, direccion_municipio, direccion_parroquia, direccion_descripcion,
        correo, telefono_movil, telefono_fijo, centro_votacion, centro_votacion_estado,
        centro_votacion_municipio, centro_votacion_parroquia, centro_votacion_direccion,
        talla_zapato, talla_zapato_sistema, talla_camisa, talla_pantalon, talla_cinturon, talla_gorra, estatura,
        peso, contextura, tipo_piel, color_ojos, tatuajes, cicatriz
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const result = insertOficial.run(
      data.cedula,
      data.apellidos,
      data.nombres,
      data.sexo,
      data.edad || null,
      data.fecha_nacimiento || null,
      data.lugar_nacimiento || null,
      data.nacimiento_estado || null,
      data.nacimiento_municipio || null,
      data.nacimiento_parroquia || null,
      partidaNacimiento?.filename || null,
      partidaNacimiento?.originalName || null,
      partidaNacimiento?.mimetype || null,
      data.grupo_sanguineo || null,
      data.estado_civil || null,
      data.rif || null,
      data.carnet_patria || null,
      data.carnet_patria_codigo || null,
      data.carnet_patria_serial || null,
      savedCarnetFiles.frente?.filename || null,
      savedCarnetFiles.frente?.originalName || null,
      savedCarnetFiles.frente?.mimetype || null,
      savedCarnetFiles.reverso?.filename || null,
      savedCarnetFiles.reverso?.originalName || null,
      savedCarnetFiles.reverso?.mimetype || null,
      data.direccion || null,
      data.direccion_estado || null,
      data.direccion_municipio || null,
      data.direccion_parroquia || null,
      data.direccion_descripcion || null,
      data.correo || null,
      data.telefono_movil || null,
      data.telefono_fijo || null,
      data.centro_votacion || null,
      data.centro_votacion_estado || null,
      data.centro_votacion_municipio || null,
      data.centro_votacion_parroquia || null,
      data.centro_votacion_direccion || null,
      data.talla_zapato || null,
      data.talla_zapato_sistema || null,
      data.talla_camisa || null,
      data.talla_pantalon || null,
      data.talla_cinturon || null,
      data.talla_gorra || 'Talla Única',
      data.estatura || null,
      data.peso || null,
      data.contextura_corporal || data.contextura || null,
      data.tipo_piel || null,
      data.color_ojos || null,
      data.tatuajes || null,
      data.cicatriz || null
    );

    const newOfficialId = Number(result.lastInsertRowid);

    db.prepare(`INSERT INTO datos_profesionales (
      oficial_id, rango, estatus_actual, desarrollo_carrera, credencial_unica,
      fecha_ingreso, fecha_egreso_funcion_policial, proviene_otra_institucion,
      institucion_anterior, antecedentes_institucion,
      antecedentes_institucion_archivo, antecedentes_institucion_nombre, antecedentes_institucion_tipo,
      fecha_ingreso_dicipol,
      comunicado_dicipol_archivo, comunicado_dicipol_nombre, comunicado_dicipol_tipo,
      comunicado_dicipol_fecha_documento, comunicado_dicipol_fecha_vencimiento,
      curso_formacion, fecha_ingreso_administracion, anos_servicio_publico,
      formacion_militar, formacion_militar_archivo, formacion_militar_nombre,
      formacion_militar_tipo, documentacion_ingreso, tiempo_curso_formacion,
      fecha_ingreso_curso_formacion, fecha_egreso_curso_formacion,
      tiempo_curso_formacion_archivo, tiempo_curso_formacion_nombre, tiempo_curso_formacion_tipo,
      tiempo_funcion_policial, tiempo_funcion_policial_archivo,
      tiempo_funcion_policial_nombre, tiempo_funcion_policial_tipo,
      nivel_academico, grado_academico, lugar_estudio,
      especialidades, estatus_estudio, segunda_carrera, centro_formacion,
      titulo_formacion, institucion, fecha_ingreso_academico, fecha_egreso_academico,
      titulo_formacion_archivo, titulo_formacion_nombre, titulo_formacion_tipo
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
    )
    `).run(
      newOfficialId,
      data.rango || null,
      data.estatus_actual || 'Activo',
      data.desarrollo_carrera || null,
      data.credencial_unica || null,
      data.fecha_ingreso || null,
      data.fecha_egreso_funcion_policial || null,
      data.proviene_otra_institucion,
      data.institucion_anterior || null,
      data.antecedentes_institucion || null,
      previousInstitutionEvidence?.filename || null,
      previousInstitutionEvidence?.originalName || null,
      previousInstitutionEvidence?.mimetype || null,
      data.fecha_ingreso_dicipol,
      comunicadoDicipol.filename,
      comunicadoDicipol.originalName,
      comunicadoDicipol.mimetype,
      data.comunicado_dicipol_fecha_documento,
      data.comunicado_dicipol_fecha_vencimiento,
      data.curso_formacion || null,
      data.fecha_ingreso_publica || null,
      data.anos_servicio_publico === null ? null : String(data.anos_servicio_publico),
      data.formacion_militar || null,
      formacionMilitar?.filename || null,
      formacionMilitar?.originalName || null,
      formacionMilitar?.mimetype || null,
      data.documentacion_ingreso || null,
      data.tiempo_curso_formacion || null,
      data.fecha_ingreso_curso_formacion || null,
      data.fecha_egreso_curso_formacion || null,
      tiempoCursoFormacion?.filename || null,
      tiempoCursoFormacion?.originalName || null,
      tiempoCursoFormacion?.mimetype || null,
      data.tiempo_funcion_policial || null,
      tiempoFuncionPolicial?.filename || null,
      tiempoFuncionPolicial?.originalName || null,
      tiempoFuncionPolicial?.mimetype || null,
      data.nivel_academico || null,
      data.grado_academico || null,
      data.lugar_estudio || null,
      data.especialidades || null,
      data.estatus_estudio || null,
      data.segunda_carrera || null,
      data.centro_formacion || null,
      data.titulo_formacion || null,
      data.institucion || null,
      data.fecha_ingreso_academico,
      data.fecha_egreso_academico,
      tituloFormacion?.filename || null,
      tituloFormacion?.originalName || null,
      tituloFormacion?.mimetype || null
    );

    db.prepare(`INSERT INTO condicion_vulnerable (
      oficial_id, area, tipo_vivienda, gravedad_inmueble, cantidad_nucleos_familiares,
      cantidad_personas_vivienda, cantidad_hijos, personas_tercera_edad,
      personas_condicion_medica, descripcion_condiciones_medicas_cargo, reseña_amenaza
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      newOfficialId,
      data.area || null,
      data.tipo_vivienda || null,
      data.gravedad_inmueble || null,
      data.nucleos_familiares || null,
      data.personas_vivienda || null,
      data.cantidad_hijos || null,
      data.mayores_cargo || null,
      data.personas_condicion_medica || null,
      data.descripcion_condiciones_medicas_cargo,
      data.resena_amenaza || null
    );

    const insertAdditionalCourse = db.prepare(`
      INSERT INTO cursos_formacion_adicionales (
        oficial_id, nombre, fecha_ingreso, fecha_egreso, archivo, archivo_nombre, archivo_tipo
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    for (const course of additionalCourses) {
      insertAdditionalCourse.run(
        newOfficialId,
        course.nombre,
        course.fechaIngreso,
        course.fechaEgreso,
        course.archivo.filename,
        course.archivo.originalName,
        course.archivo.mimetype
      );
    }

    db.prepare('INSERT INTO condicion_medica (oficial_id, patologia_medica, alergias) VALUES (?, ?, ?)').run(
      newOfficialId,
      data.patologia_medica || null,
      data.alergias || null
    );

    db.prepare(`INSERT INTO contacto_emergencia (
      oficial_id, nombres_apellidos_familiar, direccion, telefono, parentesco,
      direccion_estado, direccion_municipio, direccion_parroquia, direccion_descripcion
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      newOfficialId,
      data.contacto_nombre || null,
      data.contacto_direccion_completa || null,
      data.contacto_telefono || null,
      data.contacto_parentesco || null,
      data.contacto_estado || null,
      data.contacto_municipio || null,
      data.contacto_parroquia || null,
      data.contacto_direccion || null
    );
    const insertAdditionalEmergencyContact = db.prepare(`
      INSERT INTO contactos_emergencia_adicionales (
        oficial_id, nombres_apellidos_familiar, direccion_estado, direccion_municipio,
        direccion_parroquia, direccion_descripcion, telefono, parentesco
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const contact of additionalEmergencyContacts) {
      insertAdditionalEmergencyContact.run(
        newOfficialId, contact.nombre, contact.estado, contact.municipio,
        contact.parroquia, contact.direccion, contact.telefono, contact.parentesco
      );
    }
    return newOfficialId;
    })();

    storedDicipolFilename = null;
    storedBirthCertificateFilename = null;
    storedMilitaryTrainingFilename = null;
    storedAcademicFilename = null;
    storedPreviousInstitutionFilename = null;
    storedCareerHistoryFilenames.length = 0;
    storedCarnetFilenames.length = 0;
    res.redirect(`/expedientes/${oficialId}?saved=1`);
  } catch (error) {
    if (storedDicipolFilename) removeDicipolFile(storedDicipolFilename);
    if (storedBirthCertificateFilename) removeBirthCertificateFile(storedBirthCertificateFilename);
    if (storedMilitaryTrainingFilename) removeMilitaryTrainingFile(storedMilitaryTrainingFilename);
    if (storedAcademicFilename) removeAcademicFile(storedAcademicFilename);
    if (storedPreviousInstitutionFilename) removeCareerHistoryFile(storedPreviousInstitutionFilename);
    storedCareerHistoryFilenames.forEach(removeCareerHistoryFile);
    storedCarnetFilenames.forEach(removeCarnetFile);
    const isFormError = error.status === 400;
    if (!isFormError) console.error('Error al registrar oficial:', error);
    res.status(isFormError ? 400 : 500).render('registrar', {
      title: 'Registrar Oficial',
      estados: getGeographyStates(),
      contactosAdicionales: additionalEmergencyContacts,
      contactosAdicionalesTiene: req.body?.contactos_adicionales_tiene || '',
      error: isFormError
        ? error.message
        : 'No se pudo guardar el expediente. Inténtalo nuevamente o contacta al administrador.'
    });
  } finally {
    db.close();
  }
});

// Rutas SQLite para consultar expedientes, listar administración y editar datos personales
app.get('/expedientes', (req, res) => {
  const db = getDatabase();
  try {
    const search = String(req.query.q || '').trim();
    const oficiales = search
      ? db.prepare(`
          SELECT o.id, o.cedula, o.nombres, o.apellidos, o.sexo, o.telefono_movil, p.rango,
                 CASE p.estatus_actual
                   WHEN 'Licencia' THEN 'Reposo'
                   WHEN 'Comisión' THEN 'Comisiones'
                   WHEN 'Comision' THEN 'Comisiones'
                   ELSE p.estatus_actual
                 END AS estatus_actual,
                 (SELECT COUNT(*) FROM documentos_expediente d
                  WHERE d.oficial_id=o.id AND d.fecha_vencimiento<=date('now', '+30 days'))
                  + CASE WHEN p.comunicado_dicipol_archivo IS NOT NULL
                    AND (p.comunicado_dicipol_fecha_vencimiento IS NULL
                      OR p.comunicado_dicipol_fecha_vencimiento<=date('now', '+30 days'))
                    THEN 1 ELSE 0 END AS documentos_alerta
          FROM oficiales o
          LEFT JOIN datos_profesionales p ON p.oficial_id = o.id
          WHERE o.cedula LIKE ? OR o.nombres LIKE ? OR o.apellidos LIKE ?
          ORDER BY o.id DESC
        `).all(`%${search}%`, `%${search}%`, `%${search}%`)
      : db.prepare(officerListQuery).all();
    res.render('expedientes', { title: 'Expedientes de Oficiales', oficiales, search });
  } finally { db.close(); }
});

app.get('/expedientes/:id/comunicado-dicipol', requireAuth, (req, res, next) => {
  const db = getDatabase();
  try {
    const record = db.prepare(`
      SELECT comunicado_dicipol_archivo, comunicado_dicipol_nombre, comunicado_dicipol_tipo
      FROM datos_profesionales WHERE oficial_id=?
    `).get(req.params.id);
    if (!record?.comunicado_dicipol_archivo
      || !isAllowedPrivateFilename(record.comunicado_dicipol_archivo)
      || !getPrivateFileMimeType(record.comunicado_dicipol_archivo, record.comunicado_dicipol_tipo)) {
      return res.status(404).send('No se encontró el comunicado DICIPOL.');
    }
    const filePath = path.join(dicipolUploadDirectory, record.comunicado_dicipol_archivo);
    if (!existsSync(filePath)) return res.status(404).send('El archivo del comunicado no está disponible.');
    sendPrivateFileInline(res, next, filePath, record.comunicado_dicipol_archivo, record.comunicado_dicipol_tipo);
  } finally {
    db.close();
  }
});

app.get('/expedientes/:id/antecedentes-institucion', requireAuth, (req, res, next) => {
  const db = getDatabase();
  try {
    const record = db.prepare(`
      SELECT antecedentes_institucion_archivo, antecedentes_institucion_nombre,
        antecedentes_institucion_tipo
      FROM datos_profesionales WHERE oficial_id=?
    `).get(req.params.id);
    const mimeType = getPrivateFileMimeType(
      record?.antecedentes_institucion_archivo,
      record?.antecedentes_institucion_tipo
    );
    if (!record?.antecedentes_institucion_archivo
      || !isAllowedPrivateFilename(record.antecedentes_institucion_archivo)
      || !['application/pdf', 'image/jpeg', 'image/png'].includes(mimeType)) {
      return res.status(404).send('No se encontró el respaldo de antecedentes de la institución anterior.');
    }
    const filePath = path.join(careerHistoryUploadDirectory, record.antecedentes_institucion_archivo);
    if (!existsSync(filePath)) return res.status(404).send('El archivo de antecedentes no está disponible.');
    sendPrivateFileInline(res, next, filePath, record.antecedentes_institucion_archivo, mimeType);
  } finally {
    db.close();
  }
});

app.get('/expedientes/:id/partida-nacimiento', requireAuth, (req, res, next) => {
  const db = getDatabase();
  try {
    const record = db.prepare(`
      SELECT partida_nacimiento_archivo, partida_nacimiento_nombre, partida_nacimiento_tipo
      FROM oficiales WHERE id=?
    `).get(req.params.id);
    if (!record?.partida_nacimiento_archivo
      || !isAllowedPrivateFilename(record.partida_nacimiento_archivo)
      || !getPrivateFileMimeType(record.partida_nacimiento_archivo, record.partida_nacimiento_tipo)) {
      return res.status(404).send('No se encontró el archivo de la partida de nacimiento.');
    }
    const filePath = path.join(birthCertificateUploadDirectory, record.partida_nacimiento_archivo);
    if (!existsSync(filePath)) return res.status(404).send('El archivo de la partida de nacimiento no está disponible.');
    sendPrivateFileInline(res, next, filePath, record.partida_nacimiento_archivo, record.partida_nacimiento_tipo);
  } finally {
    db.close();
  }
});

app.get('/expedientes/:id/formacion-militar', requireAuth, (req, res, next) => {
  const db = getDatabase();
  try {
    const record = db.prepare(`
      SELECT formacion_militar_archivo, formacion_militar_nombre, formacion_militar_tipo
      FROM datos_profesionales WHERE oficial_id=?
    `).get(req.params.id);
    if (!record?.formacion_militar_archivo
      || !isAllowedPrivateFilename(record.formacion_militar_archivo)
      || !getPrivateFileMimeType(record.formacion_militar_archivo, record.formacion_militar_tipo)) {
      return res.status(404).send('No se encontró el archivo de formación militar.');
    }
    const filePath = path.join(militaryTrainingUploadDirectory, record.formacion_militar_archivo);
    if (!existsSync(filePath)) return res.status(404).send('El archivo de formación militar no está disponible.');
    sendPrivateFileInline(res, next, filePath, record.formacion_militar_archivo, record.formacion_militar_tipo);
  } finally {
    db.close();
  }
});

app.get('/expedientes/:id/titulo-formacion', requireAuth, (req, res, next) => {
  const db = getDatabase();
  try {
    const record = db.prepare(`
      SELECT titulo_formacion_archivo, titulo_formacion_nombre, titulo_formacion_tipo
      FROM datos_profesionales WHERE oficial_id=?
    `).get(req.params.id);
    if (!record?.titulo_formacion_archivo
      || !/^[0-9a-f-]+\.pdf$/i.test(record.titulo_formacion_archivo)
      || !getPrivateFileMimeType(record.titulo_formacion_archivo, record.titulo_formacion_tipo)) {
      return res.status(404).send('No se encontró el PDF del título de formación.');
    }
    const filePath = path.join(academicUploadDirectory, record.titulo_formacion_archivo);
    if (!existsSync(filePath)) return res.status(404).send('El PDF del título de formación no está disponible.');
    sendPrivateFileInline(res, next, filePath, record.titulo_formacion_archivo, record.titulo_formacion_tipo);
  } finally {
    db.close();
  }
});

app.get('/expedientes/:id/trayectoria-policial/:documento', requireAuth, (req, res, next) => {
  const documents = {
    'tiempo-funcion-policial': {
      filename: 'tiempo_funcion_policial_archivo',
      name: 'tiempo_funcion_policial_nombre',
      type: 'tiempo_funcion_policial_tipo',
      fallback: 'tiempo-funcion-policial'
    },
    'tiempo-curso-formacion': {
      filename: 'tiempo_curso_formacion_archivo',
      name: 'tiempo_curso_formacion_nombre',
      type: 'tiempo_curso_formacion_tipo',
      fallback: 'tiempo-curso-formacion'
    }
  };
  const document = documents[req.params.documento];
  if (!document) return res.status(404).send('No se encontró el PDF de trayectoria policial.');
  const db = getDatabase();
  try {
    const record = db.prepare(`
      SELECT ${document.filename} AS archivo, ${document.name} AS archivo_nombre,
        ${document.type} AS archivo_tipo
      FROM datos_profesionales WHERE oficial_id=?
    `).get(req.params.id);
    if (!record?.archivo || !/^[0-9a-f-]+\.pdf$/i.test(record.archivo)
      || !getPrivateFileMimeType(record.archivo, record.archivo_tipo)) {
      return res.status(404).send('No se encontró el PDF de trayectoria policial.');
    }
    const filePath = path.join(careerHistoryUploadDirectory, record.archivo);
    if (!existsSync(filePath)) return res.status(404).send('El PDF de trayectoria policial no está disponible.');
    sendPrivateFileInline(res, next, filePath, record.archivo, record.archivo_tipo);
  } finally {
    db.close();
  }
});

app.get('/expedientes/:id/cursos-formacion-adicionales/:courseId/documento', requireAuth, (req, res, next) => {
  const db = getDatabase();
  try {
    const course = db.prepare(`
      SELECT archivo, archivo_nombre, archivo_tipo FROM cursos_formacion_adicionales
      WHERE id=? AND oficial_id=?
    `).get(req.params.courseId, req.params.id);
    if (!course?.archivo || !/^[0-9a-f-]+\.pdf$/i.test(course.archivo)
      || !getPrivateFileMimeType(course.archivo, course.archivo_tipo)) {
      return res.status(404).send('No se encontró el PDF del curso de formación.');
    }
    const filePath = path.join(careerHistoryUploadDirectory, course.archivo);
    if (!existsSync(filePath)) return res.status(404).send('El PDF del curso de formación no está disponible.');
    sendPrivateFileInline(res, next, filePath, course.archivo, course.archivo_tipo);
  } finally {
    db.close();
  }
});

app.get('/expedientes/:id/carnet-patria/:side', requireAuth, (req, res, next) => {
  const columns = {
    frente: ['carnet_patria_frente_archivo', 'carnet_patria_frente_nombre', 'carnet_patria_frente_tipo'],
    reverso: ['carnet_patria_reverso_archivo', 'carnet_patria_reverso_nombre', 'carnet_patria_reverso_tipo']
  };
  const selectedColumns = Object.hasOwn(columns, req.params.side) ? columns[req.params.side] : null;
  if (!selectedColumns) return res.status(404).send('No se encontró la foto del carnet.');
  const db = getDatabase();
  try {
    const record = db.prepare(`
      SELECT ${selectedColumns[0]} AS archivo, ${selectedColumns[1]} AS archivo_nombre,
        ${selectedColumns[2]} AS archivo_tipo
      FROM oficiales WHERE id=?
    `).get(req.params.id);
    if (!record?.archivo || !/^[0-9a-f-]+\.(jpg|jpeg|png)$/i.test(record.archivo)
      || !getPrivateFileMimeType(record.archivo, record.archivo_tipo)) {
      return res.status(404).send('No se encontró la foto del carnet.');
    }
    const filePath = path.join(carnetUploadDirectory, record.archivo);
    if (!existsSync(filePath)) return res.status(404).send('La foto del carnet no está disponible.');
    sendPrivateFileInline(res, next, filePath, record.archivo, record.archivo_tipo);
  } finally {
    db.close();
  }
});

app.get('/expedientes/:id/documentos/:documentId', requireAuth, (req, res, next) => {
  const db = getDatabase();
  try {
    const record = db.prepare(`
      SELECT archivo, archivo_nombre, archivo_tipo FROM documentos_expediente
      WHERE id=? AND oficial_id=?
    `).get(req.params.documentId, req.params.id);
    if (!record || !isAllowedPrivateFilename(record.archivo)
      || !getPrivateFileMimeType(record.archivo, record.archivo_tipo)) {
      return res.status(404).send('No se encontró el documento del expediente.');
    }
    const filePath = path.join(documentUploadDirectory, record.archivo);
    if (!existsSync(filePath)) return res.status(404).send('El archivo del documento no está disponible.');
    sendPrivateFileInline(res, next, filePath, record.archivo, record.archivo_tipo);
  } finally {
    db.close();
  }
});

const filterOfficialsBySearch = (officials, search) => {
  const query = String(search || '').trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleUpperCase('es');
  if (!query) return officials;
  return officials.filter((official) => [official.cedula, official.nombres, official.apellidos]
    .join(' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleUpperCase('es')
    .includes(query));
};

const clasificarOficialPendiente = (oficial) => {
  const pendingModules = getPendingModuleLabels(oficial);
  const completion = Math.round(((6 - pendingModules.length) / 6) * 100);
  return {
    ...oficial,
    pendiente: pendingModules.length > 0,
    pendingModules,
    completitud: Math.max(0, completion)
  };
};

app.get('/administrar', (req, res) => {
  const db = getDatabase();
  try {
    const filtro = String(req.query.estado || 'todos').trim().toLocaleLowerCase('es');
    const search = String(req.query.q || '').trim();
    const todosLosOficiales = db.prepare(officerListQuery).all();
    const oficialesFiltrados = filterOfficialsBySearch(todosLosOficiales, search);
    const oficiales = filtro === 'todos'
      ? oficialesFiltrados
      : oficialesFiltrados.filter((oficial) => {
          if (filtro === 'activos') return ['Activo', 'ACTIVO'].includes(oficial.estatus_actual);
          if (filtro === 'reposo') return ['Reposo', 'Licencia'].includes(oficial.estatus_actual);
          if (filtro === 'vacaciones') return oficial.estatus_actual === 'Vacaciones';
          if (filtro === 'comisiones') return ['Comisiones', 'Comisión', 'Comision'].includes(oficial.estatus_actual);
          return true;
        });
    const auditoriaRegistros = todosLosOficiales.map(clasificarOficialPendiente);
    const adminNotice = req.session?.adminNotice || null;
    if (req.session) delete req.session.adminNotice;
    res.render('administrar', {
      title: 'Administrar Datos',
      adminNotice,
      oficiales,
      filtro,
      search,
      registrosPendientes: auditoriaRegistros.filter((oficial) => oficial.pendiente).length,
      totalTodos: todosLosOficiales.length,
      totalActivos: todosLosOficiales.filter((oficial) => ['Activo', 'ACTIVO'].includes(oficial.estatus_actual)).length,
      totalReposo: todosLosOficiales.filter((oficial) => ['Reposo', 'Licencia'].includes(oficial.estatus_actual)).length,
      totalVacaciones: todosLosOficiales.filter((oficial) => oficial.estatus_actual === 'Vacaciones').length,
      totalComisiones: todosLosOficiales.filter((oficial) => ['Comisiones', 'Comisión', 'Comision'].includes(oficial.estatus_actual)).length
    });
  } finally { db.close(); }
});

app.post('/administrar/:id/eliminar', requireAuth, (req, res) => {
  const db = getDatabase();
  try {
    const officialId = Number(req.params.id);
    if (!Number.isSafeInteger(officialId) || officialId < 1) {
      return res.redirect('/administrar');
    }

    const personal = db.prepare(`
      SELECT partida_nacimiento_archivo, carnet_patria_frente_archivo, carnet_patria_reverso_archivo
      FROM oficiales WHERE id=?
    `).get(officialId);
    if (!personal) return res.redirect('/administrar');

    const professional = db.prepare(`
      SELECT comunicado_dicipol_archivo, formacion_militar_archivo,
             tiempo_funcion_policial_archivo, tiempo_curso_formacion_archivo,
             antecedentes_institucion_archivo,
             titulo_formacion_archivo
      FROM datos_profesionales WHERE oficial_id=?
    `).get(officialId) || {};
    const additionalCourses = db.prepare(`
      SELECT archivo FROM cursos_formacion_adicionales WHERE oficial_id=?
    `).all(officialId);
    const documents = db.prepare(`
      SELECT archivo FROM documentos_expediente WHERE oficial_id=?
    `).all(officialId);

    db.prepare('DELETE FROM oficiales WHERE id=?').run(officialId);

    removeBirthCertificateFile(personal.partida_nacimiento_archivo);
    removeCarnetFile(personal.carnet_patria_frente_archivo);
    removeCarnetFile(personal.carnet_patria_reverso_archivo);
    removeDicipolFile(professional.comunicado_dicipol_archivo);
    removeMilitaryTrainingFile(professional.formacion_militar_archivo);
    removeCareerHistoryFile(professional.tiempo_funcion_policial_archivo);
    removeCareerHistoryFile(professional.tiempo_curso_formacion_archivo);
    removeCareerHistoryFile(professional.antecedentes_institucion_archivo);
    removeAcademicFile(professional.titulo_formacion_archivo);
    additionalCourses.forEach((course) => removeCareerHistoryFile(course.archivo));
    documents.forEach((document) => removeExpedienteFile(document.archivo));

    req.session.adminNotice = { type: 'success', message: 'Oficial eliminado correctamente.' };
    res.redirect('/administrar');
  } catch (error) {
    console.error('No se pudo eliminar el oficial:', error);
    req.session.adminNotice = { type: 'error', message: 'No se pudo eliminar el oficial. Inténtalo nuevamente.' };
    res.redirect('/administrar');
  } finally {
    db.close();
  }
});

app.get('/administrar/filtro', (req, res) => {
  const db = getDatabase();
  try {
    const filtro = String(req.query.estado || 'todos').trim().toLocaleLowerCase('es');
    const search = String(req.query.q || '').trim();
    const todosLosOficiales = db.prepare(officerListQuery).all();
    const oficialesFiltrados = filterOfficialsBySearch(todosLosOficiales, search);
    const oficiales = filtro === 'todos'
      ? oficialesFiltrados
      : oficialesFiltrados.filter((oficial) => {
          if (filtro === 'activos') return ['Activo', 'ACTIVO'].includes(oficial.estatus_actual);
          if (filtro === 'reposo') return ['Reposo', 'Licencia'].includes(oficial.estatus_actual);
          if (filtro === 'vacaciones') return oficial.estatus_actual === 'Vacaciones';
          if (filtro === 'comisiones') return ['Comisiones', 'Comisión', 'Comision'].includes(oficial.estatus_actual);
          return true;
        });
    res.json({
      success: true,
      filtro,
      oficiales,
      totales: {
        todos: todosLosOficiales.length,
        activos: todosLosOficiales.filter((oficial) => ['Activo', 'ACTIVO'].includes(oficial.estatus_actual)).length,
        reposo: todosLosOficiales.filter((oficial) => ['Reposo', 'Licencia'].includes(oficial.estatus_actual)).length,
        vacaciones: todosLosOficiales.filter((oficial) => oficial.estatus_actual === 'Vacaciones').length,
        comisiones: todosLosOficiales.filter((oficial) => ['Comisiones', 'Comisión', 'Comision'].includes(oficial.estatus_actual)).length
      }
    });
  } finally { db.close(); }
});

app.get('/administrar/pendientes', (req, res) => {
  const db = getDatabase();
  try {
    const search = String(req.query.q || '').trim();
    const pendientes = db.prepare(officerListQuery).all()
      .map(clasificarOficialPendiente)
      .filter((oficial) => oficial.pendiente);
    const resultados = filterOfficialsBySearch(pendientes, search);
    res.render('registros-pendientes', {
      title: 'Registros Incompletos',
      pendientes: resultados,
      search
    });
  } finally { db.close(); }
});

app.get('/expedientes/inactivos', (req, res) => {
  const db = getDatabase();
  try {
    const filtro = String(req.query.estado || 'todos').trim().toLocaleLowerCase('es');
    const search = String(req.query.q || '').trim();
    const allInactive = db.prepare(officerListQuery).all().filter((oficial) =>
      ['Reposo', 'Vacaciones', 'Comisiones', 'Licencia', 'Comisión', 'Comision', 'Baja administrativa']
        .includes(oficial.estatus_actual)
    );
    const oficialesFiltrados = filterOfficialsBySearch(allInactive, search);
    const oficiales = filtro === 'todos'
      ? oficialesFiltrados
      : oficialesFiltrados.filter((oficial) => {
          if (filtro === 'reposo') return ['Reposo', 'Licencia'].includes(oficial.estatus_actual);
          if (filtro === 'vacaciones') return oficial.estatus_actual === 'Vacaciones';
          if (filtro === 'comisiones') return ['Comisiones', 'Comisión', 'Comision'].includes(oficial.estatus_actual);
          return true;
        });
    res.render('oficiales-inactivos', {
      title: 'Oficiales fuera de activo',
      oficiales,
      filtro,
      search,
      todos: allInactive.length,
      reposo: allInactive.filter((oficial) => ['Reposo', 'Licencia'].includes(oficial.estatus_actual)).length,
      vacaciones: allInactive.filter((oficial) => oficial.estatus_actual === 'Vacaciones').length,
      comisiones: allInactive.filter((oficial) => ['Comisiones', 'Comisión', 'Comision'].includes(oficial.estatus_actual)).length
    });
  } finally { db.close(); }
});

app.get('/expedientes/activos', (req, res) => {
  const db = getDatabase();
  try {
    const search = String(req.query.q || '').trim();
    const activos = db.prepare(officerListQuery).all().filter((oficial) =>
      ['Activo', 'ACTIVO'].includes(oficial.estatus_actual)
    );
    const oficiales = filterOfficialsBySearch(activos, search);
    res.render('oficiales-activos', {
      title: 'Oficiales activos',
      oficiales,
      search
    });
  } finally { db.close(); }
});

app.get('/expedientes/:id', (req, res) => {
  const db = getDatabase();
  try {
    const oficial = db.prepare(`
      SELECT o.*, p.rango,
             CASE p.estatus_actual
               WHEN 'Licencia' THEN 'Reposo'
               WHEN 'Comisión' THEN 'Comisiones'
               WHEN 'Comision' THEN 'Comisiones'
               ELSE p.estatus_actual
             END AS estatus_actual,
             p.credencial_unica, p.fecha_ingreso, p.fecha_egreso_funcion_policial,
             p.curso_formacion,
             p.fecha_ingreso_dicipol, p.comunicado_dicipol_archivo,
             p.comunicado_dicipol_nombre, p.comunicado_dicipol_tipo,
             p.comunicado_dicipol_fecha_documento,
             p.comunicado_dicipol_fecha_vencimiento,
             p.fecha_ingreso_administracion, p.anos_servicio_publico,
             p.formacion_militar, p.formacion_militar_archivo, p.formacion_militar_nombre,
             p.formacion_militar_tipo,
             p.institucion_anterior,
             p.antecedentes_institucion, p.antecedentes_institucion_archivo,
             p.antecedentes_institucion_nombre, p.antecedentes_institucion_tipo,
             p.tiempo_funcion_policial,
             p.tiempo_funcion_policial_archivo, p.tiempo_funcion_policial_nombre,
             p.tiempo_funcion_policial_tipo,
             p.fecha_ingreso_curso_formacion, p.fecha_egreso_curso_formacion,
             p.tiempo_curso_formacion, p.tiempo_curso_formacion_archivo,
             p.tiempo_curso_formacion_nombre, p.tiempo_curso_formacion_tipo,
             p.nivel_academico, p.grado_academico, p.lugar_estudio,
             p.especialidades, p.estatus_estudio, p.segunda_carrera,
             p.centro_formacion, p.titulo_formacion, p.institucion,
             p.fecha_ingreso_academico, p.fecha_egreso_academico,
             p.titulo_formacion_archivo, p.titulo_formacion_nombre, p.titulo_formacion_tipo,
             p.documentacion_ingreso, p.proviene_otra_institucion,
             p.anos_funcion_policial, p.anos_curso_formacion,
             p.anos_formacion_academica
      FROM oficiales o
      LEFT JOIN datos_profesionales p ON p.oficial_id = o.id
      WHERE o.id = ?
    `).get(req.params.id);
    if (!oficial) return res.redirect('/expedientes');
    oficial.anos_servicio_publico = calculatePublicServiceYears(oficial.fecha_ingreso_administracion);
    if (oficial.anos_funcion_policial === null || oficial.anos_funcion_policial === undefined) {
      const isActive = String(oficial.estatus_actual || '').trim().toLocaleUpperCase('es') === 'ACTIVO';
      const today = new Date();
      const todayValue = `${today.getUTCFullYear()}-${String(today.getUTCMonth() + 1).padStart(2, '0')}-${String(today.getUTCDate()).padStart(2, '0')}`;
      const endDate = isActive ? todayValue : oficial.fecha_egreso_funcion_policial;
      oficial.anos_funcion_policial = calculateCompleteYears(oficial.fecha_ingreso, endDate);
    }
    if (oficial.anos_curso_formacion === null || oficial.anos_curso_formacion === undefined) {
      oficial.anos_curso_formacion = calculateCompleteYears(
        oficial.fecha_ingreso_curso_formacion,
        oficial.fecha_egreso_curso_formacion,
        true
      );
    }
    if (oficial.anos_formacion_academica === null || oficial.anos_formacion_academica === undefined) {
      oficial.anos_formacion_academica = calculateCompleteYears(
        oficial.fecha_ingreso_academico,
        oficial.fecha_egreso_academico,
        true
      );
    }
    const emergencia = db.prepare('SELECT * FROM contacto_emergencia WHERE oficial_id=?').get(req.params.id) || {};
    const vulnerable = db.prepare('SELECT * FROM condicion_vulnerable WHERE oficial_id=?').get(req.params.id) || {};
    const medica = db.prepare('SELECT * FROM condicion_medica WHERE oficial_id=?').get(req.params.id) || {};
    const documentos = getDocumentsForOfficer(db, req.params.id);
    const cursosAdicionales = db.prepare(`
      SELECT id, oficial_id, nombre, fecha_ingreso, fecha_egreso, archivo_nombre, archivo_tipo
      FROM cursos_formacion_adicionales WHERE oficial_id=? ORDER BY fecha_ingreso, id
    `).all(req.params.id);
    const contactosAdicionales = db.prepare(`
      SELECT nombres_apellidos_familiar, direccion_estado, direccion_municipio,
        direccion_parroquia, direccion_descripcion, telefono, parentesco
      FROM contactos_emergencia_adicionales WHERE oficial_id=? ORDER BY id
    `).all(req.params.id);
    res.render('expediente-detalle', {
      title: 'Detalle de Oficial',
      oficial,
      emergencia,
      vulnerable,
      medica,
      vulnerable,
      medica,
      documentos,
      cursosAdicionales,
      contactosAdicionales,
      saved: req.query.saved === '1'
    });
  } finally { db.close(); }
});

app.get('/administrar/:id', (req, res) => {
  const db = getDatabase();
  try {
    const oficial = db.prepare(`
      SELECT o.*, v.area, v.tipo_vivienda, v.gravedad_inmueble,
             v.cantidad_nucleos_familiares AS nucleos_familiares,
             v.cantidad_personas_vivienda AS personas_vivienda,
             v.cantidad_hijos,
             v.personas_tercera_edad AS mayores_cargo,
             v.personas_condicion_medica, v.descripcion_condiciones_medicas_cargo,
             v.reseña_amenaza AS resena_amenaza,
             p.rango, p.estatus_actual, p.credencial_unica, p.fecha_ingreso,
             p.fecha_ingreso_administracion, p.anos_servicio_publico,
             p.formacion_militar, p.formacion_militar_archivo, p.formacion_militar_nombre,
             p.formacion_militar_tipo,
             p.proviene_otra_institucion, p.institucion_anterior,
             p.antecedentes_institucion, p.antecedentes_institucion_archivo,
             p.antecedentes_institucion_nombre, p.antecedentes_institucion_tipo,
             p.tiempo_funcion_policial,
             p.tiempo_funcion_policial_archivo, p.tiempo_funcion_policial_nombre,
             p.tiempo_funcion_policial_tipo,
             p.fecha_egreso_funcion_policial, p.fecha_ingreso_dicipol,
             p.fecha_ingreso_curso_formacion, p.fecha_egreso_curso_formacion,
             p.tiempo_curso_formacion, p.tiempo_curso_formacion_archivo,
             p.tiempo_curso_formacion_nombre, p.tiempo_curso_formacion_tipo,
             p.nivel_academico, p.grado_academico, p.lugar_estudio,
             p.especialidades, p.estatus_estudio, p.segunda_carrera,
             p.centro_formacion, p.titulo_formacion, p.institucion,
             p.fecha_ingreso_academico, p.fecha_egreso_academico,
             p.titulo_formacion_archivo, p.titulo_formacion_nombre, p.titulo_formacion_tipo,
             p.comunicado_dicipol_archivo, p.comunicado_dicipol_nombre,
             p.comunicado_dicipol_tipo, p.comunicado_dicipol_fecha_documento,
             p.comunicado_dicipol_fecha_vencimiento
      FROM oficiales o
      LEFT JOIN datos_profesionales p ON p.oficial_id = o.id
      LEFT JOIN condicion_vulnerable v ON v.oficial_id = o.id
      WHERE o.id = ?
    `).get(req.params.id);
    if (!oficial) return res.redirect('/administrar');
    oficial.anos_servicio_publico = calculatePublicServiceYears(oficial.fecha_ingreso_administracion);
    const emergencia = db.prepare('SELECT * FROM contacto_emergencia WHERE oficial_id=?').get(req.params.id) || {};
    const contactosAdicionales = db.prepare(`
      SELECT nombres_apellidos_familiar, direccion_estado, direccion_municipio,
        direccion_parroquia, direccion_descripcion, telefono, parentesco
      FROM contactos_emergencia_adicionales WHERE oficial_id=? ORDER BY id
    `).all(req.params.id);
    const cursosAdicionales = db.prepare(`
      SELECT id, nombre, fecha_ingreso, fecha_egreso, archivo_nombre, archivo_tipo
      FROM cursos_formacion_adicionales WHERE oficial_id=? ORDER BY fecha_ingreso, id
    `).all(req.params.id);
    const condicionMedica = db.prepare('SELECT patologia_medica, alergias FROM condicion_medica WHERE oficial_id=?').get(req.params.id) || {};
    res.render('editar-oficial', {
      title: 'Editar Oficial',
      oficial: {
        ...oficial,
        patologia_medica: condicionMedica.patologia_medica || '',
        alergias: condicionMedica.alergias || ''
      },
      emergencia,
      contactosAdicionales,
      contactosAdicionalesTiene: contactosAdicionales.length ? 'si' : 'no',
      cursosAdicionales,
      saved: req.query.saved === '1',
      error: null,
      estados: getGeographyStates(),
      documentos: getDocumentsForOfficer(db, req.params.id),
      readonlyMode: req.query.ver === '1',
      carnetSaved: req.query.carnetSaved === '1',
      carnetError: req.query.carnetError === 'invalid'
        ? 'Verifica que las fotos sean JPG o PNG y no superen los 10 MB.'
        : req.query.carnetError === 'save'
          ? 'No se pudieron guardar las fotos. Inténtalo nuevamente.'
          : null,
      documentSaved: req.query.documentSaved === '1',
      documentError: req.query.documentError === 'invalid'
        ? 'Completa los datos del documento y adjunta un archivo válido.'
        : req.query.documentError === 'save'
          ? 'No se pudo guardar el documento. Inténtalo nuevamente.'
          : null,
      activeModule: [...officialModuleOrder, 'documentos'].includes(req.query.module) ? req.query.module : 'personal',
      moduleSaved: officialModuleOrder.includes(req.query.moduleSaved) ? req.query.moduleSaved : null
    });
  } finally { db.close(); }
});

app.post('/administrar/:id/modulo/:module', parseDicipolUpload, (req, res) => {
  const db = getDatabase();
  try {
    if (req.dicipolUploadError) throw req.dicipolUploadError;
    const result = saveOfficialModule(db, req.params.module, Number(req.params.id), req.body || {}, req.files || {});
    res.json({
      success: true,
      message: result.nextModule
        ? `Módulo guardado con éxito. Continúa con ${result.nextModule}.`
        : 'Todos los módulos se guardaron con éxito.',
      officialId: result.officialId,
      nextModule: result.nextModule,
      nextUrl: result.nextModule
        ? `/administrar/${result.officialId}?module=${result.nextModule}&moduleSaved=${req.params.module}`
        : null,
      finished: !result.nextModule
    });
  } catch (error) {
    if (error.status !== 400) console.error('Error al guardar módulo del oficial:', error);
    res.status(error.status === 400 ? 400 : 500).json({
      success: false,
      message: error.status === 400 ? error.message : 'No se pudo guardar el módulo. Inténtalo nuevamente.'
    });
  } finally {
    db.close();
  }
});

app.post('/administrar/:id/documentos', requireAuth, parseDocumentUpload, (req, res) => {
  const db = getDatabase();
  let storedFilename = null;
  try {
    if (req.documentUploadError) throw req.documentUploadError;
    const official = db.prepare('SELECT id FROM oficiales WHERE id=?').get(req.params.id);
    if (!official) return res.redirect('/administrar');

    const name = String(req.body.nombre_documento || '').trim();
    if (!name || name.length > 120) {
      throw createFormError('Indica un nombre para el documento (máximo 120 caracteres).');
    }
    const documentDate = validateOptionalDate(req.body.fecha_documento, 'documento');
    const expiryDate = validateOptionalDate(req.body.fecha_vencimiento, 'vencimiento', { allowFuture: true });
    if (!documentDate || !expiryDate) {
      throw createFormError('Indica la fecha del documento y su fecha de vencimiento.');
    }
    if (expiryDate < documentDate) {
      throw createFormError('La fecha de vencimiento no puede ser anterior a la fecha del documento.');
    }
    const file = validateExpedienteFile(req.file);
    if (!file) throw createFormError('Adjunta un PDF o archivo multimedia compatible.');

    storedFilename = file.filename;
    saveExpedienteFile(file);
    db.prepare(`
      INSERT INTO documentos_expediente (
        oficial_id, nombre, fecha_documento, fecha_vencimiento,
        archivo, archivo_nombre, archivo_tipo
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      official.id, name, documentDate, expiryDate,
      file.filename, file.originalName, file.mimetype
    );
    storedFilename = null;
    res.redirect(`/administrar/${official.id}?module=documentos&documentSaved=1`);
  } catch (error) {
    if (storedFilename) removeExpedienteFile(storedFilename);
    if (error.status !== 400) console.error('Error al adjuntar documento al expediente:', error);
    const errorCode = error.status === 400 ? 'invalid' : 'save';
    res.redirect(`/administrar/${req.params.id}?module=documentos&documentError=${errorCode}`);
  } finally {
    db.close();
  }
});

app.post('/administrar/:id/carnet-patria', requireAuth, parseDicipolUpload, (req, res) => {
  const db = getDatabase();
  const storedFiles = [];
  const previousFiles = [];
  try {
    if (req.dicipolUploadError) throw req.dicipolUploadError;
    const uploads = req.files || {};
    const newFiles = {
      frente: validateCarnetImage(uploads.carnet_patria_frente?.[0], 'frente'),
      reverso: validateCarnetImage(uploads.carnet_patria_reverso?.[0], 'reverso')
    };
    if (!newFiles.frente && !newFiles.reverso) {
      throw createFormError('Adjunta al menos una foto del Carnet de la Patria.');
    }
    const existing = db.prepare(`
      SELECT carnet_patria_frente_archivo, carnet_patria_reverso_archivo
      FROM oficiales WHERE id=?
    `).get(req.params.id);
    if (!existing) return res.redirect('/administrar');

    const updates = [];
    const values = [];
    for (const [side, file] of Object.entries(newFiles)) {
      if (!file) continue;
      const prefix = `carnet_patria_${side}`;
      saveCarnetFile(file);
      storedFiles.push(file.filename);
      updates.push(`${prefix}_archivo=?`, `${prefix}_nombre=?`, `${prefix}_tipo=?`);
      values.push(file.filename, file.originalName, file.mimetype);
      const previousFilename = existing[`${prefix}_archivo`];
      if (previousFilename) previousFiles.push(previousFilename);
    }
    db.prepare(`UPDATE oficiales SET ${updates.join(', ')} WHERE id=?`).run(...values, req.params.id);
    storedFiles.length = 0;
    previousFiles.forEach(removeCarnetFile);
    res.redirect(`/administrar/${req.params.id}?carnetSaved=1`);
  } catch (error) {
    storedFiles.forEach(removeCarnetFile);
    if (error.status !== 400) console.error('Error al actualizar las fotos del Carnet de la Patria:', error);
    res.redirect(`/administrar/${req.params.id}?carnetError=${error.status === 400 ? 'invalid' : 'save'}`);
  } finally {
    db.close();
  }
});

app.post('/administrar/:id', parseDicipolUpload, (req, res) => {
  const db = getDatabase();
  let storedDicipolFilename = null;
  let previousDicipolFilename = null;
  let storedBirthCertificateFilename = null;
  let previousBirthCertificateFilename = null;
  let storedMilitaryTrainingFilename = null;
  let previousMilitaryTrainingFilename = null;
  let storedAcademicFilename = null;
  let previousAcademicFilename = null;
  let storedPreviousInstitutionFilename = null;
  let previousInstitutionFilename = null;
  const storedCareerHistoryFilenames = [];
  const previousCareerHistoryFilenames = [];
  let additionalEmergencyContacts = extractAdditionalEmergencyContacts(req.body || {});
  try {
    if (req.dicipolUploadError) throw req.dicipolUploadError;
    const data = normalizeOfficialData(req.body || {});
    const existingShoeSize = db.prepare(`
      SELECT talla_zapato, talla_zapato_sistema, talla_camisa FROM oficiales WHERE id=?
    `).get(req.params.id);
    if (!existingShoeSize) return res.redirect('/administrar');
    const existingVulnerability = db.prepare(`
      SELECT tipo_vivienda, gravedad_inmueble
      FROM condicion_vulnerable WHERE oficial_id=?
    `).get(req.params.id);
    data.tipo_vivienda = normalizeHousingType(data.tipo_vivienda, existingVulnerability?.tipo_vivienda);
    data.gravedad_inmueble = normalizePropertySeverity(
      data.gravedad_inmueble,
      existingVulnerability?.gravedad_inmueble
    );
    normalizeVulnerableCounts(data);
    additionalEmergencyContacts = normalizeAdditionalEmergencyContacts(data, additionalEmergencyContacts);
    Object.assign(data, normalizeShoeSize(data, existingShoeSize));
    Object.assign(data, normalizeShirtSize(data, existingShoeSize));
    Object.assign(data, normalizePantsSize(data));
    Object.assign(data, normalizeBeltSize(data));
    const additionalCourses = normalizeAdditionalTrainingCourses(
      req.body || {},
      req.files?.curso_adicional_archivo || []
    );
    if (!data.fecha_ingreso_dicipol) {
      throw createFormError('Indica la fecha de ingreso a la carrera policial según el comunicado DICIPOL.');
    }
    const partidaNacimiento = validateBirthCertificateFile(req.files?.partida_nacimiento_archivo?.[0]);
    if (partidaNacimiento) {
      const currentBirthCertificate = db.prepare(`
        SELECT partida_nacimiento_archivo FROM oficiales WHERE id=?
      `).get(req.params.id);
      if (!currentBirthCertificate) return res.redirect('/administrar');
      previousBirthCertificateFilename = currentBirthCertificate.partida_nacimiento_archivo;
      storedBirthCertificateFilename = partidaNacimiento.filename;
      saveBirthCertificateFile(partidaNacimiento);
    }
    const formacionMilitar = validateMilitaryTrainingFile(
      req.files?.formacion_militar_archivo?.[0]
    );
    if (formacionMilitar) {
      const currentMilitaryTraining = db.prepare(`
        SELECT formacion_militar_archivo FROM datos_profesionales WHERE oficial_id=?
      `).get(req.params.id);
      if (!currentMilitaryTraining) return res.redirect('/administrar');
      previousMilitaryTrainingFilename = currentMilitaryTraining.formacion_militar_archivo;
      storedMilitaryTrainingFilename = formacionMilitar.filename;
      saveMilitaryTrainingFile(formacionMilitar);
    }
    const currentCareerHistory = db.prepare(`
      SELECT tiempo_funcion_policial_archivo, tiempo_curso_formacion_archivo,
        antecedentes_institucion_archivo, antecedentes_institucion_nombre,
        antecedentes_institucion_tipo
      FROM datos_profesionales WHERE oficial_id=?
    `).get(req.params.id);
    if (!currentCareerHistory) return res.redirect('/administrar');
    previousInstitutionFilename = currentCareerHistory.antecedentes_institucion_archivo;
    const previousInstitutionEvidence = data.proviene_otra_institucion === 'SI'
      ? validatePreviousInstitutionEvidence(req.files?.antecedentes_institucion_archivo?.[0])
      : null;
    if (previousInstitutionEvidence) {
      storedPreviousInstitutionFilename = previousInstitutionEvidence.filename;
      saveCareerHistoryFile(previousInstitutionEvidence);
    }
    const savedPreviousInstitutionEvidence = data.proviene_otra_institucion === 'SI'
      ? previousInstitutionEvidence || {
          filename: currentCareerHistory.antecedentes_institucion_archivo,
          originalName: currentCareerHistory.antecedentes_institucion_nombre,
          mimetype: currentCareerHistory.antecedentes_institucion_tipo
        }
      : null;
    const careerHistoryFiles = [
      {
        file: validateCareerHistoryPdf(
          req.files?.tiempo_funcion_policial_archivo?.[0],
          'del tiempo de función policial'
        ),
        currentFilename: currentCareerHistory.tiempo_funcion_policial_archivo
      },
      {
        file: validateCareerHistoryPdf(
          req.files?.tiempo_curso_formacion_archivo?.[0],
          'del tiempo del curso de formación'
        ),
        currentFilename: currentCareerHistory.tiempo_curso_formacion_archivo
      }
    ];
    for (const { file, currentFilename } of careerHistoryFiles) {
      if (!file) continue;
      saveCareerHistoryFile(file);
      storedCareerHistoryFilenames.push(file.filename);
      if (currentFilename) previousCareerHistoryFilenames.push(currentFilename);
    }
    const academicTitle = validateCareerHistoryPdf(
      req.files?.titulo_formacion_archivo?.[0],
      'del título de formación'
    );
    const currentAcademicTitle = db.prepare(`
      SELECT titulo_formacion_archivo FROM datos_profesionales WHERE oficial_id=?
    `).get(req.params.id);
    if (!currentAcademicTitle) return res.redirect('/administrar');
    previousAcademicFilename = currentAcademicTitle.titulo_formacion_archivo;
    if (academicTitle) {
      saveAcademicFile(academicTitle);
      storedAcademicFilename = academicTitle.filename;
    }
    for (const course of additionalCourses) {
      saveCareerHistoryFile(course.archivo);
      storedCareerHistoryFilenames.push(course.archivo.filename);
    }
    if (!data.comunicado_dicipol_fecha_documento || !data.comunicado_dicipol_fecha_vencimiento) {
      throw createFormError('Indica la fecha del documento y su fecha de vencimiento.');
    }
    const existingDicipol = db.prepare(`
      SELECT comunicado_dicipol_archivo, comunicado_dicipol_nombre, comunicado_dicipol_tipo,
        comunicado_dicipol_fecha_documento, comunicado_dicipol_fecha_vencimiento
      FROM datos_profesionales WHERE oficial_id=?
    `).get(req.params.id);
    if (!existingDicipol) return res.redirect('/administrar');
    const comunicadoDicipol = validateDicipolFile(req.files?.comunicado_dicipol?.[0]);
    if (!comunicadoDicipol && !existingDicipol.comunicado_dicipol_archivo) {
      throw createFormError('Adjunta el comunicado DICIPOL de ingreso a la carrera policial.');
    }
    if (comunicadoDicipol) {
      storedDicipolFilename = comunicadoDicipol.filename;
      previousDicipolFilename = existingDicipol.comunicado_dicipol_archivo;
      saveDicipolFile(comunicadoDicipol);
    }
    const document = comunicadoDicipol || {
      filename: existingDicipol.comunicado_dicipol_archivo,
      originalName: existingDicipol.comunicado_dicipol_nombre,
      mimetype: existingDicipol.comunicado_dicipol_tipo
    };
    db.transaction(() => {
      db.prepare(`UPDATE oficiales SET cedula=?, apellidos=?, nombres=?, sexo=?, edad=?, fecha_nacimiento=?,
        lugar_nacimiento=?, nacimiento_estado=?, nacimiento_municipio=?, nacimiento_parroquia=?,
        direccion=?, direccion_estado=?, direccion_municipio=?, direccion_parroquia=?, direccion_descripcion=?,
        centro_votacion=?, centro_votacion_estado=?, centro_votacion_municipio=?, centro_votacion_parroquia=?,
        centro_votacion_direccion=?, talla_zapato=?, talla_zapato_sistema=?, talla_camisa=?,
        talla_pantalon=?, talla_cinturon=?,
        contextura=?, tipo_piel=?, color_ojos=?, tatuajes=?, cicatriz=?,
        rif=?, carnet_patria=?, carnet_patria_codigo=?, carnet_patria_serial=?,
        partida_nacimiento_archivo=COALESCE(?, partida_nacimiento_archivo),
        partida_nacimiento_nombre=COALESCE(?, partida_nacimiento_nombre),
        partida_nacimiento_tipo=COALESCE(?, partida_nacimiento_tipo),
        correo=?, telefono_movil=?,
        telefono_fijo=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`).run(
        data.cedula, data.apellidos, data.nombres, req.body.sexo,
        data.edad || null, data.fecha_nacimiento, data.lugar_nacimiento || null,
        data.nacimiento_estado || null, data.nacimiento_municipio || null, data.nacimiento_parroquia || null,
        data.direccion, data.direccion_estado || null, data.direccion_municipio || null,
        data.direccion_parroquia || null, data.direccion_descripcion || null,
        data.centro_votacion || null, data.centro_votacion_estado || null,
        data.centro_votacion_municipio || null, data.centro_votacion_parroquia || null,
        data.centro_votacion_direccion || null, data.talla_zapato || null,
        data.talla_zapato_sistema || null, data.talla_camisa || null,
        data.talla_pantalon || null,
        data.talla_cinturon || null,
        data.contextura || null, data.tipo_piel || null,
        data.color_ojos || null, data.tatuajes || null, data.cicatriz || null,
        data.rif, data.carnet_patria_serial || null, data.carnet_patria_codigo || null,
        data.carnet_patria_serial || null,
        partidaNacimiento?.filename || null, partidaNacimiento?.originalName || null,
        partidaNacimiento?.mimetype || null,
        data.correo, data.telefono_movil, data.telefono_fijo, req.params.id
      );
      db.prepare(`UPDATE datos_profesionales SET rango=?, estatus_actual=?, fecha_ingreso=?,
        fecha_ingreso_administracion=?, anos_servicio_publico=?,
        formacion_militar_archivo=COALESCE(?, formacion_militar_archivo),
        formacion_militar_nombre=COALESCE(?, formacion_militar_nombre),
        formacion_militar_tipo=COALESCE(?, formacion_militar_tipo),
        fecha_egreso_funcion_policial=?,
        proviene_otra_institucion=?, institucion_anterior=?, antecedentes_institucion=?,
        antecedentes_institucion_archivo=?, antecedentes_institucion_nombre=?, antecedentes_institucion_tipo=?,
        tiempo_funcion_policial=?,
        tiempo_funcion_policial_archivo=COALESCE(?, tiempo_funcion_policial_archivo),
        tiempo_funcion_policial_nombre=COALESCE(?, tiempo_funcion_policial_nombre),
        tiempo_funcion_policial_tipo=COALESCE(?, tiempo_funcion_policial_tipo),
        tiempo_curso_formacion=?, fecha_ingreso_curso_formacion=?, fecha_egreso_curso_formacion=?,
        tiempo_curso_formacion_archivo=COALESCE(?, tiempo_curso_formacion_archivo),
        tiempo_curso_formacion_nombre=COALESCE(?, tiempo_curso_formacion_nombre),
        tiempo_curso_formacion_tipo=COALESCE(?, tiempo_curso_formacion_tipo),
        nivel_academico=?, grado_academico=?, lugar_estudio=?, especialidades=?,
        estatus_estudio=?, segunda_carrera=?, centro_formacion=?, titulo_formacion=?,
        institucion=?, fecha_ingreso_academico=?, fecha_egreso_academico=?,
        titulo_formacion_archivo=COALESCE(?, titulo_formacion_archivo),
        titulo_formacion_nombre=COALESCE(?, titulo_formacion_nombre),
        titulo_formacion_tipo=COALESCE(?, titulo_formacion_tipo),
        fecha_ingreso_dicipol=?, comunicado_dicipol_archivo=?,
        comunicado_dicipol_nombre=?, comunicado_dicipol_tipo=?,
        comunicado_dicipol_fecha_documento=?, comunicado_dicipol_fecha_vencimiento=?
        WHERE oficial_id=?`).run(
        data.rango, data.estatus_actual, data.fecha_ingreso, data.fecha_ingreso_publica,
        data.anos_servicio_publico === null ? null : String(data.anos_servicio_publico),
        formacionMilitar?.filename || null, formacionMilitar?.originalName || null,
        formacionMilitar?.mimetype || null,
        data.fecha_egreso_funcion_policial,
        data.proviene_otra_institucion,
        data.institucion_anterior, data.antecedentes_institucion,
        savedPreviousInstitutionEvidence?.filename || null,
        savedPreviousInstitutionEvidence?.originalName || null,
        savedPreviousInstitutionEvidence?.mimetype || null,
        data.tiempo_funcion_policial,
        careerHistoryFiles[0].file?.filename || null,
        careerHistoryFiles[0].file?.originalName || null,
        careerHistoryFiles[0].file?.mimetype || null,
        data.tiempo_curso_formacion,
        data.fecha_ingreso_curso_formacion,
        data.fecha_egreso_curso_formacion,
        careerHistoryFiles[1].file?.filename || null,
        careerHistoryFiles[1].file?.originalName || null,
        careerHistoryFiles[1].file?.mimetype || null,
        data.nivel_academico || null, data.grado_academico || null,
        data.lugar_estudio || null, data.especialidades || null,
        data.estatus_estudio || null, data.segunda_carrera || null,
        data.centro_formacion || null, data.titulo_formacion || null,
        data.institucion || null, data.fecha_ingreso_academico,
        data.fecha_egreso_academico,
        academicTitle?.filename || null, academicTitle?.originalName || null,
        academicTitle?.mimetype || null,
        data.fecha_ingreso_dicipol, document.filename, document.originalName, document.mimetype,
        data.comunicado_dicipol_fecha_documento, data.comunicado_dicipol_fecha_vencimiento,
        req.params.id
      );
      db.prepare(`INSERT INTO condicion_vulnerable (
        oficial_id, area, tipo_vivienda, gravedad_inmueble, cantidad_nucleos_familiares,
        cantidad_personas_vivienda, cantidad_hijos, personas_tercera_edad,
        personas_condicion_medica, descripcion_condiciones_medicas_cargo, reseña_amenaza
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(oficial_id) DO UPDATE SET
        area=excluded.area, tipo_vivienda=excluded.tipo_vivienda,
        gravedad_inmueble=excluded.gravedad_inmueble,
        cantidad_nucleos_familiares=excluded.cantidad_nucleos_familiares,
        cantidad_personas_vivienda=excluded.cantidad_personas_vivienda,
        cantidad_hijos=excluded.cantidad_hijos,
        personas_tercera_edad=excluded.personas_tercera_edad,
        personas_condicion_medica=excluded.personas_condicion_medica,
        descripcion_condiciones_medicas_cargo=excluded.descripcion_condiciones_medicas_cargo,
        reseña_amenaza=excluded.reseña_amenaza
      `).run(
        req.params.id, data.area || null, data.tipo_vivienda,
        data.gravedad_inmueble, data.nucleos_familiares || null,
        data.personas_vivienda || null, data.cantidad_hijos,
        data.mayores_cargo, data.personas_condicion_medica,
        data.descripcion_condiciones_medicas_cargo,
        data.resena_amenaza || null
      );
      db.prepare(`INSERT INTO condicion_medica (
        oficial_id, patologia_medica, alergias
      ) VALUES (?, ?, ?)
      ON CONFLICT(oficial_id) DO UPDATE SET
        patologia_medica=excluded.patologia_medica,
        alergias=excluded.alergias
      `).run(req.params.id, data.patologia_medica || null, data.alergias || null);
      db.prepare(`INSERT INTO contacto_emergencia (
        oficial_id, nombres_apellidos_familiar, direccion, telefono, parentesco,
        direccion_estado, direccion_municipio, direccion_parroquia, direccion_descripcion
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(oficial_id) DO UPDATE SET
        nombres_apellidos_familiar=excluded.nombres_apellidos_familiar,
        direccion=excluded.direccion, telefono=excluded.telefono, parentesco=excluded.parentesco,
        direccion_estado=excluded.direccion_estado, direccion_municipio=excluded.direccion_municipio,
        direccion_parroquia=excluded.direccion_parroquia, direccion_descripcion=excluded.direccion_descripcion
      `).run(
        req.params.id, data.contacto_nombre || null, data.contacto_direccion_completa || null,
        data.contacto_telefono || null, data.contacto_parentesco || null,
        data.contacto_estado || null, data.contacto_municipio || null, data.contacto_parroquia || null,
        data.contacto_direccion || null
      );
      const replaceAdditionalEmergencyContacts = db.transaction(() => {
        db.prepare('DELETE FROM contactos_emergencia_adicionales WHERE oficial_id=?').run(req.params.id);
        const insertContact = db.prepare(`
          INSERT INTO contactos_emergencia_adicionales (
            oficial_id, nombres_apellidos_familiar, direccion_estado, direccion_municipio,
            direccion_parroquia, direccion_descripcion, telefono, parentesco
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const contact of additionalEmergencyContacts) {
          insertContact.run(
            req.params.id, contact.nombre, contact.estado, contact.municipio,
            contact.parroquia, contact.direccion, contact.telefono, contact.parentesco
          );
        }
      });
      replaceAdditionalEmergencyContacts();
      const insertAdditionalCourse = db.prepare(`
        INSERT INTO cursos_formacion_adicionales (
          oficial_id, nombre, fecha_ingreso, fecha_egreso, archivo, archivo_nombre, archivo_tipo
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      for (const course of additionalCourses) {
        insertAdditionalCourse.run(
          req.params.id,
          course.nombre,
          course.fechaIngreso,
          course.fechaEgreso,
          course.archivo.filename,
          course.archivo.originalName,
          course.archivo.mimetype
        );
      }
    })();
    storedDicipolFilename = null;
    storedBirthCertificateFilename = null;
    storedMilitaryTrainingFilename = null;
    storedAcademicFilename = null;
    storedPreviousInstitutionFilename = null;
    if (previousDicipolFilename) removeDicipolFile(previousDicipolFilename);
    if (previousBirthCertificateFilename) removeBirthCertificateFile(previousBirthCertificateFilename);
    if (previousMilitaryTrainingFilename) removeMilitaryTrainingFile(previousMilitaryTrainingFilename);
    if (academicTitle && previousAcademicFilename) removeAcademicFile(previousAcademicFilename);
    if (previousInstitutionFilename
      && previousInstitutionFilename !== savedPreviousInstitutionEvidence?.filename) {
      removeCareerHistoryFile(previousInstitutionFilename);
    }
    previousCareerHistoryFilenames.forEach(removeCareerHistoryFile);
    storedCareerHistoryFilenames.length = 0;
    res.redirect(`/administrar/${req.params.id}?saved=1`);
  } catch (error) {
    if (storedDicipolFilename) removeDicipolFile(storedDicipolFilename);
    if (storedBirthCertificateFilename) removeBirthCertificateFile(storedBirthCertificateFilename);
    if (storedMilitaryTrainingFilename) removeMilitaryTrainingFile(storedMilitaryTrainingFilename);
    if (storedAcademicFilename) removeAcademicFile(storedAcademicFilename);
    if (storedPreviousInstitutionFilename) removeCareerHistoryFile(storedPreviousInstitutionFilename);
    storedCareerHistoryFilenames.forEach(removeCareerHistoryFile);
    const isFormError = error.status === 400;
    if (!isFormError) console.error('Error al actualizar oficial:', error);
    const oficial = db.prepare(`
      SELECT o.*, v.area, v.tipo_vivienda, v.gravedad_inmueble,
             v.cantidad_nucleos_familiares AS nucleos_familiares,
             v.cantidad_personas_vivienda AS personas_vivienda,
             v.cantidad_hijos,
             v.personas_tercera_edad AS mayores_cargo,
             v.personas_condicion_medica, v.descripcion_condiciones_medicas_cargo,
             v.reseña_amenaza AS resena_amenaza,
             p.rango, p.estatus_actual, p.credencial_unica, p.fecha_ingreso,
             p.fecha_ingreso_administracion, p.anos_servicio_publico,
             p.formacion_militar, p.formacion_militar_archivo, p.formacion_militar_nombre,
             p.proviene_otra_institucion, p.institucion_anterior,
             p.antecedentes_institucion, p.tiempo_funcion_policial,
             p.tiempo_funcion_policial_archivo, p.tiempo_funcion_policial_nombre,
             p.fecha_egreso_funcion_policial, p.fecha_ingreso_dicipol,
             p.fecha_ingreso_curso_formacion, p.fecha_egreso_curso_formacion,
             p.tiempo_curso_formacion, p.tiempo_curso_formacion_archivo,
             p.tiempo_curso_formacion_nombre,
             p.nivel_academico, p.grado_academico, p.lugar_estudio,
             p.especialidades, p.estatus_estudio, p.segunda_carrera,
             p.centro_formacion, p.titulo_formacion, p.institucion,
             p.fecha_ingreso_academico, p.fecha_egreso_academico,
             p.titulo_formacion_archivo, p.titulo_formacion_nombre,
             p.comunicado_dicipol_archivo, p.comunicado_dicipol_nombre,
             p.comunicado_dicipol_tipo, p.comunicado_dicipol_fecha_documento,
             p.comunicado_dicipol_fecha_vencimiento
      FROM oficiales o
      LEFT JOIN datos_profesionales p ON p.oficial_id = o.id
      LEFT JOIN condicion_vulnerable v ON v.oficial_id = o.id
      WHERE o.id = ?
    `).get(req.params.id);
    if (!oficial) return res.redirect('/administrar');
    const emergencia = db.prepare('SELECT * FROM contacto_emergencia WHERE oficial_id=?').get(req.params.id) || {};
    const contactosAdicionales = db.prepare(`
      SELECT nombres_apellidos_familiar, direccion_estado, direccion_municipio,
        direccion_parroquia, direccion_descripcion, telefono, parentesco
      FROM contactos_emergencia_adicionales WHERE oficial_id=? ORDER BY id
    `).all(req.params.id);
    const cursosAdicionales = db.prepare(`
      SELECT id, nombre, fecha_ingreso, fecha_egreso, archivo_nombre
      FROM cursos_formacion_adicionales WHERE oficial_id=? ORDER BY fecha_ingreso, id
    `).all(req.params.id);
    res.status(isFormError ? 400 : 500).render('editar-oficial', {
      title: 'Editar Oficial',
      oficial,
      emergencia,
      contactosAdicionales: additionalEmergencyContacts.length ? additionalEmergencyContacts : contactosAdicionales,
      contactosAdicionalesTiene: req.body?.contactos_adicionales_tiene
        || (contactosAdicionales.length ? 'si' : 'no'),
      cursosAdicionales,
      saved: false,
      estados: getGeographyStates(),
      documentos: getDocumentsForOfficer(db, req.params.id),
      carnetSaved: false,
      carnetError: null,
      documentSaved: false,
      documentError: null,
      error: isFormError
        ? error.message
        : 'No se pudieron guardar los cambios. Inténtalo nuevamente o contacta al administrador.'
    });
  } finally {
    db.close();
  }
});

// ── Manejo de errores (siempre al final) ─────────────────────
app.use(notFound);
app.use(errorHandler);

export default app;
