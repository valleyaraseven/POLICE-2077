import Database from 'better-sqlite3';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(currentDirectory, '../../../');
const dataDirectory = path.join(projectRoot, 'data');
const databasePath = path.join(dataDirectory, 'geografia.db');
const sourcePath = path.join(currentDirectory, 'venezuela-geography.json');
const geography = JSON.parse(readFileSync(sourcePath, 'utf8'));

if (!Array.isArray(geography) || geography.length === 0) {
  throw new Error('El catálogo geográfico está vacío o no tiene un formato válido.');
}

mkdirSync(dataDirectory, { recursive: true });

const db = new Database(databasePath);
db.pragma('foreign_keys = ON');

try {
  db.exec(`
    CREATE TABLE IF NOT EXISTS estados (
      id INTEGER PRIMARY KEY,
      nombre TEXT NOT NULL UNIQUE,
      codigo TEXT
    );

    CREATE TABLE IF NOT EXISTS municipios (
      id INTEGER PRIMARY KEY,
      estado_id INTEGER NOT NULL,
      nombre TEXT NOT NULL,
      UNIQUE (estado_id, nombre),
      FOREIGN KEY (estado_id) REFERENCES estados(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS parroquias (
      id INTEGER PRIMARY KEY,
      municipio_id INTEGER NOT NULL,
      nombre TEXT NOT NULL,
      UNIQUE (municipio_id, nombre),
      FOREIGN KEY (municipio_id) REFERENCES municipios(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_municipios_estado_id ON municipios(estado_id);
    CREATE INDEX IF NOT EXISTS idx_parroquias_municipio_id ON parroquias(municipio_id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_estados_codigo ON estados(codigo) WHERE codigo IS NOT NULL;
  `);

  const seed = db.transaction(() => {
    const insertState = db.prepare('INSERT OR IGNORE INTO estados (nombre, codigo) VALUES (?, ?)');
    const updateState = db.prepare('UPDATE estados SET nombre = ? WHERE codigo = ?');
    const getStateId = db.prepare('SELECT id FROM estados WHERE codigo = ? OR nombre = ?');
    const insertMunicipality = db.prepare('INSERT OR IGNORE INTO municipios (estado_id, nombre) VALUES (?, ?)');
    const getMunicipalityId = db.prepare('SELECT id FROM municipios WHERE estado_id = ? AND nombre = ?');
    const insertParish = db.prepare('INSERT OR IGNORE INTO parroquias (municipio_id, nombre) VALUES (?, ?)');

    for (const state of geography) {
      if (!state.estado || !Array.isArray(state.municipios)) {
        throw new Error('El catálogo contiene un estado sin municipios o sin nombre.');
      }

      const stateName = state.estado.trim();
      if (state.iso_31662) updateState.run(stateName, state.iso_31662);
      insertState.run(stateName, state.iso_31662 || null);
      const stateId = getStateId.get(state.iso_31662 || '', stateName)?.id;
      if (!stateId) throw new Error(`No se pudo preparar el estado ${state.estado}.`);

      for (const municipality of state.municipios) {
        if (!municipality.municipio || !Array.isArray(municipality.parroquias)) {
          throw new Error(`El municipio de ${state.estado} no tiene nombre o parroquias.`);
        }

        const municipalityName = municipality.municipio.trim();
        insertMunicipality.run(stateId, municipalityName);
        const municipalityId = getMunicipalityId.get(stateId, municipalityName)?.id;
        if (!municipalityId) throw new Error(`No se pudo preparar el municipio ${municipalityName}.`);

        for (const parish of municipality.parroquias) {
          if (typeof parish !== 'string' || !parish.trim()) {
            throw new Error(`Hay una parroquia sin nombre en ${municipalityName}.`);
          }
          insertParish.run(municipalityId, parish.trim());
        }
      }
    }
  });

  seed();

  const counts = {
    estados: db.prepare('SELECT COUNT(*) AS total FROM estados').get().total,
    municipios: db.prepare('SELECT COUNT(*) AS total FROM municipios').get().total,
    parroquias: db.prepare('SELECT COUNT(*) AS total FROM parroquias').get().total
  };
  console.log(`Catálogo geográfico listo en ${databasePath}`);
  console.log(`Estados/entidades: ${counts.estados}; municipios: ${counts.municipios}; parroquias: ${counts.parroquias}`);
} finally {
  db.close();
}
