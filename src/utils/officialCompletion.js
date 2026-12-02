const hasText = (value) => typeof value === 'string'
  ? value.trim().length > 0
  : value !== null && value !== undefined;

export const getPendingModuleLabels = (official) => {
  const pendingModules = [];
  const personalComplete = [
    official.cedula, official.nombres, official.apellidos, official.sexo,
    official.fecha_nacimiento, official.grupo_sanguineo, official.estado_civil,
    official.rif, official.direccion_estado || official.direccion,
    official.direccion_descripcion || official.direccion, official.correo,
    official.telefono_movil
  ].every(hasText);
  if (!personalComplete) pendingModules.push('Datos personales');

  const professionalComplete = [
    official.rango, official.estatus_actual, official.credencial_unica,
    official.fecha_ingreso, official.fecha_ingreso_administracion
  ].every(hasText);
  if (!professionalComplete) pendingModules.push('Datos profesionales');

  if (!hasText(official.nivel_academico)) {
    pendingModules.push('Datos académicos');
  } else if (!['BACHILLER'].includes(String(official.nivel_academico).toLocaleUpperCase('es'))
    && ![official.grado_academico, official.lugar_estudio, official.especialidades,
      official.estatus_estudio, official.institucion].every(hasText)) {
    pendingModules.push('Datos académicos');
  }

  if (!official.vulnerable_count
    || ![official.vulnerable_area, official.vulnerable_vivienda, official.vulnerable_gravedad].every(hasText)) {
    pendingModules.push('Condición vulnerable');
  }

  if (!official.medical_count
    || (!hasText(official.patologia_medica) && !hasText(official.alergias))) {
    pendingModules.push('Condición médica');
  }

  if (!official.emergency_count
    || ![official.emergencia_nombre, official.emergencia_telefono, official.emergencia_parentesco].every(hasText)) {
    pendingModules.push('Contacto de emergencia');
  }

  return pendingModules;
};
