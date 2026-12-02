import Database from 'better-sqlite3';
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { calculateCompleteYears } from '../../utils/dateDuration.js';

const dbPath = join(process.cwd(), 'data', 'oficiales.db');
if (!existsSync(dbPath)) {
  console.error('Ejecuta primero npm run db:sqlite');
  process.exit(1);
}

const db = new Database(dbPath);
db.pragma('foreign_keys = ON');
const privateRoot = join(process.cwd(), 'data', 'private');
const privateDirectories = {
  dicipol: join(privateRoot, 'dicipol'),
  birth: join(privateRoot, 'partidas-nacimiento'),
  carnet: join(privateRoot, 'carnet-patria'),
  military: join(privateRoot, 'formacion-militar'),
  career: join(privateRoot, 'trayectoria-policial'),
  academic: join(privateRoot, 'formacion-academica'),
  documents: join(privateRoot, 'expedientes')
};
Object.values(privateDirectories).forEach((directory) => mkdirSync(directory, { recursive: true }));
const generatedFiles = [];

const officers = [
  { cedula: 'V-60658970', nombres: 'Leon S', apellidos: 'Kennedy', sexo: 'Masculino', nacimiento: '1988-03-14', sangre: 'O+', civil: 'Soltero/a', rango: 'Oficial Inspector', academic: 'UNIVERSITARIO', degree: 'Licenciado en Ciencias Policiales', specialty: 'Investigación criminal', city: 'Caracas' },
  { cedula: 'V-71428635', nombres: 'Jill', apellidos: 'Valentine', sexo: 'Femenino', nacimiento: '1990-06-02', sangre: 'AB+', civil: 'Soltero/a', rango: 'Subcomisario', academic: 'UNIVERSITARIO', degree: 'Licenciada en Seguridad Ciudadana', specialty: 'Investigación criminal', city: 'Valencia' },
  { cedula: 'V-83051742', nombres: 'Honoka', apellidos: 'Tanaka', sexo: 'Femenino', nacimiento: '1998-03-24', sangre: 'A+', civil: 'Soltero/a', rango: 'Oficial Agregado', academic: 'TSU', degree: 'Técnico Superior en Servicio Policial', specialty: 'Seguridad urbana', city: 'Maracay' },
  { cedula: 'V-69240817', nombres: 'Marie', apellidos: 'Rose', sexo: 'Femenino', nacimiento: '1997-12-06', sangre: 'B+', civil: 'Soltero/a', rango: 'Detective', academic: 'UNIVERSITARIO', degree: 'Licenciada en Gestión Pública', specialty: 'Investigación criminal', city: 'Mérida' },
  { cedula: 'V-57831649', nombres: 'Mariana Isabel', apellidos: 'Fernández Rojas', sexo: 'Femenino', nacimiento: '1989-07-09', sangre: 'A-', civil: 'Casado/a', rango: 'Oficial', academic: 'UNIVERSITARIO', degree: 'Licenciada en Derecho', specialty: 'Atención comunitaria', city: 'Barquisimeto' },
  { cedula: 'V-84127503', nombres: 'Carlos Eduardo', apellidos: 'Rivas Mendoza', sexo: 'Masculino', nacimiento: '1985-05-27', sangre: 'O-', civil: 'Casado/a', rango: 'Comisario', academic: 'POSGRADO', degree: 'Especialista en Gerencia Pública', specialty: 'Dirección policial', city: 'Barinas' },
  { cedula: 'V-92365018', nombres: 'Sofía del Carmen', apellidos: 'López Castillo', sexo: 'Femenino', nacimiento: '1993-11-05', sangre: 'B-', civil: 'Soltero/a', rango: 'Oficial Inspector', academic: 'UNIVERSITARIO', degree: 'Licenciada en Criminología', specialty: 'Criminología', city: 'San Cristóbal' },
  { cedula: 'V-45982761', nombres: 'Gabriel Andrés', apellidos: 'Méndez Torres', sexo: 'Masculino', nacimiento: '1991-04-30', sangre: 'AB-', civil: 'Casado/a', rango: 'Detective', academic: 'TSU', degree: 'Técnico Superior en Investigación Penal', specialty: 'Investigación penal', city: 'Puerto Cabello' },
  { cedula: 'V-36719482', nombres: 'Valeria', apellidos: 'Castillo Pérez', sexo: 'Femenino', nacimiento: '1996-08-16', sangre: 'A+', civil: 'Soltero/a', rango: 'Oficial Agregado', academic: 'UNIVERSITARIO', degree: 'Licenciada en Administración Pública', specialty: 'Gestión pública', city: 'Maracaibo' },
  { cedula: 'V-10574836', nombres: 'Daniel Alejandro', apellidos: 'Suárez Medina', sexo: 'Masculino', nacimiento: '1987-02-11', sangre: 'O+', civil: 'Casado/a', rango: 'Oficial Inspector', academic: 'UNIVERSITARIO', degree: 'Licenciado en Educación', specialty: 'Formación policial', city: 'Cumaná' },
  { cedula: 'V-76832451', nombres: 'Andrea Valentina', apellidos: 'Márquez Salcedo', sexo: 'Femenino', nacimiento: '1994-07-14', sangre: 'A+', civil: 'Soltero/a', rango: 'Oficial Inspector', academic: 'UNIVERSITARIO', degree: 'Licenciada en Ciencias Policiales', specialty: 'Atención comunitaria', city: 'Caracas' },
  { cedula: 'V-81573926', nombres: 'Luis Fernando', apellidos: 'Ortega Paredes', sexo: 'Masculino', nacimiento: '1989-12-03', sangre: 'O+', civil: 'Casado/a', rango: 'Oficial Agregado', academic: 'UNIVERSITARIO', degree: 'Licenciado en Seguridad Ciudadana', specialty: 'Investigación penal', city: 'Caracas' }
];
const officersToSeed = process.argv.includes('--two-new-officials')
  ? officers.slice(-2)
  : officers.slice(0, 10);

