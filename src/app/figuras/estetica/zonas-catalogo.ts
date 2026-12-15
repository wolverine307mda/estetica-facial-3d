import type { Tercio, ZonaId } from './zonas-ids';

// Catálogo de «Estética facial»: qué es cada zona y qué se puede hacer en ella.
// Puede acabar en una clínica real, así que los rangos son conservadores, no se prometen resultados ni se dan precios
// y se usan nombres genéricos, nunca marcas. Las fichas se comparten entre zonas para poder preguntar «¿dónde se usa esto?».

/** cómo de invasivo es: 1 sin agujas ni cortes · 2 mínimamente invasivo (agujas, cánulas, hilos) · 3 cirugía */
export type Intensidad = 1 | 2 | 3;
export type Tipo =
  | 'neuromodulador'
  | 'relleno'
  | 'bioestimulador'
  | 'laser'
  | 'aparatologia'
  | 'peeling'
  | 'hilos'
  | 'mesoterapia'
  | 'cirugia'
  | 'cuidado';

/** lo que es un tratamiento en general, sea cual sea la zona */
export interface Ficha {
  nombre: string; // «Toxina botulínica»
  tipo: Tipo;
  intensidad: Intensidad;
  descripcion: string; // 2-3 frases: qué es y cómo actúa
  precauciones: string; // contraindicaciones y efectos adversos habituales, breve
}

/** cómo se usa un tratamiento en una zona concreta */
export interface Uso {
  ficha: string; // clave de FICHAS
  para: string; // 1-2 frases: qué consigue AQUÍ
  sesiones: string; // «1 sesión», «3–4 sesiones, una al mes»
  dura: string; // duración del efecto: «4–6 meses», «permanente», «12–18 meses»
  recuperacion: string; // «Inmediata», «2–3 días de rojez», «7–10 días»
  destacado?: boolean; // el tratamiento de referencia en la zona (como mucho 2 por zona)
}

export interface Zona {
  id: ZonaId;
  nombre: string; // nombre de a pie: «Patas de gallo»
  tecnico: string; // nombre técnico: «Región periorbitaria lateral»
  tercio: Tercio;
  resumen: string; // 1-2 frases de qué es y qué suele preocupar
  preocupaciones: string[]; // 3-5 motivos de consulta típicos
  anatomia: string[]; // 2-5 músculos/estructuras relevantes («Orbicular de los ojos», «Bolsa grasa malar»)
  usos: Uso[]; // 3-7 tratamientos, de menos a más invasivo
  nota?: string; // precaución clínica específica de la zona, si la hay (p. ej. riesgo vascular en entrecejo y nariz)
}

