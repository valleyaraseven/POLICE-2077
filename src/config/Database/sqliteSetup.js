import Database from 'better-sqlite3';
import { mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import crypto from 'node:crypto';

const dataDirectory = join(process.cwd(), 'data');
const databasePath = join(dataDirectory, 'oficiales.db');

if (!existsSync(dataDirectory)) {
  mkdirSync(dataDirectory, { recursive: true });
}

const hashPassword = (password) => crypto.createHash('sha256').update(password).digest('hex');

const db = new Database(databasePath);
db.pragma('foreign_keys = ON');
db.pragma('journal_mode = WAL');

const schema = `
CREATE TABLE IF NOT EXISTS oficiales (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cedula TEXT NOT NULL UNIQUE,
  apellidos TEXT NOT NULL,
  nombres TEXT NOT NULL,
  sexo TEXT,
  edad INTEGER,
  fecha_nacimiento TEXT,
  lugar_nacimiento TEXT,
  nacimiento_estado TEXT,
  nacimiento_municipio TEXT,
  nacimiento_parroquia TEXT,
  partida_nacimiento TEXT,
  partida_nacimiento_archivo TEXT,
  partida_nacimiento_nombre TEXT,
  partida_nacimiento_tipo TEXT,
  grupo_sanguineo TEXT,
  estado_civil TEXT,
  rif TEXT,
  carnet_patria TEXT,
  carnet_patria_codigo TEXT,
  carnet_patria_serial TEXT,
  carnet_patria_frente_archivo TEXT,
  carnet_patria_frente_nombre TEXT,
  carnet_patria_frente_tipo TEXT,
  carnet_patria_reverso_archivo TEXT,
  carnet_patria_reverso_nombre TEXT,
  carnet_patria_reverso_tipo TEXT,
  direccion TEXT,
  direccion_estado TEXT,
  direccion_municipio TEXT,
  direccion_parroquia TEXT,
  direccion_descripcion TEXT,
  correo TEXT,
  telefono_movil TEXT,
  telefono_fijo TEXT,
  centro_votacion TEXT,
  centro_votacion_estado TEXT,
  centro_votacion_municipio TEXT,
  centro_votacion_parroquia TEXT,
  centro_votacion_direccion TEXT,
  talla_zapato TEXT,
  talla_zapato_sistema TEXT,
  talla_camisa TEXT,
  talla_pantalon TEXT,
  talla_cinturon TEXT,
  talla_gorra TEXT DEFAULT 'Talla Única',
  estatura REAL,
  peso REAL,
  contextura TEXT,
  tipo_piel TEXT,
  color_ojos TEXT,
  tatuajes TEXT,
  cicatriz TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS datos_profesionales (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  oficial_id INTEGER NOT NULL UNIQUE,
  rango TEXT,
  estatus_actual TEXT,
  desarrollo_carrera TEXT,
  credencial_unica TEXT UNIQUE,
  fecha_ingreso TEXT,
  proviene_otra_institucion TEXT,
  institucion_anterior TEXT,
  antecedentes_institucion TEXT,
  fecha_egreso_funcion_policial TEXT,
  fecha_ingreso_dicipol TEXT,
  comunicado_dicipol_archivo TEXT,
  comunicado_dicipol_nombre TEXT,
  comunicado_dicipol_tipo TEXT,
  comunicado_dicipol_fecha_documento TEXT,
  comunicado_dicipol_fecha_vencimiento TEXT,
  curso_formacion TEXT,
  fecha_ingreso_administracion TEXT,
  anos_servicio_publico TEXT,
  anos_funcion_policial TEXT,
  anos_curso_formacion TEXT,
  anos_formacion_academica TEXT,
  formacion_militar TEXT,
  formacion_militar_archivo TEXT,
  formacion_militar_nombre TEXT,
  formacion_militar_tipo TEXT,
  documentacion_ingreso TEXT,
  tiempo_curso_formacion TEXT,
  fecha_ingreso_curso_formacion TEXT,
  fecha_egreso_curso_formacion TEXT,
  tiempo_curso_formacion_archivo TEXT,
  tiempo_curso_formacion_nombre TEXT,
  tiempo_curso_formacion_tipo TEXT,
  tiempo_funcion_policial TEXT,
  tiempo_funcion_policial_archivo TEXT,
  tiempo_funcion_policial_nombre TEXT,
  tiempo_funcion_policial_tipo TEXT,
  nivel_academico TEXT,
  grado_academico TEXT,
  lugar_estudio TEXT,
  especialidades TEXT,
  estatus_estudio TEXT,
  segunda_carrera TEXT,
  centro_formacion TEXT,
  titulo_formacion TEXT,
  institucion TEXT,
  fecha_ingreso_academico TEXT,
  fecha_egreso_academico TEXT,
  titulo_formacion_archivo TEXT,
  titulo_formacion_nombre TEXT,
  titulo_formacion_tipo TEXT,
  FOREIGN KEY (oficial_id) REFERENCES oficiales(id) ON DELETE CASCADE
);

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

CREATE TABLE IF NOT EXISTS condicion_vulnerable (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  oficial_id INTEGER NOT NULL UNIQUE,
  area TEXT,
  tipo_vivienda TEXT,
  gravedad_inmueble TEXT,
  cantidad_nucleos_familiares INTEGER,
  cantidad_personas_vivienda INTEGER,
  cantidad_hijos INTEGER,
  personas_tercera_edad INTEGER,
  personas_condicion_medica INTEGER,
  descripcion_condiciones_medicas_cargo TEXT,
  reseña_amenaza TEXT,
  FOREIGN KEY (oficial_id) REFERENCES oficiales(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS condicion_medica (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  oficial_id INTEGER NOT NULL UNIQUE,
  patologia_medica TEXT,
  alergias TEXT,
  FOREIGN KEY (oficial_id) REFERENCES oficiales(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS contacto_emergencia (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  oficial_id INTEGER NOT NULL UNIQUE,
  nombres_apellidos_familiar TEXT,
  direccion TEXT,
  direccion_estado TEXT,
  direccion_municipio TEXT,
  direccion_parroquia TEXT,
  direccion_descripcion TEXT,
  telefono TEXT,
  parentesco TEXT,
  FOREIGN KEY (oficial_id) REFERENCES oficiales(id) ON DELETE CASCADE
);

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

CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL,
  correo TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  rol TEXT NOT NULL DEFAULT 'admin',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_oficiales_cedula ON oficiales(cedula);
CREATE INDEX IF NOT EXISTS idx_oficiales_apellidos ON oficiales(apellidos);
CREATE INDEX IF NOT EXISTS idx_datos_profesionales_rango ON datos_profesionales(rango);
CREATE INDEX IF NOT EXISTS idx_documentos_expediente_oficial ON documentos_expediente(oficial_id);
CREATE INDEX IF NOT EXISTS idx_documentos_expediente_vencimiento ON documentos_expediente(fecha_vencimiento);
CREATE INDEX IF NOT EXISTS idx_usuarios_correo ON usuarios(correo);
`;

try {
  db.exec(schema);

  const defaultAccount = db.prepare('SELECT id FROM usuarios WHERE correo = ?').get('admin@policia.local');
  if (!defaultAccount) {
    db.prepare('INSERT INTO usuarios (nombre, correo, password_hash, rol) VALUES (?, ?, ?, ?)').run(
      'Administrador',
      'admin@policia.local',
      hashPassword('123456'),
      'admin'
    );
  }

  const count = db.prepare('SELECT COUNT(*) AS total FROM oficiales').get().total;
  console.log(`Base SQLite creada: ${databasePath}`);
  console.log(`Tablas: oficiales, datos_profesionales, condicion_vulnerable, condicion_medica, contacto_emergencia, contactos_emergencia_adicionales, usuarios`);
  console.log(`Registros actuales: ${count}`);
  console.log('Cuenta demo: admin@policia.local / 123456');
} catch (error) {
  console.error('No se pudo crear la base SQLite:', error.message);
  process.exitCode = 1;
} finally {
  db.close();
}