const calculateAge = (birthDate) => {
  const [year, month, day] = birthDate.split('-').map(Number);
  const now = new Date();
  return now.getFullYear() - year
    - (now.getMonth() + 1 < month || (now.getMonth() + 1 === month && now.getDate() < day) ? 1 : 0);
};

const createPdf = (title, officer, issueDate) => {
  const normalize = (value) => String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7e]/g, ' ');
  const escape = (value) => normalize(value).replace(/[\\()]/g, '\\$&');
  const lines = [
    'DOCUMENTO FICTICIO - SIN VALIDEZ OFICIAL',
    '',
    title,
    `Nombre de muestra: ${officer.nombres} ${officer.apellidos}`,
    `Cedula de prueba: ${officer.cedula}`,
    `Fecha de emision de muestra: ${issueDate}`,
    '',
    'Archivo generado automaticamente para pruebas de software.',
    'No representa un documento real ni acredita identidad, estudios o servicio.',
    'No contiene firma, sello ni aval de institucion alguna.'
  ];
  const commands = [
    '1 0.12 0.12 rg',
    'BT /F2 18 Tf 50 738 Td (DOCUMENTO FICTICIO - SIN VALIDEZ) Tj ET',
    '0.12 0.18 0.28 rg'
  ];
  let y = 690;
  lines.forEach((line, index) => {
    if (!line) {
      y -= 18;
      return;
    }
    const font = index === 2 ? 'F2' : 'F1';
    const size = index === 2 ? 15 : 11;
    commands.push(`BT /${font} ${size} Tf 55 ${y} Td (${escape(line)}) Tj ET`);
    y -= index === 0 || index === 2 ? 30 : 23;
  });
  const stream = commands.join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
    `<< /Length ${Buffer.byteLength(stream, 'ascii')} >>\nstream\n${stream}\nendstream`
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf, 'ascii'));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xrefOffset = Buffer.byteLength(pdf, 'ascii');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  offsets.slice(1).forEach((offset) => {
    pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  });
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(pdf, 'ascii');
};