// Ordenadas de menos a más invasivas, igual que se listan en cada zona.
export const FICHAS: Record<string, Ficha> = {
  // ── Sin agujas ni cortes ──
  'cuidado-dermocosmetico': {
    nombre: 'Cuidado dermocosmético',
    tipo: 'cuidado',
    intensidad: 1,
    descripcion:
      'Rutina diaria pautada por un profesional: fotoprotección, retinoides, antioxidantes y despigmentantes según la piel. Es la base de cualquier tratamiento y mejora poco a poco la textura, las manchas y las arrugas finas.',
    precauciones:
      'Los retinoides pueden irritar al principio y no se usan en el embarazo. Sin fotoprotección diaria los resultados de cualquier tratamiento duran menos.',
  },
  'tratamiento-alopecia': {
    nombre: 'Tratamiento farmacológico de la alopecia',
    tipo: 'cuidado',
    intensidad: 1,
    descripcion:
      'Medicación tópica u oral (minoxidil, antiandrógenos como la finasterida) para frenar la caída y recuperar densidad en la alopecia androgenética. El minoxidil oral a dosis bajas es de uso habitual, pero fuera de ficha técnica.',
    precauciones:
      'Requiere diagnóstico y receta médica. Puede haber más caída las primeras semanas, vello facial o efectos hormonales según el fármaco; los antiandrógenos no se usan en mujeres que puedan quedarse embarazadas.',
  },
  'ferula-descarga': {
    nombre: 'Férula de descarga y fisioterapia',
    tipo: 'cuidado',
    intensidad: 1,
    descripcion:
      'Férula nocturna hecha a medida por el dentista y ejercicios o fisioterapia de la articulación temporomandibular. Protege los dientes y reduce la sobrecarga muscular del bruxismo.',
    precauciones:
      'No reduce el tamaño del músculo. Si hay dolor articular, chasquidos o limitación al abrir la boca conviene valoración odontológica o maxilofacial.',
  },
  'peeling-quimico': {
    nombre: 'Peeling químico',
    tipo: 'peeling',
    intensidad: 1,
    descripcion:
      'Aplicación de ácidos (glicólico, salicílico, mandélico, tricloroacético…) que renuevan las capas superficiales de la piel. Los superficiales mejoran luminosidad y manchas; los medios y profundos, arrugas finas y textura.',
    precauciones:
      'Riesgo de manchas tras la inflamación, sobre todo en pieles oscuras o con sol. Fotoprotección estricta; si hay herpes labial recurrente se valora profilaxis. Los profundos requieren control médico estrecho.',
  },
  ipl: {
    nombre: 'Luz pulsada intensa (IPL)',
    tipo: 'aparatologia',
    intensidad: 1,
    descripcion:
      'Luz de amplio espectro que actúa sobre el pigmento y los vasos superficiales. Trata manchas solares, rojeces difusas y pequeñas venitas (telangiectasias).',
    precauciones:
      'No se usa sobre piel bronceada ni en fototipos oscuros por riesgo de quemaduras y manchas. Antes de tratar una mancha conviene que la valore un médico.',
  },
  radiofrecuencia: {
    nombre: 'Radiofrecuencia',
    tipo: 'aparatologia',
    intensidad: 1,
    descripcion:
      'Calienta de forma controlada la dermis para contraer el colágeno y estimular la formación de colágeno nuevo. Da un tensado y una firmeza discretos y progresivos.',
    precauciones:
      'Efecto moderado y variable. No se aplica sobre marcapasos, implantes metálicos en la zona ni en el embarazo; mal aplicada puede quemar.',
  },
  hifu: {
    nombre: 'Ultrasonidos focalizados de alta intensidad (HIFU)',
    tipo: 'aparatologia',
    intensidad: 1,
    descripcion:
      'Ultrasonidos que concentran calor en puntos profundos (hasta la capa muscular superficial, el SMAS) sin dañar la superficie. Produce una retracción y un tensado leves que se notan a los 2–3 meses.',
    precauciones:
      'Puede doler durante la sesión. Riesgo poco frecuente de quemaduras, hinchazón o adormecimiento transitorio por irritación de nervios. Indicado en flacidez leve a moderada.',
  },
  criolipolisis: {
    nombre: 'Criolipólisis',
    tipo: 'aparatologia',
    intensidad: 1,
    descripcion:
      'Enfría de forma controlada la grasa localizada para que parte de sus células se destruyan y el cuerpo las elimine en semanas. Reduce un acúmulo de grasa pequeño y bien delimitado.',
    precauciones:
      'Adormecimiento y sensibilidad durante días o semanas. Rara vez aparece un aumento paradójico de la grasa tratada. No sirve para la flacidez ni para adelgazar.',
  },

  // ── Agujas, cánulas e hilos ──
  'toxina-botulinica': {
    nombre: 'Toxina botulínica tipo A',
    tipo: 'neuromodulador',
    intensidad: 2,
    descripcion:
      'Neuromodulador que relaja de forma temporal el músculo inyectado y suaviza las arrugas que produce al moverse. En estética tiene indicaciones aprobadas en entrecejo, patas de gallo y frente (según el preparado); en el resto de zonas es un uso habitual pero fuera de ficha técnica.',
    precauciones:
      'Contraindicada en embarazo, lactancia y enfermedades neuromusculares (como la miastenia). Puede haber pequeños hematomas, dolor de cabeza o, si difunde, caída transitoria de ceja o párpado. El efecto empieza a los 3–7 días y es máximo a las 2 semanas.',
  },
  'acido-hialuronico': {
    nombre: 'Ácido hialurónico (relleno)',
    tipo: 'relleno',
    intensidad: 2,
    descripcion:
      'Gel reticulado reabsorbible que repone volumen, da soporte o perfila según su densidad y el plano en que se coloca. Se inyecta con aguja o cánula y se puede disolver con hialuronidasa si hace falta.',
    precauciones:
      'Hinchazón y hematomas frecuentes los primeros días. Complicación rara pero grave: oclusión de un vaso (necrosis de piel y, muy excepcionalmente, pérdida de visión). Puede haber bultos o inflamación tardía. No en embarazo, lactancia ni con infección activa en la zona.',
  },
  'hidroxiapatita-calcica': {
    nombre: 'Hidroxiapatita cálcica',
    tipo: 'bioestimulador',
    intensidad: 2,
    descripcion:
      'Microesferas en gel que dan soporte inmediato y estimulan la formación de colágeno propio. Sin diluir proyecta y define (mandíbula, mentón, pómulo); diluida mejora la firmeza de la piel.',
    precauciones:
      'No se disuelve con hialuronidasa. No se usa en labios ni en el contorno de ojos por riesgo de nódulos. Mismos riesgos vasculares que cualquier relleno.',
  },
  'acido-polilactico': {
    nombre: 'Ácido poliláctico',
    tipo: 'bioestimulador',
    intensidad: 2,
    descripcion:
      'Bioestimulador que no rellena al momento: induce colágeno a lo largo de semanas y repone volumen de forma gradual y difusa. Útil en pérdida de volumen global y flacidez leve.',
    precauciones:
      'Requiere varias sesiones y masaje los días siguientes. Riesgo de pápulas o nódulos si se reconstituye o coloca mal. No en labios ni contorno de ojos.',
  },
  polinucleotidos: {
    nombre: 'Polinucleótidos',
    tipo: 'bioestimulador',
    intensidad: 2,
    descripcion:
      'Fragmentos purificados de ADN que se inyectan en la dermis para mejorar la hidratación, el grosor y la elasticidad de la piel. No aportan volumen; se usan sobre todo en pieles finas como la del contorno de ojos y el cuello.',
    precauciones:
      'Pequeñas pápulas y algún hematoma durante 1–3 días. Evidencia todavía en crecimiento. Se evita en alergia al pescado (suelen proceder de trucha o salmón), embarazo y lactancia.',
  },
  mesoterapia: {
    nombre: 'Mesoterapia',
    tipo: 'mesoterapia',
    intensidad: 2,
    descripcion:
      'Microinyecciones superficiales de sustancias activas: ácido hialurónico no reticulado y vitaminas en la piel o el labio, o fármacos y complejos revitalizantes en el cuero cabelludo. Mejora hidratación y calidad de la piel o del cabello.',
    precauciones:
      'Pequeños hematomas y molestias. El resultado depende mucho de lo que se inyecta; solo productos autorizados y en centro sanitario.',
  },
  prp: {
    nombre: 'Plasma rico en plaquetas (PRP)',
    tipo: 'bioestimulador',
    intensidad: 2,
    descripcion:
      'Se extrae sangre, se concentra el plasma con plaquetas y se reinyecta. Los factores de crecimiento que liberan estimulan el folículo piloso y la regeneración de la piel.',
    precauciones:
      'Resultados variables según la técnica de obtención. No en trastornos de la coagulación, anemia ni infección activa. Hinchazón y hematomas leves.',
  },
  'hilos-pdo': {
    nombre: 'Hilos tensores de PDO',
    tipo: 'hilos',
    intensidad: 2,
    descripcion:
      'Hilos reabsorbibles de polidioxanona que se introducen bajo la piel con una cánula. Los espiculados recolocan ligeramente los tejidos; los lisos estimulan colágeno. El hilo se reabsorbe en unos 6–8 meses.',
    precauciones:
      'Hinchazón, hematomas, molestias al gesticular y hoyuelos transitorios. Raramente infección, extrusión del hilo o asimetrías. Efecto discreto en flacidez marcada.',
  },
  'microagujas-radiofrecuencia': {
    nombre: 'Radiofrecuencia con microagujas',
    tipo: 'aparatologia',
    intensidad: 2,
    descripcion:
      'Microagujas que liberan radiofrecuencia dentro de la dermis. Retensa la piel y mejora textura, poros y cicatrices de acné con menos riesgo de manchas que los láseres ablativos.',
    precauciones:
      'Rojez, hinchazón y marcas puntiformes unos días. Riesgo bajo de manchas posinflamatorias. No con acné activo, infección ni en el embarazo.',
  },
  'laser-co2': {
    nombre: 'Láser CO₂ fraccionado',
    tipo: 'laser',
    intensidad: 2,
    descripcion:
      'Láser ablativo que crea columnas microscópicas de piel vaporizada rodeadas de piel sana. Al cicatrizar renueva la superficie y retrae la piel: arrugas finas, textura, cicatrices y manchas.',
    precauciones:
      'Recuperación con costras y rojez que puede durar semanas. Riesgo de manchas en fototipos altos y de herpes (profilaxis si hay antecedentes). No con bronceado, isotretinoína reciente ni infección.',
  },
  'acido-desoxicolico': {
    nombre: 'Lipólisis química con ácido desoxicólico',
    tipo: 'mesoterapia',
    intensidad: 2,
    descripcion:
      'Inyecciones de ácido desoxicólico que destruyen las células de grasa de forma permanente. Tiene indicación aprobada para la grasa submentoniana (papada).',
    precauciones:
      'Inflamación, dolor y adormecimiento llamativos durante 1–2 semanas. Puede lesionar de forma transitoria el nervio marginal mandibular (sonrisa asimétrica). No con flacidez marcada ni bocio.',
  },

  // ── Cirugía ──
  blefaroplastia: {
    nombre: 'Blefaroplastia',
    tipo: 'cirugia',
    intensidad: 3,
    descripcion:
      'Cirugía de los párpados. En el superior se retira el exceso de piel (y, si hace falta, algo de grasa); en el inferior se tratan las bolsas, a menudo por dentro del párpado (vía transconjuntival).',
    precauciones:
      'Hematomas e inflamación 1–2 semanas, ojo seco transitorio. Riesgos poco frecuentes: asimetrías, cierre incompleto o retracción del párpado inferior. Requiere valoración oftalmológica si hay ojo seco o caída real del párpado.',
  },
  rinoplastia: {
    nombre: 'Rinoplastia',
    tipo: 'cirugia',
    intensidad: 3,
    descripcion:
      'Cirugía que modifica huesos y cartílagos de la nariz para reducir, corregir o proyectar, y en su caso mejorar la respiración (rinoseptoplastia). Es la única opción para reducir el tamaño.',
    precauciones:
      'Anestesia general, férula unos 7 días e inflamación que tarda meses en desaparecer del todo (sobre todo en la punta). Un pequeño porcentaje necesita retoques.',
  },
  otoplastia: {
    nombre: 'Otoplastia',
    tipo: 'cirugia',
    intensidad: 3,
    descripcion:
      'Cirugía que remodela el cartílago para pegar y dar forma a las orejas despegadas. La cicatriz queda escondida por detrás.',
    precauciones:
      'Vendaje los primeros días y cinta por la noche durante semanas. Riesgos poco frecuentes: hematoma, asimetría o que la oreja vuelva a separarse algo.',
  },
  lobuloplastia: {
    nombre: 'Lobuloplastia',
    tipo: 'cirugia',
    intensidad: 3,
    descripcion:
      'Cirugía menor con anestesia local que repara el lóbulo rasgado o dilatado, o reduce un lóbulo grande. Dura unos 30–60 minutos.',
    precauciones:
      'Cicatriz fina en el lóbulo. Hay que esperar a que madure antes de volver a perforar. Riesgo de cicatriz engrosada (queloide) en personas predispuestas.',
  },
  'lifting-cejas': {
    nombre: 'Lifting de cejas',
    tipo: 'cirugia',
    intensidad: 3,
    descripcion:
      'Elevación quirúrgica de la ceja, completa o solo de la cola, por vía endoscópica, temporal o con incisiones junto al pelo. Corrige la ceja caída que pesa sobre el párpado.',
    precauciones:
      'Inflamación y hematomas 1–2 semanas. Riesgo de adormecimiento de la frente, asimetrías o alopecia en la cicatriz. A veces se combina con blefaroplastia.',
  },
  'lifting-labio': {
    nombre: 'Lifting del labio superior',
    tipo: 'cirugia',
    intensidad: 3,
    descripcion:
      'Se retira una franja de piel justo debajo de la nariz para acortar un labio superior largo, mostrar más bermellón y algo de diente al hablar. El cambio es permanente.',
    precauciones:
      'Cicatriz en la base de la nariz que puede tardar meses en blanquear. Riesgo de cicatriz visible o elevación excesiva. No sustituye al relleno si lo que falta es volumen.',
  },
  mentoplastia: {
    nombre: 'Mentoplastia',
    tipo: 'cirugia',
    intensidad: 3,
    descripcion:
      'Cirugía para aumentar o recolocar el mentón con un implante o cortando y avanzando el hueso (genioplastia). Da cambios de proyección que los rellenos no consiguen.',
    precauciones:
      'Inflamación 2–3 semanas y adormecimiento temporal del labio inferior. Riesgos poco frecuentes: desplazamiento o infección del implante, asimetría.',
  },
  lipofilling: {
    nombre: 'Lipofilling (injerto de grasa)',
    tipo: 'cirugia',
    intensidad: 3,
    descripcion:
      'Se extrae grasa propia (abdomen, muslos), se procesa y se inyecta en la cara para reponer volumen. Además de rellenar, mejora la calidad de la piel tratada.',
    precauciones:
      'Parte de la grasa se reabsorbe (a menudo un 30–50 %) y puede necesitar retoque. Inflamación 1–2 semanas en la cara y en la zona donante. Riesgo de irregularidades y, como cualquier inyección, vascular.',
  },
  'injerto-capilar': {
    nombre: 'Injerto capilar (FUE)',
    tipo: 'cirugia',
    intensidad: 3,
    descripcion:
      'Se extraen unidades foliculares de la nuca, resistentes a la alopecia, y se implantan en las zonas sin pelo. El pelo trasplantado conserva esa resistencia.',
    precauciones:
      'Requiere una zona donante suficiente y alopecia estable. Costras unos días y caída temporal del pelo implantado antes de que vuelva a crecer. Hay que seguir tratando la alopecia del pelo propio.',
  },
  'liposuccion-submentoniana': {
    nombre: 'Liposucción submentoniana',
    tipo: 'cirugia',
    intensidad: 3,
    descripcion:
      'Aspiración de la grasa bajo el mentón a través de incisiones mínimas, normalmente con anestesia local. Elimina la grasa de forma definitiva si el peso se mantiene.',
    precauciones:
      'Inflamación y prenda compresiva unos días. Si la piel es poco elástica puede quedar flácida. Riesgos poco frecuentes: irregularidades o lesión transitoria del nervio marginal.',
  },
  'lifting-cervicofacial': {
    nombre: 'Lifting cervicofacial',
    tipo: 'cirugia',
    intensidad: 3,
    descripcion:
      'Cirugía que recoloca la capa muscular profunda (SMAS) y el platisma y retira el exceso de piel de la cara inferior y el cuello. Es el tratamiento de referencia de la flacidez marcada.',
    precauciones:
      'Anestesia general o sedación, drenajes y 2–3 semanas de inflamación y hematomas. Riesgos: hematoma, cicatrices, lesión de ramas del nervio facial (casi siempre transitoria). El envejecimiento continúa después.',
  },
};

