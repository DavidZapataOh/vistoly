export const OPTION_LABELS: Record<string, Record<string, string>> = {
  trip_purpose: {
    turismo: "Turismo",
    familia: "Visitar familia",
    negocios: "Negocios",
    medico: "Tratamiento médico",
    compras: "Compras",
  },
  visa_history: {
    nunca: "Nunca",
    vigente: "Sí, vigente",
    vencida: "Sí, ya venció",
    negada: "Me la negaron",
  },
  employment: {
    empleado: "Trabajo como empleado",
    independiente: "Trabajo independiente",
    negocio: "Tengo un negocio",
    estudiante: "Estudio",
    hogar: "Me dedico al hogar",
    sin_empleo: "Ahora no tengo empleo",
  },
  tenure: {
    menos_1: "Menos de 1 año",
    "1_a_3": "Entre 1 y 3 años",
    mas_3: "Más de 3 años",
  },
  income_band: {
    bajo: "Menos de 2 millones",
    medio: "Entre 2 y 5 millones",
    alto: "Entre 5 y 10 millones",
    muy_alto: "Más de 10 millones",
  },
  trip_payer: {
    Yo: "Yo",
    "Mi empresa": "Mi empresa",
    "Un familiar": "Un familiar",
    "Otra persona": "Otra persona",
  },
  trip_days: {
    "7": "7 días",
    "15": "15 días",
    "30": "30 días",
    "45": "45 días",
    "60": "60 días",
    "90": "90 días",
    "120": "120 días",
  },
  prior_travel: {
    nunca: "Nunca",
    latam: "Sí, en Latinoamérica",
    eeuu: "Sí, a Estados Unidos",
    otros: "Sí, a otros países",
  },
  ties_home: {
    trabajo: "Mi trabajo",
    familia: "Mi familia",
    estudios: "Mis estudios",
    negocio: "Mi negocio",
    nada_claro: "Nada claro todavía",
  },
  lodging: {
    hotel: "Hotel",
    familiar: "Casa de un familiar",
    amigo: "Casa de un amigo",
    aun_no: "Todavía no lo sé",
  },
};

export const AXIS_LABELS = {
  arraigo: "Arraigo",
  finanzas: "Finanzas",
  coherencia: "Coherencia",
  plan_viaje: "Plan de viaje",
} as const;

export function optionLabel(cardId: string, value: string): string {
  return OPTION_LABELS[cardId]?.[value] ?? value;
}

export const FLAG_CARD: Record<string, string> = {
  income_vs_duration: "trip_days",
  duration_excessive_tourism: "trip_days",
  payer_other_low_income: "trip_payer",
  unemployed_long_trip: "trip_days",
  no_ties: "ties_home",
  lodging_undefined: "lodging",
  business_without_activity: "employment",
  medical_long_stay: "trip_days",
  denied_without_ties: "ties_home",
  student_high_income: "income_band",
  family_visit_weak_ties: "ties_home",
  company_pays_unemployed: "employment",
};