const createSamplePhoto = (backSide = false) => {
  const width = 480;
  const height = 300;
  const pixels = Buffer.alloc(width * height * 3);
  const colorAt = (x, y, color) => {
    const offset = (y * width + x) * 3;
    pixels[offset] = color[0];
    pixels[offset + 1] = color[1];
    pixels[offset + 2] = color[2];
  };
  const rect = (left, top, rectWidth, rectHeight, color) => {
    for (let y = Math.max(0, top); y < Math.min(height, top + rectHeight); y += 1) {
      for (let x = Math.max(0, left); x < Math.min(width, left + rectWidth); x += 1) {
        colorAt(x, y, color);
      }
    }
  };
  const ellipse = (centerX, centerY, radiusX, radiusY, color) => {
    for (let y = Math.max(0, centerY - radiusY); y < Math.min(height, centerY + radiusY); y += 1) {
      for (let x = Math.max(0, centerX - radiusX); x < Math.min(width, centerX + radiusX); x += 1) {
        const dx = (x - centerX) / radiusX;
        const dy = (y - centerY) / radiusY;
        if (dx * dx + dy * dy <= 1) colorAt(x, y, color);
      }
    }
  };
  const glyphs = {
    F: ['11111', '10000', '11110', '10000', '10000', '10000', '10000'],
    I: ['111', '010', '010', '010', '010', '010', '111'],
    C: ['11111', '10000', '10000', '10000', '10000', '10000', '11111'],
    T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
    O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
    D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
    E: ['11111', '10000', '11110', '10000', '10000', '10000', '11111'],
    M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001']
  };
  const drawText = (text, left, top, scale, color) => {
    let cursor = left;
    for (const letter of text) {
      const glyph = glyphs[letter];
      if (!glyph) {
        cursor += scale * 2;
        continue;
      }
      glyph.forEach((row, rowIndex) => {
        [...row].forEach((pixel, columnIndex) => {
          if (pixel === '1') rect(cursor + columnIndex * scale, top + rowIndex * scale, scale, scale, color);
        });
      });
      cursor += (glyph[0].length + 1) * scale;
    }
  };
  rect(0, 0, width, height, [247, 249, 252]);
  rect(0, 0, width, 16, [11, 37, 113]);
  rect(0, 16, width, 3, [150, 198, 164]);
  drawText('FICTICIO', 26, 34, 3, [166, 44, 44]);
  if (backSide) {
    rect(28, 91, 424, 2, [208, 216, 226]);
    rect(28, 112, 355, 14, [233, 237, 242]);
    rect(28, 140, 400, 2, [208, 216, 226]);
    rect(28, 158, 300, 2, [208, 216, 226]);
    for (let x = 35; x < 442; x += 6) {
      rect(x, 201, x % 4 === 0 ? 3 : 1, 48, [30, 43, 61]);
    }
    rect(0, 263, width, 37, [230, 235, 241]);
    drawText('DEMO', 30, 275, 2, [88, 101, 120]);
  } else {
    rect(22, 68, 148, 185, [229, 235, 242]);
    ellipse(96, 129, 34, 39, [132, 151, 174]);
    ellipse(96, 234, 59, 61, [132, 151, 174]);
    rect(200, 96, 220, 12, [210, 218, 228]);
    rect(200, 127, 185, 8, [224, 229, 236]);
    rect(200, 154, 220, 8, [224, 229, 236]);
    rect(200, 181, 160, 8, [224, 229, 236]);
    rect(200, 222, 90, 20, [237, 225, 225]);
    drawText('DEMO', 210, 228, 2, [166, 44, 44]);
  }

  const crc32 = (buffer) => {
    let crc = 0xffffffff;
    for (const byte of buffer) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit += 1) {
        crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
      }
    }
    return (crc ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const name = Buffer.from(type, 'ascii');
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const checksum = Buffer.alloc(4);
    checksum.writeUInt32BE(crc32(Buffer.concat([name, data])));
    return Buffer.concat([length, name, data, checksum]);
  };
  const scanlines = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * (width * 3 + 1);
    pixels.copy(scanlines, rowOffset + 1, y * width * 3, (y + 1) * width * 3);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(scanlines)),
    chunk('IEND', Buffer.alloc(0))
  ]);
};