export const ZONAS: Record<ZonaId, Zona> = {
  // ── Cabeza ──
  'cuero-cabelludo': {
    id: 'cuero-cabelludo',
    nombre: 'Cuero cabelludo',
    tecnico: 'Cuero cabelludo (región frontoparietal y coronilla)',
    tercio: 'cabeza',
    resumen:
      'La piel que sostiene el cabello. Lo que más se consulta es la pérdida de densidad, por alopecia androgenética o por caídas temporales tras estrés, partos o enfermedades.',
    preocupaciones: [
      'Pérdida de densidad o cabello más fino',
      'Entradas o coronilla clareada',
      'Caída intensa temporal (efluvio)',
      'Cuero cabelludo graso, con picor o descamación',
    ],
    anatomia: ['Folículo piloso', 'Galea aponeurótica', 'Músculo occipitofrontal'],
    usos: [
      {
        ficha: 'tratamiento-alopecia',
        para: 'Frena la miniaturización del folículo y puede recuperar densidad en la alopecia androgenética. Es la base sobre la que se suman los demás tratamientos.',
        sesiones: 'Tratamiento diario continuado',
        dura: 'Mientras se mantenga; al dejarlo se pierde lo ganado',
        recuperacion: 'Inmediata',
        destacado: true,
      },
      {
        ficha: 'mesoterapia',
        para: 'Microinyecciones de fármacos (como minoxidil o dutasterida, fuera de ficha técnica) o complejos revitalizantes para reforzar el tratamiento.',
        sesiones: '4–6 sesiones cada 2–4 semanas',
        dura: '4–6 meses; requiere mantenimiento',
        recuperacion: 'Inmediata; molestias leves 1 día',
      },
      {
        ficha: 'prp',
        para: 'Estimula el folículo y puede mejorar la densidad como complemento del tratamiento médico.',
        sesiones: '3–4 sesiones, una al mes',
        dura: '6–12 meses; mantenimiento 1–2 veces al año',
        recuperacion: 'Inmediata; molestias leves 1–2 días',
        destacado: true,
      },
      {
        ficha: 'injerto-capilar',
        para: 'Repoblar entradas o coronilla cuando la alopecia está estable y hay zona donante suficiente.',
        sesiones: '1 intervención',
        dura: 'Permanente para el pelo implantado; resultado final a los 12 meses',
        recuperacion: '7–10 días de costras; caída temporal del pelo implantado',
      },
    ],
    nota: 'Antes de tratar hace falta un diagnóstico (exploración con tricoscopia y, si procede, analítica): no todas las caídas son androgenéticas y algunas alopecias inflamatorias o cicatriciales requieren tratamiento dermatológico específico.',
  },

  // ── Tercio superior ──
  frente: {
    id: 'frente',
    nombre: 'Frente',
    tecnico: 'Región frontal',
    tercio: 'superior',
    resumen:
      'Zona de las arrugas horizontales que aparecen al levantar las cejas. Con los años se marcan también en reposo y la piel pierde calidad.',
    preocupaciones: [
      'Arrugas horizontales al gesticular',
      'Arrugas marcadas en reposo',
      'Manchas y textura irregular',
      'Frente alta o cejas que han bajado',
    ],
    anatomia: [
      'Músculo frontal',
      'Arterias supratroclear y supraorbitaria',
      'Nervio supraorbitario',
    ],
    usos: [
      {
        ficha: 'peeling-quimico',
        para: 'Mejora la luminosidad, las manchas y las arrugas más finas de la frente.',
        sesiones: '4–6 sesiones cada 2–4 semanas (superficial)',
        dura: '3–6 meses; mantenimiento periódico',
        recuperacion: '2–5 días de descamación',
      },
      {
        ficha: 'toxina-botulinica',
        para: 'Suaviza las arrugas horizontales de expresión. Es indicación aprobada; la dosis se ajusta con cuidado porque el frontal es el músculo que eleva las cejas.',
        sesiones: '1 sesión; revisión a las 2 semanas',
        dura: '3–4 meses',
        recuperacion: 'Inmediata; pequeñas pápulas 15–30 minutos',
        destacado: true,
      },
      {
        ficha: 'laser-co2',
        para: 'Arrugas que se quedan marcadas en reposo y textura de piel envejecida por el sol.',
        sesiones: '1–2 sesiones separadas 2–3 meses',
        dura: 'Años; el envejecimiento continúa',
        recuperacion: '5–10 días de costras; rojez 3–6 semanas',
      },
      {
        ficha: 'lifting-cejas',
        para: 'Eleva cejas caídas y suaviza la frente por vía endoscópica cuando el descenso es real y marcado.',
        sesiones: '1 intervención',
        dura: 'Duradero (años)',
        recuperacion: '10–14 días de inflamación',
      },
    ],
    nota: 'La toxina en la frente sin valorar cejas y párpados puede hacer bajar la ceja y dar sensación de párpado pesado; si ya hay caída se dosifica con mucha prudencia o se trata antes el entrecejo. Los rellenos en la frente son de alto riesgo vascular y se reservan a manos muy expertas.',
  },

  sienes: {
    id: 'sienes',
    nombre: 'Sienes',
    tecnico: 'Región temporal',
    tercio: 'superior',
    resumen:
      'La depresión a los lados de la frente. Con la edad o tras perder peso se hunde, la cara toma forma de «reloj de arena» y transmite cansancio.',
    preocupaciones: [
      'Sienes hundidas',
      'Aspecto cansado o demacrado',
      'Cola de ceja caída por falta de soporte',
      'Contorno del tercio superior irregular',
    ],
    anatomia: [
      'Músculo temporal',
      'Fascia temporal',
      'Arteria temporal superficial',
      'Vena temporal media',
    ],
    usos: [
      {
        ficha: 'acido-hialuronico',
        para: 'Repone el volumen perdido con un resultado inmediato y reversible.',
        sesiones: '1 sesión; retoque a las 2–4 semanas si hace falta',
        dura: '12–18 meses',
        recuperacion: '2–5 días de hinchazón; molestias al masticar',
        destacado: true,
      },
      {
        ficha: 'hidroxiapatita-calcica',
        para: 'Da soporte y estimula colágeno en hundimientos leves o moderados.',
        sesiones: '1–2 sesiones',
        dura: '12–18 meses',
        recuperacion: '2–5 días de hinchazón',
      },
      {
        ficha: 'acido-polilactico',
        para: 'Recupera volumen de forma gradual y natural cuando la pérdida es global.',
        sesiones: '2–3 sesiones cada 4–6 semanas',
        dura: '18–24 meses',
        recuperacion: '1–3 días de hinchazón; masaje los días siguientes',
      },
      {
        ficha: 'lipofilling',
        para: 'Rellena con grasa propia, normalmente dentro de una cirugía facial más amplia.',
        sesiones: '1 intervención; a veces un retoque',
        dura: 'Permanente lo que se integra',
        recuperacion: '1–2 semanas de inflamación',
      },
    ],
    nota: 'Las sienes tienen vasos importantes (arteria temporal superficial, vena temporal media): la elección del plano y de aguja o cánula es lo que reduce el riesgo de oclusión vascular.',
  },

  entrecejo: {
    id: 'entrecejo',
    nombre: 'Entrecejo',
    tecnico: 'Región glabelar',
    tercio: 'superior',
    resumen:
      'El espacio entre las cejas, donde aparecen las arrugas verticales al fruncir. Da aspecto de enfado o de preocupación aunque no se sienta.',
    preocupaciones: [
      'Arrugas verticales al fruncir',
      'Arrugas marcadas en reposo',
      'Gesto de enfado o cansancio',
    ],
    anatomia: [
      'Músculo corrugador superciliar',
      'Músculo prócer',
      'Músculo depresor de la ceja',
      'Arterias supratroclear y supraorbitaria',
    ],
    usos: [
      {
        ficha: 'cuidado-dermocosmetico',
        para: 'Los retinoides y la fotoprotección mejoran la calidad de la piel y las arrugas superficiales.',
        sesiones: 'Uso diario',
        dura: 'Mientras se mantenga',
        recuperacion: 'Inmediata',
      },
      {
        ficha: 'toxina-botulinica',
        para: 'Relaja los músculos que fruncen y suaviza las arrugas verticales. Es la indicación más estudiada de la toxina.',
        sesiones: '1 sesión; revisión a las 2 semanas',
        dura: '3–4 meses',
        recuperacion: 'Inmediata; pequeñas pápulas 15–30 minutos',
        destacado: true,
      },
      {
        ficha: 'acido-hialuronico',
        para: 'Solo para la arruga profunda que queda tras la toxina: cantidades mínimas, producto fino y muy superficial.',
        sesiones: '1 sesión',
        dura: '6–12 meses',
        recuperacion: '1–3 días de hinchazón o hematoma',
      },
    ],
    nota: 'El entrecejo es una de las zonas de mayor riesgo con rellenos: sus arterias conectan con la circulación del ojo y una oclusión, aunque rara, puede causar necrosis o pérdida de visión. Con toxina, si el producto difunde puede caer el párpado (ptosis palpebral) de forma transitoria durante varias semanas.',
  },

  cejas: {
    id: 'cejas',
    nombre: 'Cejas',
    tecnico: 'Región superciliar',
    tercio: 'superior',
    resumen:
      'La posición y la forma de la ceja enmarcan la mirada. Con la edad la cola tiende a caer y la mirada parece triste o cansada.',
    preocupaciones: [
      'Cola de la ceja caída',
      'Cejas asimétricas',
      'Mirada triste o cansada',
      'Ceja que pesa sobre el párpado',
    ],
    anatomia: [
      'Orbicular de los ojos (porción orbitaria)',
      'Músculo frontal',
      'Grasa retroorbicular (ROOF)',
    ],
    usos: [
      {
        ficha: 'hifu',
        para: 'Eleva la ceja de forma leve y progresiva sin agujas.',
        sesiones: '1 sesión',
        dura: 'En torno a 12 meses',
        recuperacion: 'Inmediata; rojez leve unas horas',
      },
      {
        ficha: 'toxina-botulinica',
        para: 'Relajar el músculo que tira de la cola hacia abajo eleva la ceja unos milímetros. Técnica habitual, fuera de ficha técnica.',
        sesiones: '1 sesión',
        dura: '3–4 meses',
        recuperacion: 'Inmediata',
        destacado: true,
      },
      {
        ficha: 'acido-hialuronico',
        para: 'Da soporte bajo la cola de la ceja cuando ha perdido volumen.',
        sesiones: '1 sesión',
        dura: '9–12 meses',
        recuperacion: '2–5 días de hinchazón',
      },
      {
        ficha: 'hilos-pdo',
        para: 'Elevación discreta y temporal de la cola de la ceja.',
        sesiones: '1 sesión',
        dura: '6–12 meses',
        recuperacion: '3–7 días de hinchazón y molestias',
      },
      {
        ficha: 'lifting-cejas',
        para: 'La solución duradera cuando la ceja ha caído de forma marcada.',
        sesiones: '1 intervención',
        dura: 'Duradero (años)',
        recuperacion: '10–14 días',
        destacado: true,
      },
    ],
    nota: 'La elevación sin cirugía es sutil. Con hilos en la ceja los resultados son variables y pueden aparecer irregularidades; conviene ajustar las expectativas antes de tratar.',
  },

  parpados: {
    id: 'parpados',
    nombre: 'Párpados',
    tecnico: 'Párpado superior',
    tercio: 'superior',
    resumen:
      'Con los años sobra piel en el párpado superior, que se pliega y lo hace parecer pesado o encapotado. A veces asoman bolsas de grasa en el lado interno.',
    preocupaciones: [
      'Exceso de piel (dermatocalasia)',
      'Párpado pesado o encapotado',
      'Bolsa de grasa en el lado interno',
      'Piel fina con arrugas',
    ],
    anatomia: [
      'Orbicular de los ojos (porción palpebral)',
      'Músculo elevador del párpado superior',
      'Septo orbitario',
      'Bolsas grasas central y medial',
    ],
    usos: [
      {
        ficha: 'radiofrecuencia',
        para: 'Tensado leve de la piel fina del párpado en casos iniciales.',
        sesiones: '4–6 sesiones cada 1–2 semanas',
        dura: '6–12 meses; mantenimiento',
        recuperacion: 'Inmediata',
      },
      {
        ficha: 'laser-co2',
        para: 'Retrae la piel fina y mejora las arrugas cuando el exceso es leve. No sustituye a la cirugía.',
        sesiones: '1–2 sesiones',
        dura: 'Años; el envejecimiento continúa',
        recuperacion: '5–7 días de costras finas; rojez 2–4 semanas',
      },
      {
        ficha: 'blefaroplastia',
        para: 'Retira el exceso de piel y, si hace falta, grasa. Es la opción de referencia.',
        sesiones: '1 intervención (anestesia local)',
        dura: 'Duradero (años)',
        recuperacion: '7–14 días de hematomas; puntos a los 5–7 días',
        destacado: true,
      },
    ],
    nota: 'Si el párpado cae porque falla el músculo que lo eleva (ptosis palpebral), el tratamiento es otra cirugía y hay que diferenciarlo antes. Los rellenos no son un tratamiento del párpado superior.',
  },

  'patas-gallo': {
    id: 'patas-gallo',
    nombre: 'Patas de gallo',
    tecnico: 'Región periorbitaria lateral (canto externo)',
    tercio: 'superior',
    resumen:
      'Las arrugas en abanico junto al ángulo externo del ojo. Primero salen al sonreír y con el tiempo quedan también en reposo.',
    preocupaciones: [
      'Arrugas al sonreír',
      'Arrugas marcadas en reposo',
      'Piel fina y apagada',
      'Manchas por el sol',
    ],
    anatomia: [
      'Orbicular de los ojos (porción lateral)',
      'Piel periocular fina',
      'Músculo cigomático mayor (vecino)',
    ],
    usos: [
      {
        ficha: 'cuidado-dermocosmetico',
        para: 'Contorno con retinoide suave y fotoprotección para mejorar la calidad de la piel.',
        sesiones: 'Uso diario',
        dura: 'Mientras se mantenga',
        recuperacion: 'Inmediata',
      },
      {
        ficha: 'peeling-quimico',
        para: 'Peelings suaves que mejoran arrugas finas y manchas del contorno.',
        sesiones: '4–6 sesiones cada 2–4 semanas',
        dura: '3–6 meses',
        recuperacion: '2–4 días de descamación',
      },
      {
        ficha: 'toxina-botulinica',
        para: 'Suaviza las arrugas que aparecen al sonreír. Es indicación aprobada.',
        sesiones: '1 sesión; revisión a las 2 semanas',
        dura: '3–4 meses',
        recuperacion: 'Inmediata; algún hematoma pequeño',
        destacado: true,
      },
      {
        ficha: 'polinucleotidos',
        para: 'Mejora el grosor y la elasticidad de la piel fina del contorno.',
        sesiones: '3–4 sesiones cada 2–3 semanas',
        dura: '6–12 meses; mantenimiento',
        recuperacion: '1–3 días de pápulas o hematomas',
      },
      {
        ficha: 'laser-co2',
        para: 'Arrugas que quedan marcadas en reposo y textura de la piel.',
        sesiones: '1–2 sesiones',
        dura: 'Años; el envejecimiento continúa',
        recuperacion: '5–7 días; rojez 2–4 semanas',
      },
    ],
    nota: 'Si la toxina se coloca demasiado abajo puede afectar al músculo cigomático y a la sonrisa. Las arrugas en reposo rara vez desaparecen solo con toxina: suelen necesitar sumar tratamientos de calidad de piel.',
  },

  // ── Tercio medio ──
  ojeras: {
    id: 'ojeras',
    nombre: 'Ojeras',
    tecnico: 'Párpado inferior y valle lagrimal',
    tercio: 'medio',
    resumen:
      'Bajo «ojera» hay problemas distintos: hundimiento del valle lagrimal, color oscuro por pigmento o vasos, bolsas de grasa y piel fina. El tratamiento depende de cuál predomine.',
    preocupaciones: [
      'Ojera hundida (valle lagrimal)',
      'Ojera oscura, marrón o violácea',
      'Bolsas',
      'Piel fina y arrugada',
      'Aspecto cansado',
    ],
    anatomia: [
      'Orbicular de los ojos',
      'Ligamento orbitomalar',
      'Bolsas grasas del párpado inferior',
      'Surco nasoyugal',
    ],
    usos: [
      {
        ficha: 'cuidado-dermocosmetico',
        para: 'Despigmentantes, retinoide suave y fotoprotección para la ojera pigmentada y la piel fina.',
        sesiones: 'Uso diario',
        dura: 'Mientras se mantenga',
        recuperacion: 'Inmediata',
      },
      {
        ficha: 'polinucleotidos',
        para: 'Engrosa y mejora la piel fina y transparente del párpado inferior.',
        sesiones: '3–4 sesiones cada 2–3 semanas',
        dura: '6–12 meses; mantenimiento',
        recuperacion: '1–3 días de pápulas o hematomas',
        destacado: true,
      },
      {
        ficha: 'acido-hialuronico',
        para: 'Rellena el valle lagrimal hundido cuando no hay bolsas marcadas, con un producto poco reticulado y en cantidad mínima.',
        sesiones: '1 sesión; retoque a las 2–4 semanas si hace falta',
        dura: '9–12 meses (a veces más)',
        recuperacion: '3–7 días de hinchazón; posible hematoma',
        destacado: true,
      },
      {
        ficha: 'prp',
        para: 'Puede mejorar algo la calidad de la piel; la evidencia en ojeras es limitada.',
        sesiones: '3 sesiones, una al mes',
        dura: '6–12 meses',
        recuperacion: '1–3 días de hinchazón o hematoma',
      },
      {
        ficha: 'laser-co2',
        para: 'Arrugas finas y piel laxa del párpado inferior.',
        sesiones: '1–2 sesiones',
        dura: 'Años; el envejecimiento continúa',
        recuperacion: '5–7 días; rojez 2–4 semanas',
      },
      {
        ficha: 'blefaroplastia',
        para: 'Blefaroplastia inferior: trata las bolsas y, si hace falta, recoloca la grasa sobre el valle lagrimal.',
        sesiones: '1 intervención',
        dura: 'Duradero (años)',
        recuperacion: '10–14 días de hematomas e inflamación',
      },
    ],
    nota: 'El relleno de ojeras solo funciona con indicación precisa: ojera hundida, sin bolsas marcadas y con piel de calidad aceptable. Mal indicado o demasiado superficial puede dar tono azulado (efecto Tyndall), hinchazón persistente (edema malar) o bultos. Las bolsas no se tratan rellenando.',
  },

  nariz: {
    id: 'nariz',
    nombre: 'Nariz',
    tecnico: 'Pirámide nasal',
    tercio: 'medio',
    resumen:
      'Centro de la cara y del perfil. Se consulta por la forma (giba, punta caída, asimetrías) y por la piel (rojeces, venitas, poros).',
    preocupaciones: [
      'Giba o caballete',
      'Punta caída o poco definida',
      'Asimetrías o irregularidades tras una rinoplastia',
      'Rojeces y venitas',
      'Arrugas laterales al sonreír',
    ],
    anatomia: [
      'Huesos propios y cartílagos nasales',
      'Músculo depresor del septo',
      'Músculo nasal',
      'Arterias dorsal nasal y angular',
    ],
    usos: [
      {
        ficha: 'ipl',
        para: 'Reduce rojeces y venitas superficiales de la nariz, por ejemplo en la rosácea.',
        sesiones: '3–5 sesiones cada 3–4 semanas',
        dura: 'Meses o años; pueden reaparecer',
        recuperacion: '1–2 días de rojez',
      },
      {
        ficha: 'toxina-botulinica',
        para: 'Suaviza las arrugas laterales al sonreír («de conejo») o eleva un poco la punta que cae al hablar. Uso fuera de ficha técnica.',
        sesiones: '1 sesión',
        dura: '3–4 meses',
        recuperacion: 'Inmediata',
      },
      {
        ficha: 'acido-hialuronico',
        para: 'Rinomodelación: disimula la giba, proyecta la punta o corrige pequeñas irregularidades. No reduce la nariz.',
        sesiones: '1 sesión; retoque a las 2–4 semanas si hace falta',
        dura: '12–18 meses',
        recuperacion: '2–5 días de hinchazón',
        destacado: true,
      },
      {
        ficha: 'rinoplastia',
        para: 'Reduce, recoloca o reconstruye la estructura y puede mejorar la respiración. Es la opción de referencia para cambios de forma.',
        sesiones: '1 intervención',
        dura: 'Permanente; resultado final a los 12 meses',
        recuperacion: '7 días de férula; 2–3 semanas para vida social',
        destacado: true,
      },
    ],
    nota: 'La nariz es una de las zonas de mayor riesgo de oclusión vascular y necrosis con rellenos, sobre todo si ya está operada. La rinomodelación solo con ácido hialurónico (reversible), en pequeñas cantidades y por manos expertas; nunca con rellenos permanentes.',
  },

  pomulos: {
    id: 'pomulos',
    nombre: 'Pómulos',
    tecnico: 'Región malar',
    tercio: 'medio',
    resumen:
      'El soporte del tercio medio. Al perder volumen el pómulo se aplana y arrastra hacia abajo mejillas, surcos y ojeras.',
    preocupaciones: [
      'Pérdida de volumen y proyección',
      'Tercio medio aplanado',
      'Aspecto cansado',
      'Asimetrías',
    ],
    anatomia: [
      'Hueso cigomático',
      'Grasa malar superficial y profunda (SOOF)',
      'Ligamento cigomático',
      'Músculos cigomáticos',
    ],
    usos: [
      {
        ficha: 'acido-hialuronico',
        para: 'Devuelve proyección y soporte; al hacerlo suele suavizar surcos y ojeras.',
        sesiones: '1 sesión; retoque a las 2–4 semanas si hace falta',
        dura: '12–18 meses',
        recuperacion: '2–5 días de hinchazón; posible hematoma',
        destacado: true,
      },
      {
        ficha: 'hidroxiapatita-calcica',
        para: 'Soporte sobre el hueso con estímulo de colágeno añadido.',
        sesiones: '1–2 sesiones',
        dura: '12–18 meses',
        recuperacion: '2–5 días de hinchazón',
      },
      {
        ficha: 'acido-polilactico',
        para: 'Recupera volumen de forma progresiva cuando la pérdida es global.',
        sesiones: '2–3 sesiones cada 4–6 semanas',
        dura: '18–24 meses',
        recuperacion: '1–3 días de hinchazón; masaje los días siguientes',
      },
      {
        ficha: 'lipofilling',
        para: 'Volumen con grasa propia, a menudo junto a otra cirugía facial.',
        sesiones: '1 intervención; a veces un retoque',
        dura: 'Permanente lo que se integra',
        recuperacion: '1–2 semanas de inflamación',
      },
    ],
    nota: 'Sobrecorregir el pómulo es el error más frecuente: ensancha la cara y le quita naturalidad. Si ya hay hinchazón malar previa, los rellenos pueden empeorarla.',
  },

  mejillas: {
    id: 'mejillas',
    nombre: 'Mejillas',
    tecnico: 'Región submalar (media mejilla)',
    tercio: 'medio',
    resumen:
      'La parte blanda bajo el pómulo. Con la edad se hunde o desciende, y la piel pierde firmeza y textura.',
    preocupaciones: [
      'Mejilla hundida',
      'Flacidez y descenso de tejidos',
      'Poros o cicatrices de acné',
      'Pérdida de firmeza',
    ],
    anatomia: [
      'Compartimentos grasos de la mejilla',
      'Bolsa adiposa de Bichat',
      'SMAS',
      'Ligamentos de retención (masetéricos)',
    ],
    usos: [
      {
        ficha: 'radiofrecuencia',
        para: 'Mejora discreta de la firmeza en flacidez leve.',
        sesiones: '4–6 sesiones cada 1–2 semanas',
        dura: '6–12 meses; mantenimiento',
        recuperacion: 'Inmediata',
      },
      {
        ficha: 'hifu',
        para: 'Tensado leve y progresivo de la mejilla y el tercio medio.',
        sesiones: '1 sesión',
        dura: 'En torno a 12 meses',
        recuperacion: 'Inmediata; posible hinchazón leve',
      },
      {
        ficha: 'microagujas-radiofrecuencia',
        para: 'Mejora textura, poros y cicatrices de acné, con algo de retensado.',
        sesiones: '2–3 sesiones cada 4–6 semanas',
        dura: '12 meses o más; mantenimiento',
        recuperacion: '2–4 días de rojez',
      },
      {
        ficha: 'acido-polilactico',
        para: 'Repone el volumen perdido de forma difusa y mejora la firmeza.',
        sesiones: '2–3 sesiones cada 4–6 semanas',
        dura: '18–24 meses',
        recuperacion: '1–3 días de hinchazón; masaje los días siguientes',
        destacado: true,
      },
      {
        ficha: 'acido-hialuronico',
        para: 'Rellena con resultado inmediato una mejilla hundida.',
        sesiones: '1 sesión',
        dura: '9–12 meses',
        recuperacion: '2–5 días de hinchazón',
      },
      {
        ficha: 'hilos-pdo',
        para: 'Recoloca ligeramente los tejidos descendidos en flacidez leve o moderada.',
        sesiones: '1 sesión',
        dura: '6–12 meses',
        recuperacion: '3–7 días de hinchazón y molestias al gesticular',
      },
      {
        ficha: 'lifting-cervicofacial',
        para: 'Recoloca los tejidos y retira piel cuando la flacidez es marcada.',
        sesiones: '1 intervención',
        dura: 'Años; el envejecimiento continúa',
        recuperacion: '2–3 semanas',
        destacado: true,
      },
    ],
  },

  surcos: {
    id: 'surcos',
    nombre: 'Surcos nasogenianos',
    tecnico: 'Pliegue nasolabial',
    tercio: 'medio',
    resumen:
      'Los pliegues que van de la nariz a la comisura. Se marcan con la edad, en parte porque el pómulo pierde soporte y el tejido desciende.',
    preocupaciones: ['Surco marcado en reposo', 'Cara que parece caída', 'Surcos asimétricos'],
    anatomia: [
      'Músculo elevador del labio superior y del ala nasal',
      'Grasa nasolabial',
      'Arteria facial y su rama angular',
      'Ligamentos de retención',
    ],
    usos: [
      {
        ficha: 'acido-hialuronico',
        para: 'Suaviza el surco con resultado inmediato. A menudo se obtiene más naturalidad tratando antes el pómulo.',
        sesiones: '1 sesión',
        dura: '9–12 meses',
        recuperacion: '2–5 días de hinchazón; posible hematoma',
        destacado: true,
      },
      {
        ficha: 'hidroxiapatita-calcica',
        para: 'Soporte profundo en la base del surco con estímulo de colágeno.',
        sesiones: '1 sesión',
        dura: '12 meses aprox.',
        recuperacion: '2–5 días de hinchazón',
      },
      {
        ficha: 'acido-polilactico',
        para: 'Suaviza el surco de forma gradual al mejorar el volumen del tercio medio.',
        sesiones: '2–3 sesiones cada 4–6 semanas',
        dura: '18–24 meses',
        recuperacion: '1–3 días; masaje los días siguientes',
      },
      {
        ficha: 'hilos-pdo',
        para: 'Eleva un poco el tejido de la mejilla y con ello suaviza el surco.',
        sesiones: '1 sesión',
        dura: '6–12 meses',
        recuperacion: '3–7 días de hinchazón y molestias',
      },
      {
        ficha: 'lifting-cervicofacial',
        para: 'Corrige el descenso de los tejidos cuando la flacidez es la causa principal.',
        sesiones: '1 intervención',
        dura: 'Años; el envejecimiento continúa',
        recuperacion: '2–3 semanas',
      },
    ],
    nota: 'La arteria facial y su rama angular recorren el surco: es zona de riesgo de oclusión vascular con rellenos. Rellenar solo el surco suele dar aspecto artificial, y un surco al sonreír es normal: no se busca borrarlo.',
  },

  orejas: {
    id: 'orejas',
    nombre: 'Orejas y lóbulos',
    tecnico: 'Pabellón auricular y lóbulo',
    tercio: 'medio',
    resumen:
      'Se consulta por orejas despegadas y por lóbulos que con la edad o los pendientes se vuelven flácidos, se alargan o se rasgan.',
    preocupaciones: [
      'Orejas despegadas',
      'Lóbulo flácido o arrugado',
      'Lóbulo rasgado o dilatado',
      'Asimetrías',
    ],
    anatomia: [
      'Cartílago auricular (antihélix y concha)',
      'Lóbulo (sin cartílago)',
      'Arteria auricular posterior',
    ],
    usos: [
      {
        ficha: 'acido-hialuronico',
        para: 'Da cuerpo a un lóbulo vacío o arrugado para que sostenga mejor el pendiente.',
        sesiones: '1 sesión',
        dura: '9–12 meses',
        recuperacion: '1–2 días de hinchazón',
      },
      {
        ficha: 'lobuloplastia',
        para: 'Repara el lóbulo rasgado o dilatado, o reduce uno grande.',
        sesiones: '1 intervención (anestesia local)',
        dura: 'Permanente',
        recuperacion: '7–14 días; puntos a la semana',
        destacado: true,
      },
      {
        ficha: 'otoplastia',
        para: 'Pega y da forma a las orejas despegadas. Es la única solución eficaz.',
        sesiones: '1 intervención',
        dura: 'Permanente',
        recuperacion: '1–2 semanas; cinta por la noche 4–6 semanas',
        destacado: true,
      },
    ],
    nota: 'Tras reparar el lóbulo hay que esperar unas 6–8 semanas antes de volver a perforarlo, y no sobre la cicatriz.',
  },

  // ── Tercio inferior ──
  peribucal: {
    id: 'peribucal',
    nombre: 'Contorno de la boca',
    tecnico: 'Región peribucal (labio superior cutáneo)',
    tercio: 'inferior',
    resumen:
      'La piel alrededor de los labios, sobre todo la del labio superior. Aquí salen las arrugas verticales del «código de barras», más marcadas con el tabaco y el sol.',
    preocupaciones: [
      'Arrugas verticales del labio superior',
      'Pérdida de definición del contorno',
      'Piel fina, manchas o textura irregular',
    ],
    anatomia: [
      'Orbicular de los labios',
      'Piel del labio superior (filtrum)',
      'Arteria labial superior',
    ],
    usos: [
      {
        ficha: 'cuidado-dermocosmetico',
        para: 'Retinoides y fotoprotección para mejorar la piel y frenar las arrugas finas.',
        sesiones: 'Uso diario',
        dura: 'Mientras se mantenga',
        recuperacion: 'Inmediata',
      },
      {
        ficha: 'peeling-quimico',
        para: 'Peelings medios o profundos que mejoran mucho las arrugas verticales, siempre bajo control médico.',
        sesiones: '1 sesión (medio o profundo)',
        dura: 'Años; el envejecimiento continúa',
        recuperacion: '7–14 días; rojez durante semanas',
      },
      {
        ficha: 'toxina-botulinica',
        para: 'Microdosis que suavizan el fruncido de los labios. Uso fuera de ficha técnica.',
        sesiones: '1 sesión',
        dura: '2–3 meses',
        recuperacion: 'Inmediata',
      },
      {
        ficha: 'acido-hialuronico',
        para: 'Producto fino y muy superficial en cada arruga y, si hace falta, para redefinir el contorno.',
        sesiones: '1 sesión; retoque a las 2–4 semanas si hace falta',
        dura: '6–9 meses',
        recuperacion: '1–3 días de hinchazón',
      },
      {
        ficha: 'microagujas-radiofrecuencia',
        para: 'Mejora la textura y retensa la piel del labio superior.',
        sesiones: '2–3 sesiones cada 4–6 semanas',
        dura: '12 meses o más',
        recuperacion: '2–4 días de rojez',
      },
      {
        ficha: 'laser-co2',
        para: 'Renueva la piel y retrae las arrugas verticales; de los tratamientos más eficaces aquí.',
        sesiones: '1–2 sesiones',
        dura: 'Años; el envejecimiento continúa',
        recuperacion: '7–10 días de costras; rojez 4–8 semanas',
        destacado: true,
      },
    ],
    nota: 'La toxina aquí va en dosis muy bajas: un exceso puede dificultar beber, silbar o pronunciar, y se desaconseja en músicos de viento o cantantes. Si hay herpes labial recurrente se valora tratamiento preventivo antes de láser, peeling o rellenos.',
  },

  labios: {
    id: 'labios',
    nombre: 'Labios',
    tecnico: 'Bermellón y contorno labial',
    tercio: 'inferior',
    resumen:
      'Se consulta por volumen, definición del contorno, simetría e hidratación. Con la edad el labio pierde volumen y el superior se alarga.',
    preocupaciones: [
      'Volumen escaso o pérdida con la edad',
      'Contorno poco definido',
      'Asimetrías',
      'Sequedad',
      'Labio superior largo que oculta los dientes',
    ],
    anatomia: [
      'Orbicular de los labios',
      'Bermellón y arco de Cupido',
      'Arterias labiales superior e inferior',
    ],
    usos: [
      {
        ficha: 'cuidado-dermocosmetico',
        para: 'Hidratación y protección solar labial para mantener la calidad del bermellón.',
        sesiones: 'Uso diario',
        dura: 'Mientras se mantenga',
        recuperacion: 'Inmediata',
      },
      {
        ficha: 'mesoterapia',
        para: 'Hidrata el labio con ácido hialurónico no reticulado sin cambiar su volumen.',
        sesiones: '2–3 sesiones cada 3–4 semanas',
        dura: '3–6 meses',
        recuperacion: '1–2 días de hinchazón leve',
      },
      {
        ficha: 'acido-hialuronico',
        para: 'Da volumen, define el contorno o corrige asimetrías, con un resultado natural si se dosifica con prudencia.',
        sesiones: '1 sesión; retoque a las 2–4 semanas si hace falta',
        dura: '6–12 meses',
        recuperacion: '2–4 días de hinchazón; posible hematoma',
        destacado: true,
      },
      {
        ficha: 'toxina-botulinica',
        para: 'Microdosis que evierten ligeramente el labio superior o reducen la sonrisa gingival. Uso fuera de ficha técnica.',
        sesiones: '1 sesión',
        dura: '2–3 meses',
        recuperacion: 'Inmediata',
      },
      {
        ficha: 'lifting-labio',
        para: 'Acorta un labio superior largo de forma permanente.',
        sesiones: '1 intervención (anestesia local)',
        dura: 'Permanente',
        recuperacion: '7–10 días; cicatriz que madura en meses',
      },
    ],
    nota: 'Las arterias labiales existen en todos los labios: el riesgo vascular es bajo, pero no nulo. Se desaconsejan los rellenos permanentes por sus complicaciones tardías. Si hay herpes labial recurrente se valora tratamiento preventivo.',
  },

  marioneta: {
    id: 'marioneta',
    nombre: 'Comisuras y líneas de marioneta',
    tecnico: 'Comisura oral y pliegue labiomandibular',
    tercio: 'inferior',
    resumen:
      'Las líneas que bajan desde las comisuras hacia el mentón. Dan a la boca un gesto triste y suelen acompañarse de descolgamiento junto a la mandíbula.',
    preocupaciones: [
      'Comisuras caídas («boca triste»)',
      'Líneas de marioneta',
      'Pérdida de soporte junto al mentón',
      'Descolgamiento lateral de la mandíbula',
    ],
    anatomia: [
      'Músculo depresor del ángulo de la boca',
      'Modiolo',
      'Grasa yugal',
      'Ligamento mandibular',
    ],
    usos: [
      {
        ficha: 'toxina-botulinica',
        para: 'Relaja el músculo que tira de la comisura hacia abajo. Uso fuera de ficha técnica.',
        sesiones: '1 sesión',
        dura: '3–4 meses',
        recuperacion: 'Inmediata',
      },
      {
        ficha: 'acido-hialuronico',
        para: 'Da soporte bajo la comisura y suaviza la línea de marioneta.',
        sesiones: '1 sesión; retoque a las 2–4 semanas si hace falta',
        dura: '9–12 meses',
        recuperacion: '2–5 días de hinchazón; posible hematoma',
        destacado: true,
      },
      {
        ficha: 'hidroxiapatita-calcica',
        para: 'Soporte profundo junto al mentón con estímulo de colágeno.',
        sesiones: '1 sesión',
        dura: '12 meses aprox.',
        recuperacion: '2–5 días de hinchazón',
      },
      {
        ficha: 'hilos-pdo',
        para: 'Recoloca ligeramente el tejido descolgado de la parte baja de la cara.',
        sesiones: '1 sesión',
        dura: '6–12 meses',
        recuperacion: '3–7 días',
      },
      {
        ficha: 'lifting-cervicofacial',
        para: 'Corrige el descolgamiento cuando la flacidez es marcada.',
        sesiones: '1 intervención',
        dura: 'Años; el envejecimiento continúa',
        recuperacion: '2–3 semanas',
      },
    ],
    nota: 'La toxina en el depresor del ángulo de la boca necesita dosis bajas y un punto preciso: si difunde al músculo vecino del labio inferior la sonrisa puede quedar asimétrica durante semanas.',
  },

  menton: {
    id: 'menton',
    nombre: 'Mentón',
    tecnico: 'Región mentoniana',
    tercio: 'inferior',
    resumen:
      'Define el perfil y el equilibrio con la nariz y los labios. Se consulta por falta de proyección y por el arrugado en «piel de naranja» al contraerlo.',
    preocupaciones: [
      'Mentón poco proyectado',
      'Arrugado en «piel de naranja»',
      'Surco marcado bajo el labio inferior',
      'Perfil desequilibrado',
    ],
    anatomia: [
      'Músculo mentoniano',
      'Músculo depresor del labio inferior',
      'Sínfisis mandibular',
      'Agujero y nervio mentoniano',
    ],
    usos: [
      {
        ficha: 'toxina-botulinica',
        para: 'Relaja el músculo mentoniano y alisa la «piel de naranja». Uso fuera de ficha técnica.',
        sesiones: '1 sesión',
        dura: '3–4 meses',
        recuperacion: 'Inmediata',
      },
      {
        ficha: 'acido-hialuronico',
        para: 'Proyecta y alarga el mentón y equilibra el perfil, con un producto firme sobre el hueso.',
        sesiones: '1 sesión; retoque a las 2–4 semanas si hace falta',
        dura: '12–18 meses',
        recuperacion: '2–5 días de hinchazón',
        destacado: true,
      },
      {
        ficha: 'hidroxiapatita-calcica',
        para: 'Proyección y definición con estímulo de colágeno añadido.',
        sesiones: '1 sesión',
        dura: '12–18 meses',
        recuperacion: '2–5 días de hinchazón',
      },
      {
        ficha: 'mentoplastia',
        para: 'Cambios de proyección grandes y permanentes, con implante o avanzando el hueso.',
        sesiones: '1 intervención',
        dura: 'Permanente',
        recuperacion: '2–3 semanas de inflamación',
        destacado: true,
      },
    ],
    nota: 'Si la falta de mentón es importante o hay problemas de mordida, conviene una valoración maxilofacial: los rellenos solo dan unos milímetros.',
  },

  maseteros: {
    id: 'maseteros',
    nombre: 'Maseteros',
    tecnico: 'Región masetérica',
    tercio: 'inferior',
    resumen:
      'Los músculos de masticar, en el ángulo de la mandíbula. Si están muy desarrollados, a menudo por apretar los dientes, ensanchan la parte baja de la cara.',
    preocupaciones: [
      'Cara cuadrada o ancha abajo',
      'Bruxismo y dolor al masticar',
      'Óvalo poco afinado',
    ],
    anatomia: [
      'Músculo masetero',
      'Glándula parótida',
      'Músculo risorio',
      'Ramas del nervio facial',
    ],
    usos: [
      {
        ficha: 'ferula-descarga',
        para: 'Protege los dientes y reduce la sobrecarga del bruxismo. Base del tratamiento si se aprieta.',
        sesiones: 'Uso nocturno continuado',
        dura: 'Mientras se use',
        recuperacion: 'Inmediata',
      },
      {
        ficha: 'toxina-botulinica',
        para: 'Reduce el volumen del masetero y afina el óvalo; también alivia la sobrecarga del bruxismo. Uso fuera de ficha técnica.',
        sesiones: '1 sesión; el afinamiento se ve a las 4–8 semanas',
        dura: '4–6 meses',
        recuperacion: 'Inmediata; cansancio al masticar unas semanas',
        destacado: true,
      },
      {
        ficha: 'acido-hialuronico',
        para: 'Complemento: si al reducir el músculo el ángulo queda poco marcado, se define con relleno sobre el hueso.',
        sesiones: '1 sesión',
        dura: '12–18 meses',
        recuperacion: '2–5 días de hinchazón',
      },
    ],
    nota: 'Dosis prudentes y bien repartidas: un exceso puede debilitar la masticación, alterar la sonrisa si alcanza el risorio o crear un abultamiento paradójico. Con tratamientos repetidos durante años se estudia su posible efecto sobre el hueso del ángulo mandibular. El bruxismo necesita además valoración dental.',
  },

  mandibula: {
    id: 'mandibula',
    nombre: 'Línea de la mandíbula',
    tecnico: 'Borde y ángulo mandibular',
    tercio: 'inferior',
    resumen:
      'El contorno que separa la cara del cuello. Con la edad se desdibuja por pérdida de soporte óseo y descolgamiento de los tejidos.',
    preocupaciones: [
      'Óvalo desdibujado',
      'Descolgamiento lateral («jowls»)',
      'Ángulo mandibular poco marcado',
      'Transición difusa entre cara y cuello',
    ],
    anatomia: [
      'Borde y ángulo mandibular',
      'Ligamento mandibular',
      'Músculo platisma',
      'Nervio marginal mandibular',
    ],
    usos: [
      {
        ficha: 'hifu',
        para: 'Tensado leve del óvalo en flacidez inicial.',
        sesiones: '1 sesión',
        dura: 'En torno a 12 meses',
        recuperacion: 'Inmediata; posible hinchazón leve',
      },
      {
        ficha: 'radiofrecuencia',
        para: 'Mejora discreta de la firmeza de la piel del óvalo.',
        sesiones: '4–6 sesiones cada 1–2 semanas',
        dura: '6–12 meses; mantenimiento',
        recuperacion: 'Inmediata',
      },
      {
        ficha: 'hidroxiapatita-calcica',
        para: 'Define el borde y el ángulo mandibular sobre el hueso y estimula colágeno.',
        sesiones: '1–2 sesiones',
        dura: '12–18 meses',
        recuperacion: '2–5 días de hinchazón',
        destacado: true,
      },
      {
        ficha: 'acido-hialuronico',
        para: 'Perfila el borde y el ángulo con un producto firme y reversible.',
        sesiones: '1 sesión',
        dura: '12–18 meses',
        recuperacion: '2–5 días de hinchazón',
      },
      {
        ficha: 'acido-polilactico',
        para: 'Mejora la firmeza y el soporte del óvalo de forma gradual.',
        sesiones: '2–3 sesiones cada 4–6 semanas',
        dura: '18–24 meses',
        recuperacion: '1–3 días; masaje los días siguientes',
      },
      {
        ficha: 'hilos-pdo',
        para: 'Recoloca ligeramente el descolgamiento lateral.',
        sesiones: '1 sesión',
        dura: '6–12 meses',
        recuperacion: '3–7 días',
      },
      {
        ficha: 'lifting-cervicofacial',
        para: 'Recupera el óvalo cuando hay descolgamiento y exceso de piel marcados.',
        sesiones: '1 intervención',
        dura: 'Años; el envejecimiento continúa',
        recuperacion: '2–3 semanas',
        destacado: true,
      },
    ],
    nota: 'Si el problema es sobre todo flacidez y exceso de piel, el relleno puede hacer el óvalo más pesado en lugar de definirlo: en flacidez marcada el lifting es la opción realista.',
  },

  // ── Cuello ──
  papada: {
    id: 'papada',
    nombre: 'Papada',
    tecnico: 'Región submentoniana',
    tercio: 'cuello',
    resumen:
      'El acúmulo de grasa y, a veces, de piel flácida bajo el mentón. Puede depender de la genética y no desaparecer con dieta.',
    preocupaciones: [
      'Grasa bajo el mentón',
      'Flacidez de la piel',
      'Ángulo entre mentón y cuello poco definido',
      'Papada que no mejora al adelgazar',
    ],
    anatomia: [
      'Grasa preplatismal',
      'Grasa subplatismal y glándulas submandibulares',
      'Músculo platisma',
      'Nervio marginal mandibular',
    ],
    usos: [
      {
        ficha: 'criolipolisis',
        para: 'Reduce un acúmulo de grasa pequeño y bien delimitado.',
        sesiones: '1–2 sesiones separadas 2–3 meses',
        dura: 'Permanente si el peso se mantiene',
        recuperacion: 'Inmediata; adormecimiento días o semanas',
      },
      {
        ficha: 'hifu',
        para: 'Tensado leve de la piel bajo el mentón.',
        sesiones: '1 sesión',
        dura: 'En torno a 12 meses',
        recuperacion: 'Inmediata',
      },
      {
        ficha: 'acido-desoxicolico',
        para: 'Destruye la grasa submentoniana. Es su indicación aprobada.',
        sesiones: '2–4 sesiones cada 4–6 semanas',
        dura: 'Permanente si el peso se mantiene',
        recuperacion: '1–2 semanas de inflamación y molestias',
        destacado: true,
      },
      {
        ficha: 'liposuccion-submentoniana',
        para: 'Elimina la grasa en una sola intervención cuando la piel es elástica.',
        sesiones: '1 intervención (anestesia local)',
        dura: 'Permanente si el peso se mantiene',
        recuperacion: '7–10 días; prenda compresiva',
        destacado: true,
      },
      {
        ficha: 'lifting-cervicofacial',
        para: 'Grasa con flacidez marcada o bandas: tensa el platisma y retira piel.',
        sesiones: '1 intervención',
        dura: 'Años; el envejecimiento continúa',
        recuperacion: '2–3 semanas',
      },
    ],
    nota: 'Las técnicas que eliminan grasa solo actúan sobre la que está por encima del músculo; si la piel es poco elástica puede quedar más laxa. Hay que descartar antes otras causas de bulto (glándulas, tiroides).',
  },

  cuello: {
    id: 'cuello',
    nombre: 'Cuello',
    tecnico: 'Región cervical anterior',
    tercio: 'cuello',
    resumen:
      'Su piel es fina y envejece pronto. Se consultan las bandas verticales del platisma, las líneas horizontales y la flacidez.',
    preocupaciones: [
      'Bandas verticales (platismales)',
      'Líneas horizontales',
      'Flacidez y piel arrugada',
      'Manchas y rojez por el sol',
    ],
    anatomia: ['Músculo platisma', 'Piel cervical fina', 'Ángulo cervicomentoniano'],
    usos: [
      {
        ficha: 'ipl',
        para: 'Atenúa manchas y la rojez difusa del cuello envejecido por el sol.',
        sesiones: '3–5 sesiones cada 3–4 semanas',
        dura: 'Meses o años; fotoprotección para mantenerlo',
        recuperacion: '1–2 días de rojez',
      },
      {
        ficha: 'hifu',
        para: 'Tensado leve y progresivo de la piel del cuello.',
        sesiones: '1 sesión',
        dura: 'En torno a 12 meses',
        recuperacion: 'Inmediata',
      },
      {
        ficha: 'toxina-botulinica',
        para: 'Relaja las bandas platismales y mejora algo el contorno. Según el preparado y el país, es indicación aprobada o uso fuera de ficha técnica.',
        sesiones: '1 sesión',
        dura: '3–4 meses',
        recuperacion: 'Inmediata',
        destacado: true,
      },
      {
        ficha: 'acido-hialuronico',
        para: 'Producto fino y superficial para suavizar las líneas horizontales.',
        sesiones: '1–2 sesiones',
        dura: '6–9 meses',
        recuperacion: '1–3 días de pápulas o hematomas',
      },
      {
        ficha: 'hidroxiapatita-calcica',
        para: 'Muy diluida, mejora la firmeza y la calidad de la piel.',
        sesiones: '2 sesiones separadas 1–2 meses',
        dura: '12 meses aprox.',
        recuperacion: '1–3 días de hinchazón leve',
      },
      {
        ficha: 'polinucleotidos',
        para: 'Mejora el grosor y la elasticidad de la piel fina del cuello.',
        sesiones: '3–4 sesiones cada 2–3 semanas',
        dura: '6–12 meses; mantenimiento',
        recuperacion: '1–3 días de pápulas',
      },
      {
        ficha: 'lifting-cervicofacial',
        para: 'Corrige bandas marcadas y flacidez tensando el platisma y retirando piel.',
        sesiones: '1 intervención',
        dura: 'Años; el envejecimiento continúa',
        recuperacion: '2–3 semanas',
        destacado: true,
      },
    ],
    nota: 'La toxina en el cuello se pone en dosis prudentes y superficiales: un exceso puede causar dificultad para tragar o debilidad al levantar la cabeza. Las bandas muy marcadas con flacidez no se resuelven sin cirugía.',
  },
};

export const AVISO =
  'Información orientativa y general: no sustituye una valoración médica presencial. La indicación, la técnica y el seguimiento de cada tratamiento corresponden a un profesional sanitario habilitado en un centro autorizado; los resultados, su duración y la recuperación varían de una persona a otra.';