const savePrivateFile = (directory, extension, content) => {
  const filename = `${randomUUID()}.${extension}`;
  const filePath = join(directory, filename);
  writeFileSync(filePath, content, { flag: 'wx' });
  generatedFiles.push(filePath);
  return filename;
};

const dateAfterYears = (date, years) => {
  const result = new Date(`${date}T00:00:00.000Z`);
  result.setUTCFullYear(result.getUTCFullYear() + years);
  return result.toISOString().slice(0, 10);
};

const insertPersonal = db.prepare(`
  INSERT INTO oficiales (
    cedula, apellidos, nombres, sexo, edad, fecha_nacimiento, lugar_nacimiento,
    nacimiento_estado, nacimiento_municipio, nacimiento_parroquia, grupo_sanguineo,
    estado_civil, rif, carnet_patria, carnet_patria_codigo, carnet_patria_serial,
    direccion, direccion_estado, direccion_municipio, direccion_parroquia,
    direccion_descripcion, correo, telefono_movil, telefono_fijo, centro_votacion,
    centro_votacion_estado, centro_votacion_municipio, centro_votacion_parroquia,
    centro_votacion_direccion, talla_zapato, talla_zapato_sistema, talla_camisa,
    talla_pantalon, talla_cinturon, talla_gorra, estatura, peso, contextura,
    tipo_piel, color_ojos, tatuajes, cicatriz
  ) VALUES (
    @cedula, @apellidos, @nombres, @sexo, @edad, @fecha_nacimiento, @lugar_nacimiento,
    @nacimiento_estado, @nacimiento_municipio, @nacimiento_parroquia, @grupo_sanguineo,
    @estado_civil, @rif, @carnet_patria, @carnet_patria_codigo, @carnet_patria_serial,
    @direccion, @direccion_estado, @direccion_municipio, @direccion_parroquia,
    @direccion_descripcion, @correo, @telefono_movil, @telefono_fijo, @centro_votacion,
    @centro_votacion_estado, @centro_votacion_municipio, @centro_votacion_parroquia,
    @centro_votacion_direccion, @talla_zapato, @talla_zapato_sistema, @talla_camisa,
    @talla_pantalon, @talla_cinturon, @talla_gorra, @estatura, @peso, @contextura,
    @tipo_piel, @color_ojos, @tatuajes, @cicatriz
  )
`);
const insertProfessional = db.prepare(`
  INSERT INTO datos_profesionales (
    oficial_id, rango, estatus_actual, desarrollo_carrera, credencial_unica,
    fecha_ingreso, fecha_ingreso_administracion, anos_servicio_publico,
    curso_formacion, fecha_ingreso_curso_formacion, fecha_egreso_curso_formacion,
    tiempo_curso_formacion, tiempo_funcion_policial, nivel_academico, grado_academico,
    lugar_estudio, especialidades, estatus_estudio, segunda_carrera, centro_formacion,
    titulo_formacion, institucion, proviene_otra_institucion, documentacion_ingreso,
    formacion_militar, fecha_ingreso_dicipol, fecha_ingreso_academico,
    fecha_egreso_academico, anos_funcion_policial, anos_curso_formacion,
    anos_formacion_academica
  ) VALUES (
    @oficial_id, @rango, 'Activo', @desarrollo_carrera, @credencial_unica,
    @fecha_ingreso, @fecha_ingreso_administracion, @anos_servicio_publico,
    @curso_formacion, @fecha_ingreso_curso_formacion, @fecha_egreso_curso_formacion,
    @tiempo_curso_formacion, @tiempo_funcion_policial, @nivel_academico, @grado_academico,
    @lugar_estudio, @especialidades, 'CULMINADO', @segunda_carrera, @centro_formacion,
    @titulo_formacion, @institucion, 'no', @documentacion_ingreso,
    @formacion_militar, @fecha_ingreso_dicipol, @fecha_ingreso_academico,
    @fecha_egreso_academico, @anos_funcion_policial, @anos_curso_formacion,
    @anos_formacion_academica
  )
`);
const insertVulnerable = db.prepare(`
  INSERT INTO condicion_vulnerable (
    oficial_id, area, tipo_vivienda, gravedad_inmueble, cantidad_nucleos_familiares,
    cantidad_personas_vivienda, cantidad_hijos, personas_tercera_edad,
    personas_condicion_medica, descripcion_condiciones_medicas_cargo, reseña_amenaza
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
const insertMedical = db.prepare(`
  INSERT INTO condicion_medica (oficial_id, patologia_medica, alergias)
  VALUES (?, ?, ?)
`);
const insertEmergency = db.prepare(`
  INSERT INTO contacto_emergencia (
    oficial_id, nombres_apellidos_familiar, direccion_estado, direccion_municipio,
    direccion_parroquia, direccion_descripcion, direccion, telefono, parentesco
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
`);

const seed = db.transaction(() => {
  const created = [];
  const enriched = [];

  officersToSeed.forEach((officer) => {
    const index = officers.indexOf(officer);
    const existing = db.prepare('SELECT id FROM oficiales WHERE cedula=?').get(officer.cedula);
    const birthYear = Number(officer.nacimiento.slice(0, 4));
    const entryYear = birthYear + 23;
    const academicStartYear = birthYear + 18;
    const academicEndYear = academicStartYear + (officer.academic === 'TSU' ? 3 : 5);
    const phone = `0412-${String(6601000 + index).padStart(7, '0')}`;
    const city = officer.city;
    const personal = {
      cedula: officer.cedula,
      apellidos: officer.apellidos,
      nombres: officer.nombres,
      sexo: officer.sexo,
      edad: calculateAge(officer.nacimiento),
      fecha_nacimiento: officer.nacimiento,
      lugar_nacimiento: city,
      nacimiento_estado: 'Distrito Capital',
      nacimiento_municipio: 'Libertador',
      nacimiento_parroquia: 'Catedral',
      grupo_sanguineo: officer.sangre,
      estado_civil: officer.civil,
      rif: `${officer.cedula}-1`,
      carnet_patria: `CP${officer.cedula.slice(-8)}`,
      carnet_patria_codigo: officer.cedula.slice(-8),
      carnet_patria_serial: `700${officer.cedula.slice(-8)}`,
      direccion: `Dirección ficticia de prueba, ${city}`,
      direccion_estado: 'Distrito Capital',
      direccion_municipio: 'Libertador',
      direccion_parroquia: 'Catedral',
      direccion_descripcion: `Residencia ficticia de ${city}, registro de pruebas`,
      correo: `oficial.test.${officer.cedula.slice(-8)}@gmail.com`,
      telefono_movil: phone,
      telefono_fijo: `0212-${String(6602000 + index).padStart(7, '0')}`,
      centro_votacion: `Centro de votación ficticio ${index + 1}`,
      centro_votacion_estado: 'Distrito Capital',
      centro_votacion_municipio: 'Libertador',
      centro_votacion_parroquia: 'Catedral',
      centro_votacion_direccion: `Avenida ficticia, ${city}`,
      talla_zapato: String(38 + (index % 5)),
      talla_zapato_sistema: 'EU',
      talla_camisa: ['M', 'L', 'XL'][index % 3],
      talla_pantalon: String(30 + (index % 7)),
      talla_cinturon: String(34 + (index % 7)),
      talla_gorra: 'Talla Única',
      estatura: 163 + (index % 20),
      peso: 62 + (index % 24),
      contextura: ['ECTOMORFO', 'MESOMORFO', 'ENDOMORFO'][index % 3],
      tipo_piel: ['TRIGUEÑA', 'MORENA', 'CLARA'][index % 3],
      color_ojos: ['MARRÓN', 'NEGRO', 'MIEL'][index % 3],
      tatuajes: 'No',
      cicatriz: 'No'
    };
    const officialId = existing
      ? Number(existing.id)
      : Number(insertPersonal.run(personal).lastInsertRowid);
    const entryDate = `${entryYear}-03-15`;
    const todayDate = new Date().toISOString().slice(0, 10);
    const courseStart = `${entryYear}-01-10`;
    const courseEnd = `${entryYear}-07-10`;
    const academicStart = `${academicStartYear}-09-01`;
    const academicEnd = `${academicEndYear}-06-30`;
    if (!existing) insertProfessional.run({
      oficial_id: officialId,
      rango: officer.rango,
      desarrollo_carrera: `Trayectoria policial ficticia iniciada en ${entryYear}`,
      credencial_unica: `PMZ-${officer.cedula.slice(-8)}`,
      fecha_ingreso: entryDate,
      fecha_ingreso_administracion: entryDate,
      anos_servicio_publico: String(calculateCompleteYears(entryDate, todayDate)),
      curso_formacion: 'Curso Nacional de Formación Policial',
      fecha_ingreso_curso_formacion: courseStart,
      fecha_egreso_curso_formacion: courseEnd,
      tiempo_curso_formacion: '6 meses',
      tiempo_funcion_policial: `Servicio policial desde ${entryYear}`,
      nivel_academico: officer.academic,
      grado_academico: officer.degree,
      lugar_estudio: `Instituto de Formación ${city}`,
      especialidades: officer.specialty,
      segunda_carrera: 'No aplica',
      centro_formacion: `Academia Policial ${city}`,
      titulo_formacion: officer.degree,
      institucion: `Universidad Nacional de ${city}`,
      documentacion_ingreso: 'Datos ficticios de prueba completos; sin archivo adjunto',
      formacion_militar: 'Formación básica registrada; sin archivo adjunto',
      fecha_ingreso_dicipol: entryDate,
      fecha_ingreso_academico: academicStart,
      fecha_egreso_academico: academicEnd,
      anos_funcion_policial: String(calculateCompleteYears(entryDate, todayDate)),
      anos_curso_formacion: '0',
      anos_formacion_academica: String(academicEndYear - academicStartYear)
    });
    if (!existing) {
      insertVulnerable.run(
        officialId, ['URBANA', 'TRONCAL', 'VIAL'][index % 3],
        ['PROPIA', 'ALQUILADA', 'FAMILIAR'][index % 3],
        'DETERIORADO', 1 + (index % 2), 2 + (index % 4),
        index % 3, 0, 0, 'No tiene personas con condiciones médicas a cargo.',
        'Sin amenazas registradas; información ficticia de prueba.'
      );
      insertMedical.run(officialId, 'Sin patologías conocidas (dato ficticio)', 'Sin alergias conocidas (dato ficticio)');
      insertEmergency.run(
        officialId, `Contacto de prueba ${index + 1}`,
        'Distrito Capital', 'Libertador', 'Catedral',
        `Dirección ficticia en ${city}`, `Dirección ficticia en ${city}`,
        `0414-${String(7701000 + index).padStart(7, '0')}`,
        index % 2 === 0 ? 'Familiar' : 'Cónyuge'
      );
      created.push({ id: officialId, cedula: officer.cedula, nombre: `${officer.nombres} ${officer.apellidos}` });
    } else {
      enriched.push({ id: officialId, cedula: officer.cedula, nombre: `${officer.nombres} ${officer.apellidos}` });
    }

    const issueDate = todayDate;
    const birthRecord = db.prepare('SELECT partida_nacimiento_archivo FROM oficiales WHERE id=?').get(officialId);
    if (!birthRecord.partida_nacimiento_archivo) {
      const filename = savePrivateFile(
        privateDirectories.birth,
        'pdf',
        createPdf('MUESTRA DE PARTIDA DE NACIMIENTO', officer, issueDate)
      );
      db.prepare(`
        UPDATE oficiales SET partida_nacimiento_archivo=?, partida_nacimiento_nombre=?,
          partida_nacimiento_tipo='application/pdf' WHERE id=?
      `).run(filename, 'MUESTRA FICTICIA - PARTIDA DE NACIMIENTO.pdf', officialId);
    }

    const carnet = db.prepare(`
      SELECT carnet_patria_frente_archivo, carnet_patria_reverso_archivo
      FROM oficiales WHERE id=?
    `).get(officialId);
    ['frente', 'reverso'].forEach((side) => {
      const field = `carnet_patria_${side}_archivo`;
      if (carnet[field]) return;
      const filename = savePrivateFile(privateDirectories.carnet, 'png', createSamplePhoto(side === 'reverso'));
      db.prepare(`
        UPDATE oficiales SET ${field}=?, carnet_patria_${side}_nombre=?,
          carnet_patria_${side}_tipo='image/png' WHERE id=?
      `).run(filename, `IMAGEN SINTETICA FICTICIA - ${side.toUpperCase()}.png`, officialId);
    });

    const professional = db.prepare(`
      SELECT comunicado_dicipol_archivo, formacion_militar_archivo,
        tiempo_funcion_policial_archivo, tiempo_curso_formacion_archivo,
        titulo_formacion_archivo
      FROM datos_profesionales WHERE oficial_id=?
    `).get(officialId);
    const professionalFiles = [
      ['comunicado_dicipol_archivo', 'comunicado_dicipol_nombre', 'comunicado_dicipol_tipo',
        privateDirectories.dicipol, 'COMUNICADO DE INGRESO - MUESTRA FICTICIA', 'COMUNICADO FICTICIO - NO VALIDO.pdf'],
      ['formacion_militar_archivo', 'formacion_militar_nombre', 'formacion_militar_tipo',
        privateDirectories.military, 'MUESTRA DE FORMACION BASICA', 'FORMACION FICTICIA - NO VALIDA.pdf'],
      ['tiempo_funcion_policial_archivo', 'tiempo_funcion_policial_nombre', 'tiempo_funcion_policial_tipo',
        privateDirectories.career, 'MUESTRA DE TRAYECTORIA POLICIAL', 'TRAYECTORIA FICTICIA - NO VALIDA.pdf'],
      ['tiempo_curso_formacion_archivo', 'tiempo_curso_formacion_nombre', 'tiempo_curso_formacion_tipo',
        privateDirectories.career, 'MUESTRA DE CURSO DE FORMACION POLICIAL', 'CURSO FICTICIO - NO VALIDO.pdf'],
      ['titulo_formacion_archivo', 'titulo_formacion_nombre', 'titulo_formacion_tipo',
        privateDirectories.academic, 'MUESTRA ACADEMICA DE FORMACION', 'TITULO FICTICIO - NO VALIDO.pdf']
    ];
    professionalFiles.forEach(([fileField, nameField, typeField, directory, title, displayName]) => {
      if (professional[fileField]) return;
      const filename = savePrivateFile(directory, 'pdf', createPdf(title, officer, issueDate));
      db.prepare(`UPDATE datos_profesionales SET ${fileField}=?, ${nameField}=?, ${typeField}='application/pdf' WHERE oficial_id=?`)
        .run(filename, displayName, officialId);
    });
    db.prepare(`
      UPDATE datos_profesionales
      SET comunicado_dicipol_fecha_documento=COALESCE(comunicado_dicipol_fecha_documento, ?),
        comunicado_dicipol_fecha_vencimiento=COALESCE(comunicado_dicipol_fecha_vencimiento, ?)
      WHERE oficial_id=?
    `).run(issueDate, dateAfterYears(issueDate, 5), officialId);

    const courseExists = db.prepare('SELECT 1 FROM cursos_formacion_adicionales WHERE oficial_id=? LIMIT 1').get(officialId);
    if (!courseExists) {
      const filename = savePrivateFile(
        privateDirectories.career,
        'pdf',
        createPdf('MUESTRA DE CURSO COMPLEMENTARIO', officer, issueDate)
      );
      db.prepare(`
        INSERT INTO cursos_formacion_adicionales (
          oficial_id, nombre, fecha_ingreso, fecha_egreso, archivo, archivo_nombre, archivo_tipo
        ) VALUES (?, ?, ?, ?, ?, ?, 'application/pdf')
      `).run(
        officialId, 'Curso complementario ficticio de atención comunitaria',
        courseStart, courseEnd, filename, 'CURSO COMPLEMENTARIO FICTICIO - NO VALIDO.pdf'
      );
    }

    const documentExists = db.prepare(`
      SELECT 1 FROM documentos_expediente
      WHERE oficial_id=? AND nombre='Constancia de muestra ficticia' LIMIT 1
    `).get(officialId);
    if (!documentExists) {
      const filename = savePrivateFile(
        privateDirectories.documents,
        'pdf',
        createPdf('CONSTANCIA ADICIONAL DE PRUEBA', officer, issueDate)
      );
      db.prepare(`
        INSERT INTO documentos_expediente (
          oficial_id, nombre, fecha_documento, fecha_vencimiento, archivo, archivo_nombre, archivo_tipo
        ) VALUES (?, 'Constancia de muestra ficticia', ?, ?, ?, ?, 'application/pdf')
      `).run(
        officialId, issueDate, dateAfterYears(issueDate, 5),
        filename, 'CONSTANCIA FICTICIA - SIN VALIDEZ.pdf'
      );
    }

    const imageDocumentExists = db.prepare(`
      SELECT 1 FROM documentos_expediente
      WHERE oficial_id=? AND nombre='Imagen de muestra ficticia' LIMIT 1
    `).get(officialId);
    if (!imageDocumentExists) {
      const filename = savePrivateFile(
        privateDirectories.documents,
        'png',
        createSamplePhoto()
      );
      db.prepare(`
        INSERT INTO documentos_expediente (
          oficial_id, nombre, fecha_documento, fecha_vencimiento,
          archivo, archivo_nombre, archivo_tipo
        ) VALUES (?, 'Imagen de muestra ficticia', ?, ?, ?, ?, 'image/png')
      `).run(
        officialId, issueDate, dateAfterYears(issueDate, 5),
        filename, 'IMAGEN FICTICIA - SIN VALIDEZ.png'
      );
    }
  });

  return { created, enriched };
});

try {
  const result = seed();
  console.log(`Oficiales de prueba creados: ${result.created.length}`);
  result.created.forEach(({ id, cedula, nombre }) => console.log(`ID ${id}: ${cedula} — ${nombre}`));
  console.log(`Oficiales de prueba existentes completados con anexos ficticios: ${result.enriched.length}`);
  result.enriched.forEach(({ id, cedula, nombre }) => console.log(`ID ${id}: ${cedula} — ${nombre}`));
  console.log(`Oficiales totales: ${db.prepare('SELECT COUNT(*) AS total FROM oficiales').get().total}`);
} catch (error) {
  generatedFiles.forEach((filePath) => {
    if (existsSync(filePath)) unlinkSync(filePath);
  });
  throw error;
} finally {
  db.close();
}
